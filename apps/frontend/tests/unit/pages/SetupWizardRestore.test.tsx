/**
 * Restore flow of the SetupWizard (audit findings REC-01, REC-02, REC-03, REC-08).
 *
 * - The restore POST is sent only after an explicit, confirmed user action (never on mount).
 * - The confirmation names the speaker, the restart and the duration, for both restore paths.
 * - Going back from the verification step shows the stored result and does not restore again.
 * - A manual "device is back" override never ends on a page that claims success.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import React from "react";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import SetupWizard from "../../../src/pages/SetupWizard";
import type { Device } from "../../../src/api/devices";
import type { DeviceDiagnosticReport } from "../../../src/api/diagnostics";

vi.mock("react-router", async () => {
  const actual = await vi.importActual("react-router");
  return {
    ...actual,
    useNavigate: () => vi.fn(),
    useSearchParams: () => [new URLSearchParams("mode=restore"), vi.fn()],
  };
});

vi.mock("framer-motion", () => {
  const strip = (Tag: "div" | "button") =>
    function Motion({
      children,
      /* eslint-disable @typescript-eslint/no-unused-vars */
      initial,
      animate,
      exit,
      transition,
      whileHover,
      whileTap,
      /* eslint-enable @typescript-eslint/no-unused-vars */
      ...props
    }: Record<string, unknown>) {
      return React.createElement(Tag, props, children as React.ReactNode);
    };
  return {
    motion: { div: strip("div"), button: strip("button") },
    AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  };
});

vi.mock("../../../src/components/wizard/DeviceInfoHeader", () => ({
  default: ({ device, rebootLocked }: { device: { name: string }; rebootLocked?: boolean }) => (
    <div data-testid="device-info-header" data-locked={String(Boolean(rebootLocked))}>
      {device.name}
    </div>
  ),
}));
vi.mock("../../../src/components/wizard/ProgressTracker", () => ({
  default: ({ currentStep }: { currentStep: number }) => (
    <div data-testid="progress-tracker">Step {currentStep}</div>
  ),
}));

vi.mock("../../../src/api/wizard", () => ({
  enablePermanentSsh: vi.fn().mockResolvedValue({}),
  getServerInfo: vi.fn().mockResolvedValue({ server_ip: "192.168.1.50" }),
  completeWizard: vi.fn().mockResolvedValue({}),
}));

vi.mock("../../../src/api/restore", () => ({
  executeRestore: vi.fn(),
  scanBackups: vi.fn(),
  getRestoreRun: vi.fn().mockResolvedValue([]),
}));

vi.mock("../../../src/contexts/DeviceEventContext", () => ({
  useDeviceEventContext: () => ({ subscribe: () => () => undefined, connected: true }),
}));
vi.mock("../../../src/api/diagnostics", () => ({ getDeviceDiagnosis: vi.fn() }));
const auditLog = vi.fn();
vi.mock("../../../src/hooks/useWizardAudit", () => ({
  createWizardAudit: () => ({ log: auditLog, logDetail: vi.fn(), logBatch: vi.fn() }),
}));

import { executeRestore, scanBackups } from "../../../src/api/restore";
import { getDeviceDiagnosis } from "../../../src/api/diagnostics";
const restoreApi = vi.mocked(executeRestore);
const scanApi = vi.mocked(scanBackups);
const diagnose = vi.mocked(getDeviceDiagnosis);

const device: Device = {
  device_id: "ST30-001",
  name: "Living Room",
  model: "SoundTouch 30",
  ip: "192.168.1.100",
  capabilities: { airplay: false },
};

const SUCCESS = {
  success: true,
  restore_type: "clean",
  steps: [
    {
      name: "config",
      status: "completed",
      message: "Config restored",
      error: null,
      duration_seconds: 2,
    },
  ],
  pre_restore_snapshot: null,
  snapshot_skipped: false,
  device_rebooted: true,
  total_duration_seconds: 2,
};

const BACKUP_SET = {
  device_id: "ST30-001",
  backup_date: "2026-12-01",
  files: [
    {
      filename: "rootfs.tgz",
      volume_type: "rootfs",
      file_path: "/usb/rootfs.tgz",
      size_bytes: 10,
      device_id: "ST30-001",
      backup_date: "2026-12-01",
      is_pre_restore: false,
      validation_status: "valid",
      validation_message: "",
    },
  ],
  is_legacy: false,
  is_match: true,
};

function healthyReport(): DeviceDiagnosticReport {
  return {
    device_id: "ST30-001",
    collected_at: "2026-12-14T12:00:00Z",
    findings: ["reachable.ok", "identity.ok"].map((code) => ({
      id: code,
      code,
      title: code,
      status: "ok",
      confidence: "verified",
      evidence: {},
      scope: "",
      impact: "",
      next_step: "",
    })),
  } as DeviceDiagnosticReport;
}

function renderWizard() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <SetupWizard devices={[device]} />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("SetupWizard restore flow", () => {
  beforeEach(() => {
    sessionStorage.clear(); // the wizard store persists runs per device (WIZ-01)
    restoreApi.mockReset();
    scanApi.mockReset();
    diagnose.mockReset();
    auditLog.mockReset();
  });

  it("asks for confirmation naming the speaker, restart and duration before a clean restore", async () => {
    renderWizard();
    fireEvent.click(await screen.findByRole("button", { name: /Clean restore/ }));

    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("Living Room");
    expect(dialog).toHaveTextContent(/restarts/);
    expect(dialog).toHaveTextContent(/8 to 9 minutes/);
    // safe default: focus on Cancel
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(restoreApi).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(restoreApi).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Clean restore/ })).toBeInTheDocument();
  });

  it("starts exactly one restore after confirming and does not re-run it when going back", async () => {
    restoreApi.mockResolvedValue(SUCCESS);
    renderWizard();
    fireEvent.click(await screen.findByRole("button", { name: /Clean restore/ }));
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Restore and restart",
      })
    );

    await waitFor(() => expect(restoreApi).toHaveBeenCalledTimes(1));
    expect(restoreApi.mock.calls[0]?.[0]).toMatchObject({
      device_id: "ST30-001",
      restore_type: "clean",
      backup_set: null,
    });

    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
    expect(await screen.findByText(/Waiting for the speaker to restart/)).toBeInTheDocument();

    // Back from verification shows the stored result again
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByText("Config restored")).toBeInTheDocument();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(restoreApi).toHaveBeenCalledTimes(1);
  });

  it("asks for confirmation before a backup restore and sends the chosen backup set", async () => {
    scanApi.mockResolvedValue({
      usb_mounted: true,
      backup_dir: "/usb",
      selected_set: BACKUP_SET,
      all_sets: [BACKUP_SET],
      error: null,
    });
    restoreApi.mockResolvedValue({ ...SUCCESS, restore_type: "backup" });
    renderWizard();
    fireEvent.click(await screen.findByRole("button", { name: /Restore from backup/ }));

    const use = await screen.findByRole("button", { name: "Use this backup" });
    await waitFor(() => expect(use).toBeEnabled());
    fireEvent.click(use);

    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("Living Room");
    expect(dialog).toHaveTextContent(/8 to 9 minutes/);
    expect(restoreApi).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Restore and restart" }));
    await waitFor(() => expect(restoreApi).toHaveBeenCalledTimes(1));
    expect(restoreApi.mock.calls[0]?.[0]).toMatchObject({
      restore_type: "backup",
      backup_set: { backup_date: "2026-12-01", files: [{ file_path: "/usb/rootfs.tgz" }] },
    });
  });

  it("ends with an honest 'outcome unknown' page after the manual override", async () => {
    scanApi.mockResolvedValue({
      usb_mounted: true,
      backup_dir: "/usb",
      selected_set: BACKUP_SET,
      all_sets: [BACKUP_SET],
      error: null,
    });
    restoreApi.mockResolvedValue({ ...SUCCESS, restore_type: "backup" });
    diagnose.mockResolvedValue(healthyReport());
    renderWizard();
    fireEvent.click(await screen.findByRole("button", { name: /Restore from backup/ }));
    const use = await screen.findByRole("button", { name: "Use this backup" });
    await waitFor(() => expect(use).toBeEnabled());
    fireEvent.click(use);
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Restore and restart",
      })
    );
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));

    // no reboot observed: a backup restore cannot be confirmed
    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name: "Check now" }));
    });
    expect(await screen.findByText(/outcome is unknown/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /I can see it/ }));

    expect(await screen.findByRole("heading", { name: /outcome unknown/i })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/restored successfully/);
    expect(document.body.textContent).not.toMatch(/safely disconnect/);
    expect(auditLog.mock.calls.map((c) => c[1])).toContain("manual_override");
  });

  it("offers a speaker check instead of claiming failure when the connection is lost", async () => {
    restoreApi.mockRejectedValue(new TypeError("Failed to fetch"));
    renderWizard();
    fireEvent.click(await screen.findByRole("button", { name: /Clean restore/ }));
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Restore and restart",
      })
    );

    expect(await screen.findByText("Outcome unknown")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Restore failed/);
    fireEvent.click(screen.getByRole("button", { name: "Check the speaker" }));
    expect(await screen.findByText(/Waiting for the speaker to restart/)).toBeInTheDocument();
    expect(restoreApi).toHaveBeenCalledTimes(1);
  });

  it("retries a failed restore in place only after a new confirmation", async () => {
    restoreApi.mockResolvedValueOnce({
      ...SUCCESS,
      success: false,
      steps: [
        {
          name: "hosts",
          status: "failed",
          message: "Hosts failed",
          error: null,
          duration_seconds: 1,
        },
      ],
    });
    restoreApi.mockResolvedValueOnce(SUCCESS);
    renderWizard();
    fireEvent.click(await screen.findByRole("button", { name: /Clean restore/ }));
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Restore and restart",
      })
    );

    const retry = await screen.findByRole("button", { name: "Retry" });
    fireEvent.click(retry);
    const dialog = await screen.findByRole("alertdialog");
    expect(restoreApi).toHaveBeenCalledTimes(1);
    fireEvent.click(within(dialog).getByRole("button", { name: "Restore and restart" }));
    await waitFor(() => expect(restoreApi).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("Config restored")).toBeInTheDocument();
  });
});
