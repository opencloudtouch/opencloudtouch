/**
 * RestoreVerification (Milestone 4, task 17): the restore counts as confirmed only after the
 * speaker really rebooted (offline, then connected again over the live event stream) or,
 * after a clean restore, reports the Bose service address again. Every state is recorded.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import React from "react";
import RestoreVerification from "../../src/components/wizard/RestoreVerification";
import type { DeviceDiagnosticReport } from "../../src/api/diagnostics";

vi.mock("framer-motion", () => ({
  motion: {
    div: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => (
      <div {...props}>{children}</div>
    ),
  },
  AnimatePresence: ({ children }: React.PropsWithChildren) => children,
}));

let connectionCallback: ((data: { connection_state: string }) => void) | null = null;
vi.mock("../../src/contexts/DeviceEventContext", () => ({
  useDeviceEventContext: () => ({
    subscribe: (type: string, _id: string, cb: (data: { connection_state: string }) => void) => {
      if (type === "connection") connectionCallback = cb;
      return () => undefined;
    },
    connected: true,
  }),
}));

vi.mock("../../src/api/diagnostics", () => ({ getDeviceDiagnosis: vi.fn() }));
const auditLog = vi.fn();
vi.mock("../../src/hooks/useWizardAudit", () => ({
  createWizardAudit: () => ({ log: auditLog, logDetail: vi.fn() }),
}));

import { getDeviceDiagnosis } from "../../src/api/diagnostics";
const diagnose = vi.mocked(getDeviceDiagnosis);

function report(...codes: string[]): DeviceDiagnosticReport {
  return {
    device_id: "AABBCC",
    collected_at: "2026-12-05T12:00:00Z",
    findings: codes.map((code) => ({
      id: code.split(".")[0] ?? code,
      code,
      title: code,
      status: "ok",
      confidence: "verified",
      evidence: {},
      scope: "",
      impact: "",
      next_step: "",
    })),
  };
}

const HEALTHY = ["reachable.ok", "identity.ok"];
const props = { stepNumber: 4, deviceId: "AABBCC", onVerified: vi.fn(), onPrevious: vi.fn() };
beforeEach(() => props.onVerified.mockReset());

async function emit(state: string) {
  await act(async () => connectionCallback?.({ connection_state: state }));
}

describe("RestoreVerification", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    connectionCallback = null;
    diagnose.mockReset();
    auditLog.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it("confirms a clean restore after an observed reboot and the Bose address", async () => {
    diagnose.mockResolvedValue(report(...HEALTHY, "marge.bose_cloud"));
    render(<RestoreVerification {...props} restoreType="clean" />);
    expect(screen.getByText(/Waiting for the speaker to restart/)).toBeInTheDocument();

    await emit("reconnecting");
    expect(screen.getByText(/restarting/i)).toBeInTheDocument();
    await emit("connected");

    expect(await screen.findByText(/Restore confirmed/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(props.onVerified).toHaveBeenCalledWith("confirmed");
    const events = auditLog.mock.calls.map((c) => c[1]);
    expect(events).toEqual(["wait_online", "verify", "succeeded"]);
  });

  it("does not confirm a clean restore while the speaker still uses OCT", async () => {
    diagnose.mockResolvedValue(report(...HEALTHY, "marge.ok"));
    render(<RestoreVerification {...props} restoreType="clean" />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Check now" }));
    });

    expect(await screen.findByText(/has not restarted yet/)).toBeInTheDocument();
    expect(screen.queryByText(/Restore confirmed/)).toBeNull();
  });

  it("reports an unknown outcome for a backup restore without an observed reboot", async () => {
    diagnose.mockResolvedValue(report(...HEALTHY));
    render(<RestoreVerification {...props} restoreType="backup" />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Check now" }));
    });

    expect(await screen.findByText(/outcome is unknown/)).toBeInTheDocument();
    expect(auditLog.mock.calls.map((c) => c[1])).toContain("outcome_unknown");
  });

  it("fails when the speaker went offline and did not come back", async () => {
    render(<RestoreVerification {...props} restoreType="clean" />);
    await emit("reconnecting");

    await act(async () => {
      vi.advanceTimersByTime(241_000);
    });

    expect(screen.getByText(/did not come back/)).toBeInTheDocument();
    expect(auditLog.mock.calls.map((c) => c[1])).toContain("failed");
  });

  it("calls the outcome unknown when no reboot was seen at all", async () => {
    render(<RestoreVerification {...props} restoreType="clean" />);

    await act(async () => {
      vi.advanceTimersByTime(241_000);
    });

    expect(screen.getByText(/outcome is unknown/)).toBeInTheDocument();
    // the user can still go on after checking the speaker themselves
    fireEvent.click(screen.getByRole("button", { name: /I can see it/ }));
    // REC-03: a manual override is never reported as a confirmed restore, and it is logged
    expect(props.onVerified).toHaveBeenCalledWith("unconfirmed");
    expect(auditLog.mock.calls.map((c) => c[1])).toContain("manual_override");
  });

  it("shows the wait as a labelled clock up to 4 minutes with step-wise status (REC-07)", async () => {
    render(<RestoreVerification {...props} restoreType="clean" />);
    expect(screen.getByText("This takes up to 4 minutes.")).toBeInTheDocument();
    const clock = screen.getByRole("progressbar", { name: /Waited 0:00 of at most 4:00 minutes/ });
    expect(clock).toHaveAttribute("max", "240");

    await act(async () => {
      vi.advanceTimersByTime(83_000);
    });
    expect(
      screen.getByRole("progressbar", { name: /Waited 1:23 of at most 4:00 minutes/ })
    ).toBeInTheDocument();

    const stages = screen.getByRole("list", { name: "Verification stages" });
    expect(stages).toHaveTextContent(/Speaker restarts: in progress/);
    await emit("reconnecting");
    expect(stages).toHaveTextContent(/Speaker restarts: done/);
    expect(stages).toHaveTextContent(/Speaker is connected again: in progress/);
  });
  it("uses an offline already seen while the restore ran (REC-06)", async () => {
    render(
      <RestoreVerification
        {...props}
        restoreType="backup"
        rebootObservation={{ offlineSeen: true, backOnline: false }}
      />
    );
    const stages = screen.getByRole("list", { name: "Verification stages" });
    expect(stages).toHaveTextContent(/Speaker restarts: done/);
    expect(stages).toHaveTextContent(/Speaker is connected again: in progress/);
    // the speaker comes back while the step is open: a backup restore is confirmed, not unknown
    diagnose.mockResolvedValue(report(...HEALTHY));
    await emit("connected");
    expect(await screen.findByText(/Restore confirmed/)).toBeInTheDocument();
    expect(auditLog.mock.calls.map((c) => c[1])).toContain("succeeded");
  });

  it("verifies at once when the full reboot happened before the step mounted (REC-06)", async () => {
    diagnose.mockResolvedValue(report(...HEALTHY));
    render(
      <RestoreVerification
        {...props}
        restoreType="backup"
        rebootObservation={{ offlineSeen: true, backOnline: true }}
      />
    );
    await act(async () => undefined);
    expect(diagnose).toHaveBeenCalledTimes(1);
    expect(auditLog.mock.calls.map((c) => c[1])).toEqual(["wait_online", "verify", "succeeded"]);
    expect(auditLog.mock.calls.map((c) => c[1])).not.toContain("outcome_unknown");
  });
});
