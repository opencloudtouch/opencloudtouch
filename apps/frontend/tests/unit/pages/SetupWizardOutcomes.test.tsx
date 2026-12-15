/**
 * SetupWizard orchestration of step outcomes:
 *  - WIZ-04: the SSH decision and completeWizard are awaited; failures are shown with Retry,
 *  - WIZ-05: the tracker and the summary use the recorded outcome per step,
 *  - WIZ-15: the backup location is read from the backend field `path`,
 *  - WIZ-16: the header reboot is locked while the setup backup or step 7's reboot runs.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import SetupWizard from "../../../src/pages/SetupWizard";
import type { Device } from "../../../src/api/devices";
import type { BackupResponse } from "../../../src/api/wizard";
import { completeWizard, enablePermanentSsh } from "../../../src/api/wizard";
import type { SetupOutcomes } from "../../../src/components/wizard/setupOutcome";
import { i18next } from "../../../src/i18n";

const mockNavigate = vi.fn();
vi.mock("../../../src/contexts/DeviceEventContext", () => ({
  useDeviceEventContext: () => ({ subscribe: () => () => undefined }),
}));

vi.mock("react-router", async () => {
  const actual = await vi.importActual("react-router");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
    useSearchParams: () => [new URLSearchParams("mode=setup"), vi.fn()],
  };
});

vi.mock("framer-motion", () => ({
  motion: {
    /* eslint-disable @typescript-eslint/no-unused-vars */
    div: ({ children, initial, animate, exit, transition, ...props }: Record<string, unknown>) => (
      <div {...props}>{children as React.ReactNode}</div>
    ),
    /* eslint-enable @typescript-eslint/no-unused-vars */
  },
  AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock("../../../src/components/wizard/DeviceInfoHeader", () => ({
  default: ({
    rebootLocked,
    rebootLockedReason,
  }: {
    rebootLocked?: boolean;
    rebootLockedReason?: string;
  }) => (
    <div data-testid="header" data-locked={rebootLocked ? "yes" : "no"}>
      {rebootLockedReason}
    </div>
  ),
}));

vi.mock("../../../src/components/wizard/ProgressTracker", () => ({
  default: ({ steps }: { steps: { id: number; status: string }[] }) => (
    <ol data-testid="tracker">
      {steps.map((s) => (
        <li key={s.id} data-testid={`tracker-${s.id}`}>
          {s.status}
        </li>
      ))}
    </ol>
  ),
}));

const { next, BACKUP_OK } = vi.hoisted(() => {
  const backup: BackupResponse = {
    success: true,
    message: "ok",
    volumes: [
      {
        volume: "rootfs",
        path: "/media/sda1/oct-backup/rootfs.img.gz",
        size_mb: 1,
        duration_seconds: 2,
      },
    ],
    total_size_mb: 1,
    total_duration_seconds: 2,
  };
  const makeNext =
    (label: string) =>
    ({ onNext }: { onNext: () => void }) => <button onClick={() => onNext()}>{label}</button>;
  return { next: makeNext, BACKUP_OK: backup };
});
vi.mock("../../../src/components/wizard/Step2USBPreparation", () => ({
  default: next("usb next"),
}));
vi.mock("../../../src/components/wizard/Step3PowerCycle", () => ({
  default: ({ onSSHDecision }: { onSSHDecision: (make: boolean) => void }) => (
    <button onClick={() => onSSHDecision(true)}>ssh next</button>
  ),
}));

vi.mock("../../../src/components/wizard/Step4Backup", () => ({
  default: ({
    onNext,
    onBackupComplete,
    onBackupFailed,
    onBusyChange,
  }: {
    onNext: () => void;
    onBackupComplete: (r: BackupResponse) => void;
    onBackupFailed?: () => void;
    onBusyChange?: (busy: boolean) => void;
  }) => (
    <div>
      <button onClick={() => onBackupComplete(BACKUP_OK)}>backup ok</button>
      <button onClick={() => onBackupFailed?.()}>backup fails</button>
      <button onClick={() => onBusyChange?.(true)}>backup starts</button>
      <button onClick={() => onBusyChange?.(false)}>backup ends</button>
      <button onClick={() => onNext()}>backup next</button>
    </div>
  ),
}));
vi.mock("../../../src/components/wizard/Step5ConfigModification", () => ({
  default: next("config next"),
}));
vi.mock("../../../src/components/wizard/Step6HostsModification", () => ({
  default: next("hosts next"),
}));
vi.mock("../../../src/components/wizard/Step7NtpPatch", () => ({
  default: ({ onNext }: { onNext: (server: string | null) => void }) => (
    <button onClick={() => onNext(null)}>ntp skip</button>
  ),
}));
vi.mock("../../../src/components/wizard/Step8Verification", () => ({
  default: ({
    onNext,
    onBusyChange,
  }: {
    onNext: () => void;
    onBusyChange?: (busy: boolean) => void;
  }) => (
    <div>
      <button onClick={() => onBusyChange?.(true)}>reboot starts</button>
      <button onClick={() => onBusyChange?.(false)}>reboot ends</button>
      <button onClick={() => onNext()}>verify next</button>
    </div>
  ),
}));
let finishResult: Promise<void> | undefined;
vi.mock("../../../src/components/wizard/Step9Completion", () => ({
  default: ({
    backupPath,
    outcomes,
    onFinish,
  }: {
    backupPath: string | null;
    outcomes: SetupOutcomes;
    onFinish: () => Promise<void>;
  }) => (
    <div>
      <span data-testid="summary-backup">{backupPath ?? "none"}</span>
      <span data-testid="summary-outcomes">{JSON.stringify(outcomes)}</span>
      <button
        onClick={() => {
          finishResult = onFinish();
          finishResult.catch(() => {});
        }}
      >
        finish
      </button>
    </div>
  ),
}));

vi.mock("../../../src/api/wizard", () => ({
  enablePermanentSsh: vi.fn(),
  getServerInfo: vi.fn().mockResolvedValue({ server_ip: "192.168.1.50" }),
  completeWizard: vi.fn(),
}));
const sshApi = vi.mocked(enablePermanentSsh);
const completeApi = vi.mocked(completeWizard);

const device: Device = {
  device_id: "ST30-001",
  name: "Living Room",
  model: "SoundTouch 30",
  ip: "192.168.1.100",
  capabilities: { airplay: false },
};

function renderWizard() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <SetupWizard devices={[device]} />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

const click = async (name: string) => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
};

beforeEach(() => {
  sessionStorage.clear(); // the wizard store persists runs per device (WIZ-01)
  vi.clearAllMocks();
  sshApi.mockResolvedValue({ success: true, permanent_enabled: true, message: "ok" });
  completeApi.mockResolvedValue({
    success: true,
    device_id: "ST30-001",
    setup_status: "configured",
    message: "ok",
  });
  finishResult = undefined;
});

describe("SetupWizard SSH decision (WIZ-04)", () => {
  it("stays on the step and offers Retry when saving the SSH decision fails", async () => {
    sshApi.mockRejectedValueOnce(new Error("ssh down"));
    renderWizard();
    await click("usb next");
    await click("ssh next");

    expect(screen.getByRole("button", { name: "ssh next" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "backup next" })).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      i18next.t("setup.wizard.step3.sshSaveFailed")
    );
    expect(screen.getByTestId("tracker-2")).toHaveTextContent("pending");

    await click(i18next.t("common.retry"));
    expect(sshApi).toHaveBeenCalledTimes(2);
    expect(sshApi).toHaveBeenLastCalledWith(expect.objectContaining({ make_permanent: true }));
    expect(screen.getByRole("button", { name: "backup next" })).toBeInTheDocument();
    expect(screen.getByTestId("tracker-2")).toHaveTextContent("completed");
  });

  it("moves on only after the SSH request finished, and sends it once", async () => {
    let resolve: (v: unknown) => void = () => {};
    sshApi.mockReturnValueOnce(new Promise((r) => (resolve = r)) as never);
    renderWizard();
    await click("usb next");
    await click("ssh next");
    await click("ssh next");
    expect(sshApi).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "backup next" })).not.toBeInTheDocument();
    await act(async () => resolve({ success: true, permanent_enabled: true, message: "ok" }));
    expect(screen.getByRole("button", { name: "backup next" })).toBeInTheDocument();
  });
});

async function reachBackup() {
  renderWizard();
  await click("usb next");
  await click("ssh next");
}

async function finishFromConfig() {
  await click("config next");
  await click("hosts next");
  await click("ntp skip");
  await click("verify next");
}

describe("SetupWizard outcomes (WIZ-05, WIZ-15)", () => {
  it("marks a failed backup as failed in the tracker and not as created in the summary", async () => {
    await reachBackup();
    await click("backup fails");
    await click("backup next");
    expect(screen.getByTestId("tracker-3")).toHaveTextContent("error");
    await finishFromConfig();
    expect(screen.getByTestId("summary-backup")).toHaveTextContent("none");
    expect(JSON.parse(screen.getByTestId("summary-outcomes").textContent!)).toMatchObject({
      3: "failed",
      6: "skipped",
      7: "done",
    });
  });

  it("marks a backup that was never made as skipped", async () => {
    await reachBackup();
    await click("backup next");
    expect(screen.getByTestId("tracker-3")).toHaveTextContent("skipped");
    expect(screen.getByTestId("tracker-6")).toHaveTextContent("pending");
  });

  it("shows the backup directory from the volume's `path` field", async () => {
    await reachBackup();
    await click("backup ok");
    await click("backup next");
    expect(screen.getByTestId("tracker-3")).toHaveTextContent("completed");
    await finishFromConfig();
    expect(screen.getByTestId("summary-backup")).toHaveTextContent("/media/sda1/oct-backup");
    expect(screen.getByTestId("tracker-6")).toHaveTextContent("skipped");
  });
});

describe("SetupWizard completion (WIZ-04)", () => {
  async function reachCompletion() {
    await reachBackup();
    await click("backup ok");
    await click("backup next");
    await finishFromConfig();
  }

  it("navigates only once, after completeWizard succeeded", async () => {
    await reachCompletion();
    await click("finish");
    await finishResult;
    expect(completeApi).toHaveBeenCalledWith({ device_id: "ST30-001" });
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith("/");
  });

  it("rejects and stays when completeWizard fails", async () => {
    completeApi.mockRejectedValueOnce(new Error("db down"));
    await reachCompletion();
    await click("finish");
    await expect(finishResult).rejects.toThrow("db down");
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "finish" })).toBeInTheDocument();
  });
});

describe("SetupWizard header reboot lock (WIZ-16)", () => {
  it("locks the header reboot while the setup backup runs", async () => {
    await reachBackup();
    const header = screen.getByTestId("header");
    expect(header).toHaveAttribute("data-locked", "no");
    await click("backup starts");
    expect(header).toHaveAttribute("data-locked", "yes");
    expect(header).toHaveTextContent(i18next.t("deviceHeader.rebootLockedBackup"));
    await click("backup ends");
    expect(header).toHaveAttribute("data-locked", "no");
  });

  it("locks the header reboot while step 7's reboot runs", async () => {
    await reachBackup();
    await click("backup ok");
    await click("backup next");
    await click("config next");
    await click("hosts next");
    await click("ntp skip");
    await click("reboot starts");
    const header = screen.getByTestId("header");
    expect(header).toHaveAttribute("data-locked", "yes");
    expect(header).toHaveTextContent(i18next.t("deviceHeader.rebootLockedRestarting"));
    await click("reboot ends");
    expect(header).toHaveAttribute("data-locked", "no");
  });
});
