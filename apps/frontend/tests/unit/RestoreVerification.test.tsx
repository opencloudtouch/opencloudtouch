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
import { expectReadOnce } from "./helpers/readOnce";
import { WizardMemoryContext } from "../../src/hooks/useWizardState";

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
const props = { deviceId: "AABBCC", onVerified: vi.fn(), onPrevious: vi.fn() };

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
    // The focus that no button holds any more goes to the next action (UA-019)
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(props.onVerified).toHaveBeenCalledWith(true);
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

  it("offers to check again or to confirm by hand when the outcome is unknown", async () => {
    diagnose.mockResolvedValue(report(...HEALTHY));
    render(<RestoreVerification {...props} restoreType="backup" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Check now" }));
    });

    expect(await screen.findByText("Outcome not confirmed")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveAttribute("data-phase", "outcome_unknown");
    // never green on its own: no way on except the manual confirmation, which is the second choice
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
    expect(screen.getByRole("button", { name: "Speaker is back" })).toHaveClass("btn-outline");

    diagnose.mockClear();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    });
    expect(diagnose).toHaveBeenCalledOnce();
  });

  it("waits with an indeterminate bar as the only indicator and no remaining time (UA-092)", () => {
    const { container } = render(<RestoreVerification {...props} restoreType="clean" />);
    expect(container.querySelector(".wz-progress--indeterminate")).not.toBeNull();
    expect(container.querySelector(".wz-spinner")).toBeNull();
    expect(container.querySelector(".wz-progress-bar")).not.toHaveAttribute("style");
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
    fireEvent.click(screen.getByRole("button", { name: "Speaker is back" }));
    expect(props.onVerified).toHaveBeenCalledWith(false);
  });

  it("the focus follows the phases instead of falling to the page (UA-019)", async () => {
    let answer: (report: DeviceDiagnosticReport) => void = () => undefined;
    diagnose.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(<RestoreVerification {...props} restoreType="clean" />);
    const check = screen.getByRole("button", { name: "Check now" });
    check.focus();
    await act(async () => fireEvent.click(check));
    // not to the status box: it is a live region and would be read twice
    expect(screen.getByRole("heading", { level: 2 })).toHaveFocus();
    expectReadOnce();
    await act(async () => answer(report(...HEALTHY, "marge.bose_cloud")));
    expect(screen.getByRole("button", { name: "Continue" })).toHaveFocus();
  });

  it("an end without a confirmation moves the focus to its button and is read once (UA-019)", async () => {
    diagnose.mockResolvedValue(report(...HEALTHY));
    render(<RestoreVerification {...props} restoreType="backup" />);
    const check = screen.getByRole("button", { name: "Check now" });
    check.focus();
    await act(async () => fireEvent.click(check));
    expect(await screen.findByRole("button", { name: "Check again" })).toHaveFocus();
    expectReadOnce();
  });

  it("does not take the focus from where the user put it", async () => {
    diagnose.mockResolvedValue(report(...HEALTHY, "marge.bose_cloud"));
    render(<RestoreVerification {...props} restoreType="clean" />);
    const back = screen.getByRole("button", { name: "Back" });
    back.focus();
    await emit("reconnecting");
    await emit("connected");
    expect(await screen.findByText(/Restore confirmed/)).toBeInTheDocument();
    expect(back).toHaveFocus();
  });

  // Plan W7: the restart often happens before "Continue"; the execution step records what it saw
  function renderAfterRestart(restart: "gone" | "back") {
    const memory = new Map<string, unknown>([["restore:restart", restart]]);
    render(
      <WizardMemoryContext value={memory}>
        <RestoreVerification {...props} restoreType="backup" />
      </WizardMemoryContext>
    );
  }

  it("waits for the return when the speaker went away before Continue", async () => {
    diagnose.mockResolvedValue(report(...HEALTHY));
    renderAfterRestart("gone");
    expect(screen.getByText(/restarting/i)).toBeInTheDocument();
    await emit("connected");
    expect(await screen.findByText(/Restore confirmed/)).toBeInTheDocument();
  });

  it("checks at once when the speaker already went away and came back before Continue", async () => {
    diagnose.mockResolvedValue(report(...HEALTHY));
    renderAfterRestart("back");
    expect(await screen.findByText(/Restore confirmed/)).toBeInTheDocument();
    expect(diagnose).toHaveBeenCalledTimes(1);
  });
});
