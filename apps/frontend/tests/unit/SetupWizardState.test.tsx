/**
 * Setup wizard state model (WIZ-01, WIZ-02) and the Step 4 field error (WIZ-20).
 *
 * WIZ-01: step results live in a wizard-level store persisted per device in sessionStorage; re-entering a
 *         finished step shows its result instead of starting from idle.
 * WIZ-02: the backup shows elapsed and expected time, Back is locked while it runs (aria-disabled with a
 *         reason), and a reload during the backup shows an honest "may still be running, check" state.
 * WIZ-20: the URL validation error is tied to its field (aria-invalid + aria-describedby).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, fireEvent, waitFor, renderHook } from "@testing-library/react";
import React from "react";

const mockCreateBackup = vi.fn();
const mockModifyHosts = vi.fn();
const mockPatchNtp = vi.fn();
const mockRebootDevice = vi.fn();
const mockFinalizeDevice = vi.fn();
const mockScanBackups = vi.fn();
const mockGetServerInfo = vi.fn();

vi.mock("../../src/api/wizard", () => ({
  createBackup: (...a: unknown[]) => mockCreateBackup(...a),
  modifyHosts: (...a: unknown[]) => mockModifyHosts(...a),
  patchNtp: (...a: unknown[]) => mockPatchNtp(...a),
  rebootDevice: (...a: unknown[]) => mockRebootDevice(...a),
  finalizeDevice: (...a: unknown[]) => mockFinalizeDevice(...a),
  verifySetup: vi.fn(),
  verifyRedirect: vi.fn(),
  pairAccount: vi.fn(),
  validateHostname: vi.fn(),
  modifyConfig: vi.fn(),
  getServerInfo: (...a: unknown[]) => mockGetServerInfo(...a),
  detectStrategy: vi
    .fn()
    .mockResolvedValue({ proxy_available: false, strategy: "bmx_and_hosts", message: "" }),
}));
vi.mock("../../src/api/restore", () => ({
  scanBackups: (...a: unknown[]) => mockScanBackups(...a),
}));
vi.mock("../../src/contexts/DeviceEventContext", () => ({
  useDeviceEventContext: () => ({ subscribe: () => () => {} }),
}));
vi.mock("../../src/api/diagnostics", () => ({
  getDeviceDiagnosis: vi.fn().mockResolvedValue({ findings: [] }),
}));
vi.mock("framer-motion", () => ({
  motion: {
    div: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => (
      <div {...props}>{children}</div>
    ),
  },
  AnimatePresence: ({ children }: React.PropsWithChildren) => children,
}));

import Step4Backup from "../../src/components/wizard/Step4Backup";
import Step5ConfigModification from "../../src/components/wizard/Step5ConfigModification";
import Step6HostsModification from "../../src/components/wizard/Step6HostsModification";
import Step7NtpPatch from "../../src/components/wizard/Step7NtpPatch";
import Step8Verification, {
  REBOOT_EXPECTED_SECONDS,
} from "../../src/components/wizard/Step8Verification";
import { setupStorageKey, useSetupWizardStore } from "../../src/components/wizard/setupWizardStore";

const BACKUP_OK = {
  success: true,
  message: "ok",
  total_size_mb: 142,
  total_duration_seconds: 300,
  volumes: [
    {
      volume: "rootfs",
      path: "/media/sda1/backup/rootfs.img",
      size_mb: 141,
      duration_seconds: 290,
    },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  mockGetServerInfo.mockResolvedValue({
    server_url: "http://oct.local:7777",
    server_ip: "192.168.1.50",
    default_port: 7777,
  });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("useSetupWizardStore (WIZ-01)", () => {
  it("stores nothing for a run that was not entered, then persists step, outcomes and results", () => {
    const { result } = renderHook(() => useSetupWizardStore("dev-1", 1));
    expect(result.current.hydrated).toBe(true);
    expect(sessionStorage.getItem(setupStorageKey("dev-1"))).toBeNull();

    act(() => {
      result.current.activate();
      result.current.setStep(3);
      result.current.recordOutcome(2, "done");
      result.current.save("backup", { status: "succeeded", data: BACKUP_OK });
    });
    const stored = JSON.parse(sessionStorage.getItem(setupStorageKey("dev-1")) ?? "{}");
    expect(stored.step).toBe(3);
    expect(stored.outcomes).toEqual({ 2: "done" });
    expect(stored.results.backup.status).toBe("succeeded");
  });

  it("restores the run after a reload and turns a running backup into 'interrupted'", () => {
    const first = renderHook(() => useSetupWizardStore("dev-1", 1));
    act(() => {
      first.result.current.activate();
      first.result.current.setStep(3);
      first.result.current.save("backup", { status: "running", startedAt: 1000 });
    });
    first.unmount();

    // A new page load: the ?step= fallback is ignored when a stored run exists
    const { result } = renderHook(() => useSetupWizardStore("dev-1", 5));
    expect(result.current.state.active).toBe(true);
    expect(result.current.state.step).toBe(3);
    expect(result.current.state.results.backup).toEqual({ status: "interrupted", startedAt: 1000 });
  });

  it("keeps runs of different devices apart and forgets a run on reset", () => {
    const { result, rerender } = renderHook(({ id }) => useSetupWizardStore(id, 1), {
      initialProps: { id: "dev-1" },
    });
    act(() => {
      result.current.activate();
      result.current.setStep(4);
    });
    rerender({ id: "dev-2" });
    expect(result.current.state.step).toBe(1);
    rerender({ id: "dev-1" });
    expect(result.current.state.step).toBe(4);
    act(() => result.current.reset());
    expect(sessionStorage.getItem(setupStorageKey("dev-1"))).toBeNull();
  });
});

describe("Step4Backup state (WIZ-01, WIZ-02)", () => {
  const props = {
    deviceId: "d1",
    deviceIp: "192.168.1.1",
    deviceName: "Kitchen",
    onNext: vi.fn(),
    onBackupComplete: vi.fn(),
  };

  it("shows a stored successful backup on re-entry instead of offering it again", () => {
    render(
      <Step4Backup
        {...props}
        onPrevious={vi.fn()}
        saved={{ status: "succeeded", data: BACKUP_OK }}
      />
    );
    expect(
      screen.getByRole("heading", { level: 3, name: /backup.*created|successTitle/i })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /create backup|btnCreate/i })
    ).not.toBeInTheDocument();
    expect(screen.getByText("/media/sda1/backup/rootfs.img")).toBeInTheDocument();
    expect(mockCreateBackup).not.toHaveBeenCalled();
  });

  it("shows elapsed and expected time and locks Back with a reason while the backup runs", async () => {
    vi.useFakeTimers({
      shouldAdvanceTime: false,
      toFake: ["setInterval", "clearInterval", "Date"],
    });
    vi.setSystemTime(new Date("2026-12-15T10:00:00Z"));
    mockCreateBackup.mockReturnValue(new Promise(() => {}));
    const onPrevious = vi.fn();
    const onBackupStarted = vi.fn();
    render(<Step4Backup {...props} onPrevious={onPrevious} onBackupStarted={onBackupStarted} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /create backup/i }));
    });
    expect(onBackupStarted).toHaveBeenCalledWith(new Date("2026-12-15T10:00:00Z").getTime());
    expect(screen.getByText(/expectedDuration|10 min/i)).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(65_000);
    });
    // formatDuration renders 1 min 5 s as the elapsed value
    expect(screen.getByText(/elapsed|1.*5/i)).toBeInTheDocument();

    const back = screen.getByRole("button", { name: /^back$/i });
    expect(back).toHaveAttribute("aria-disabled", "true");
    expect(back).not.toBeDisabled();
    const reasonId = back.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(reasonId)?.textContent).toMatch(/backLocked|backup/i);
    fireEvent.click(back);
    expect(onPrevious).not.toHaveBeenCalled();
  });

  it("after a reload during the backup says it may still be running and checks the USB stick", async () => {
    mockScanBackups.mockResolvedValue({
      usb_mounted: true,
      backup_dir: "/media/sda1/backup",
      selected_set: {
        device_id: "d1",
        backup_date: "20261215",
        files: [{}, {}, {}],
        is_legacy: false,
        is_match: true,
      },
      all_sets: [],
      error: null,
    });
    const { container } = render(
      <Step4Backup
        {...props}
        onPrevious={vi.fn()}
        saved={{ status: "interrupted", startedAt: Date.now() - 60_000 }}
      />
    );
    const box = container.querySelector(".backup-interrupted");
    expect(box).not.toBeNull();
    expect(box?.textContent).toMatch(/interruptedTitle|may still be running/i);
    // Not shown as success, and no request was sent by itself
    expect(box?.className).not.toMatch(/success/);
    expect(mockCreateBackup).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /checkUsb|check/i }));
    });
    expect(mockScanBackups).toHaveBeenCalledWith({ device_ip: "192.168.1.1", device_id: "d1" });
    await waitFor(() =>
      expect(container.querySelector(".backup-check-result")?.textContent).toMatch(
        /checkFound|20261215/
      )
    );
  });
});

describe("Step5ConfigModification state and field error (WIZ-01, WIZ-20)", () => {
  const props = {
    deviceId: "d1",
    deviceIp: "192.168.1.1",
    octUrl: "http://fallback:7777",
    onNext: vi.fn(),
    onPrevious: vi.fn(),
    onConfigModified: vi.fn(),
  };

  it("keeps the URL from an earlier visit; the detection does not overwrite it", async () => {
    const onSave = vi.fn();
    render(
      <Step5ConfigModification
        {...props}
        saved={{ customUrl: "http://typed-by-user:7777", modifyData: null }}
        onSave={onSave}
      />
    );
    const input = await screen.findByRole("textbox");
    await waitFor(() => expect(mockGetServerInfo).toHaveBeenCalled());
    expect(input).toHaveValue("http://typed-by-user:7777");
    expect(onSave).toHaveBeenLastCalledWith({
      customUrl: "http://typed-by-user:7777",
      modifyData: null,
    });
  });

  it("ties the validation error to the field", async () => {
    render(<Step5ConfigModification {...props} />);
    const input = await screen.findByRole("textbox");
    fireEvent.change(input, { target: { value: "not a url!" } });
    fireEvent.click(screen.getByRole("button", { name: /apply/i }));

    expect(input).toHaveAttribute("aria-invalid", "true");
    const ids = (input.getAttribute("aria-describedby") ?? "").split(" ");
    const error = document.getElementById(ids[0] ?? "");
    expect(error).not.toBeNull();
    expect(error).toHaveAttribute("role", "alert");
    expect(input).toHaveAccessibleDescription(/invalid|validation/i);
    // The error text is no focusable <pre> any more
    expect(error?.querySelector("pre")).toBeNull();
    expect(error?.querySelector("[tabindex]")).toBeNull();
  });
});

describe("Steps 5-6 re-entry (WIZ-01)", () => {
  it("Step6 shows the applied hosts change instead of asking again", () => {
    render(
      <Step6HostsModification
        deviceId="d1"
        deviceIp="192.168.1.1"
        octIp="192.168.1.50"
        onNext={vi.fn()}
        onPrevious={vi.fn()}
        onHostsModified={vi.fn()}
        saved={{
          customIp: "10.0.0.9",
          modifyData: { success: true, message: "ok", diff: "+ 10.0.0.9 bmx.bose.com" } as never,
        }}
      />
    );
    expect(screen.getByRole("heading", { level: 3 })).toBeInTheDocument();
    expect(document.querySelector(".hosts-success")).not.toBeNull();
    expect(document.querySelector(".hosts-modify-btn")).toBeNull();
    expect(screen.getByRole("button", { name: /next/i })).not.toBeDisabled();
    expect(mockModifyHosts).not.toHaveBeenCalled();
  });

  it("Step7 shows the applied NTP server instead of asking again", () => {
    render(
      <Step7NtpPatch
        deviceIp="192.168.1.1"
        onNext={vi.fn()}
        onPrevious={vi.fn()}
        saved={{ server: "ntp.example", result: { success: true, message: "patched" } as never }}
      />
    );
    expect(document.querySelector(".ntp-success")).not.toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("button", { name: /next/i })).not.toBeDisabled();
    expect(mockPatchNtp).not.toHaveBeenCalled();
  });
});

describe("Step8Verification re-entry (WIZ-01)", () => {
  const props = {
    deviceIp: "192.168.1.100",
    deviceId: "AABB",
    octIp: "192.168.1.50",
    ntpServer: null,
    onNext: vi.fn(),
    onPrevious: vi.fn(),
  };
  const FINALIZED = {
    success: true,
    uuid: "1",
    had_uuid: true,
    sources_written: true,
    sources_backup_path: "",
    system_config_written: true,
    message: "",
  };

  it("resumes a pending reboot from its start time instead of starting the wait again", () => {
    const sentAt = Date.now() - 30_000;
    const onSave = vi.fn();
    const { container } = render(
      <Step8Verification
        {...props}
        onSave={onSave}
        saved={{
          finalizeResult: FINALIZED,
          rebootSentAt: sentAt,
          rebootDone: false,
          verifyChecks: [],
          testResults: [],
          allTestsPassed: false,
          verified: false,
        }}
      />
    );
    const countdown = Number.parseInt(
      container.querySelector(".reboot-countdown")?.textContent ?? "0",
      10
    );
    expect(countdown).toBeLessThanOrEqual(REBOOT_EXPECTED_SECONDS - 30);
    expect(countdown).toBeGreaterThan(REBOOT_EXPECTED_SECONDS - 35);
    expect(mockRebootDevice).not.toHaveBeenCalled();
    expect(mockFinalizeDevice).not.toHaveBeenCalled();
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ rebootSentAt: sentAt }));
  });

  it("shows a finished verification instead of restarting it", () => {
    render(
      <Step8Verification
        {...props}
        saved={{
          finalizeResult: FINALIZED,
          rebootSentAt: null,
          rebootDone: true,
          verifyChecks: [{ name: "sources_complete", passed: true, message: "", details: {} }],
          testResults: [],
          allTestsPassed: true,
          verified: true,
        }}
      />
    );
    expect(screen.getByRole("button", { name: /next/i })).not.toBeDisabled();
    expect(screen.queryByRole("button", { name: /finalize/i })).toBeNull();
  });
});
