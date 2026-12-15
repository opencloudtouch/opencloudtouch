/**
 * Smoke tests for wizard Steps 3–8 — i18n rendering coverage
 *
 * These tests verify that each step renders without crashing and
 * covers the useTranslation / t() calls added in the i18n migration.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, act, waitFor, within } from "@testing-library/react";
import React from "react";
import { expectNoRawText } from "./helpers/translatedError";
import { i18next } from "../../src/i18n";

// Mock the wizard API to prevent async state updates during render
vi.mock("../../src/api/wizard", () => ({
  checkPorts: vi
    .fn()
    .mockResolvedValue({ success: true, has_ssh: true, message: "SSH access enabled" }),
  detectStrategy: vi.fn().mockResolvedValue({ strategy: "hosts", details: "" }),
  modifyConfig: vi.fn().mockResolvedValue({}),
  getServerInfo: vi.fn().mockResolvedValue({
    server_url: "http://192.168.1.50:7777",
    server_ip: "192.168.1.50",
    default_port: 7777,
  }),
  verifyRedirect: vi.fn().mockResolvedValue({ success: true }),
  rebootDevice: vi.fn().mockResolvedValue({}),
  createBackup: vi.fn().mockResolvedValue({ path: "/backup/file.bak" }),
  modifyHosts: vi.fn().mockResolvedValue({}),
  patchNtp: vi.fn().mockResolvedValue({}),
  validateHostname: vi.fn().mockResolvedValue({
    resolvable: true,
    resolved_ip: "192.168.1.50",
    matches_expected: true,
    error: null,
  }),
}));

// Mock framer-motion
vi.mock("framer-motion", () => ({
  motion: {
    div: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => (
      <div {...props}>{children}</div>
    ),
    span: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => (
      <span {...props}>{children}</span>
    ),
    ul: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => (
      <ul {...props}>{children}</ul>
    ),
    p: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => (
      <p {...props}>{children}</p>
    ),
  },
  AnimatePresence: ({ children }: React.PropsWithChildren) => children,
}));

// ------------------------------------------------------------------
// Step 3 — Power Cycle
// ------------------------------------------------------------------
describe("Step3PowerCycle — render", () => {
  it("renders the restart instructions and the initial waiting status", async () => {
    const { default: Step3 } = await import("../../src/components/wizard/Step3PowerCycle");
    render(
      <Step3
        deviceIp="192.168.1.1"
        deviceName="SoundTouch 10"
        onSSHDecision={vi.fn()}
        onPrevious={vi.fn()}
      />
    );

    // Real, specific content that would break if the step's copy or structure
    // were removed — not just "the page rendered something".
    expect(screen.getByRole("heading", { name: "Restart device" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Instructions" })).toBeInTheDocument();
    expect(screen.getByText("Insert USB drive")).toBeInTheDocument();
    expect(screen.getByText(/Waiting for device restart/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Check now/i })).toBeInTheDocument();
  });

  it("renders the SSH decision buttons with their real accessible names once ports are available", async () => {
    const { checkPorts } = await import("../../src/api/wizard");
    (checkPorts as ReturnType<typeof vi.fn>).mockResolvedValue({
      success: true,
      has_ssh: true,
      message: "SSH access enabled",
    });

    const { default: Step3 } = await import("../../src/components/wizard/Step3PowerCycle");
    render(
      <Step3
        deviceIp="192.168.1.1"
        deviceName="My Speaker"
        onSSHDecision={vi.fn()}
        onPrevious={vi.fn()}
      />
    );

    const checkBtn = screen.getByRole("button", { name: /Check now/i });
    await act(async () => {
      checkBtn.click();
    });

    // Not "at least one control exists" — the exact SSH-decision radios must
    // expose their real, translated accessible names.
    expect(screen.getByRole("radio", { name: /Enable SSH permanently/i })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Do not keep permanently/i })).toBeInTheDocument();
  });
});

// ------------------------------------------------------------------
// Step 3 — handleCheckPorts (port check button logic)
// ------------------------------------------------------------------
describe("Step3PowerCycle — handleCheckPorts", () => {
  it("shows success state when SSH is available", async () => {
    const { checkPorts } = await import("../../src/api/wizard");
    (checkPorts as ReturnType<typeof vi.fn>).mockResolvedValue({
      success: true,
      has_ssh: true,
      message: "SSH access enabled",
    });

    const { default: Step3 } = await import("../../src/components/wizard/Step3PowerCycle");
    render(
      <Step3
        deviceIp="192.168.1.1"
        deviceName="SoundTouch 10"
        onSSHDecision={vi.fn()}
        onPrevious={vi.fn()}
      />
    );

    const checkBtn = screen.getByRole("button", { name: /Check now/i });
    await act(async () => {
      checkBtn.click();
    });

    expect(checkPorts).toHaveBeenCalledWith({ device_ip: "192.168.1.1", timeout: 10 });
    expect(screen.getByText(/SSH available/i)).toBeInTheDocument();
  });

  it("shows error when SSH is not available", async () => {
    const { checkPorts } = await import("../../src/api/wizard");
    (checkPorts as ReturnType<typeof vi.fn>).mockResolvedValue({
      success: false,
      has_ssh: false,
      message: "SSH not accessible",
    });

    const { default: Step3 } = await import("../../src/components/wizard/Step3PowerCycle");
    render(
      <Step3
        deviceIp="192.168.1.1"
        deviceName="SoundTouch 10"
        onSSHDecision={vi.fn()}
        onPrevious={vi.fn()}
      />
    );

    const checkBtn = screen.getByRole("button", { name: /Check now/i });
    await act(async () => {
      checkBtn.click();
    });

    expect(screen.getByText(i18next.t("errors.sshFailed"))).toBeInTheDocument();
  });

  it("shows error message on API failure", async () => {
    const { checkPorts } = await import("../../src/api/wizard");
    (checkPorts as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("Network timeout"));

    const { default: Step3 } = await import("../../src/components/wizard/Step3PowerCycle");
    render(
      <Step3
        deviceIp="192.168.1.1"
        deviceName="SoundTouch 10"
        onSSHDecision={vi.fn()}
        onPrevious={vi.fn()}
      />
    );

    const checkBtn = screen.getByRole("button", { name: /Check now/i });
    await act(async () => {
      checkBtn.click();
    });

    expectNoRawText(document, "Network timeout");
  });
});

// ------------------------------------------------------------------
// Step 3 — SSH decision (two buttons, no risk questionnaire)
// ------------------------------------------------------------------
describe("Step3PowerCycle — SSH decision", () => {
  async function renderWithSSHAvailable(onSSHDecision = vi.fn()) {
    const { checkPorts } = await import("../../src/api/wizard");
    (checkPorts as ReturnType<typeof vi.fn>).mockResolvedValue({
      success: true,
      has_ssh: true,
      message: "SSH access enabled",
    });

    const { default: Step3 } = await import("../../src/components/wizard/Step3PowerCycle");
    render(
      <Step3
        deviceIp="192.168.1.1"
        deviceName="SoundTouch 10"
        onSSHDecision={onSSHDecision}
        onPrevious={vi.fn()}
      />
    );

    const checkBtn = screen.getByRole("button", { name: /Check now/i });
    await act(async () => {
      checkBtn.click();
    });
    return onSSHDecision;
  }

  it("shows only the two decision options once SSH is reachable", async () => {
    await renderWithSSHAvailable();

    expect(screen.getAllByRole("radio")).toHaveLength(2);
    expect(screen.getByRole("radio", { name: /Enable SSH permanently/i })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Do not keep permanently/i })).toBeInTheDocument();
    expect(document.querySelector(".risk-question")).toBeNull();
    expect(document.querySelector(".risk-level")).toBeNull();
  });

  it("keeps Next disabled until a decision is made", async () => {
    await renderWithSSHAvailable();

    const next = screen.getByRole("button", { name: /next/i });
    expect(next).toBeDisabled();
    await act(async () => {
      screen.getByRole("radio", { name: /Do not keep permanently/i }).click();
    });
    expect(next).not.toBeDisabled();
  });

  it("is a labelled radio group outside the status card, one consequence per option (WIZ-11)", async () => {
    await renderWithSSHAvailable();

    const group = screen.getByRole("group", { name: /SSH/i });
    expect(group.tagName).toBe("FIELDSET");
    expect(group.closest(".power-cycle-check")).toBeNull();
    const radios = within(group).getAllByRole("radio");
    expect(radios).toHaveLength(2);
    for (const radio of radios) {
      // Each option names its consequence as the radio's description
      expect(radio.getAttribute("aria-describedby")).toBeTruthy();
      expect(radio).toHaveAccessibleDescription(/sshTemporaryHint|sshPermanentHint|.{10,}/);
    }
  });

  it("does not style the selected 'temporary' option as success", async () => {
    await renderWithSSHAvailable();

    const temporary = screen.getByRole("radio", { name: /Do not keep permanently/i });
    await act(async () => {
      temporary.click();
    });
    expect(temporary).toBeChecked();
    const row = temporary.closest(".ssh-option");
    expect(row).toHaveClass("ssh-option--selected");
    expect(row?.className).not.toMatch(/success/);
    expect(row?.closest(".wz-status--success")).toBeNull();
  });

  it("restores the stored check and choice on re-entry, without a new check (WIZ-01)", async () => {
    const { checkPorts } = await import("../../src/api/wizard");
    (checkPorts as ReturnType<typeof vi.fn>).mockClear();
    const onSave = vi.fn();
    const { default: Step3 } = await import("../../src/components/wizard/Step3PowerCycle");
    render(
      <Step3
        deviceIp="192.168.1.1"
        deviceName="SoundTouch 10"
        onSSHDecision={vi.fn()}
        onPrevious={vi.fn()}
        saved={{ portsAvailable: true, decision: true }}
        onSave={onSave}
      />
    );

    expect(screen.getByRole("radio", { name: /Enable SSH permanently/i })).toBeChecked();
    expect(screen.getByRole("button", { name: /next/i })).not.toBeDisabled();
    expect(checkPorts).not.toHaveBeenCalled();
    expect(onSave).toHaveBeenLastCalledWith({ portsAvailable: true, decision: true });
  });

  it.each([
    [/Enable SSH permanently/i, true],
    [/Do not keep permanently/i, false],
  ])("passes the chosen decision %s to onSSHDecision", async (label, expected) => {
    const onSSHDecision = await renderWithSSHAvailable();

    await act(async () => {
      screen.getByRole("radio", { name: label }).click();
    });
    await act(async () => {
      screen.getByRole("button", { name: /next/i }).click();
    });

    expect(onSSHDecision).toHaveBeenCalledWith(expected);
  });
});

// ------------------------------------------------------------------
// Step 4 — Backup
// ------------------------------------------------------------------
describe("Step4Backup — render", () => {
  it("disables next button while backup is in progress", async () => {
    // createBackup that never resolves — simulates in-progress backup
    const { createBackup } = await import("../../src/api/wizard");
    (createBackup as ReturnType<typeof vi.fn>).mockReturnValue(new Promise(() => {}));

    const { default: Step4 } = await import("../../src/components/wizard/Step4Backup");
    render(
      <Step4
        deviceId="device-1"
        deviceIp="192.168.1.1"
        deviceName="SoundTouch 10"
        onNext={vi.fn()}
        onPrevious={vi.fn()}
        onBackupComplete={vi.fn()}
      />
    );

    const nextBtn = screen.getByRole("button", { name: /next/i });
    expect(nextBtn).not.toBeDisabled();

    // Click "create backup"
    const backupBtn = screen.getByRole("button", { name: /create backup/i });
    await act(async () => {
      backupBtn.click();
    });

    expect(nextBtn).toBeDisabled();
  });

  it("re-enables next button after backup completes", async () => {
    const { createBackup } = await import("../../src/api/wizard");
    (createBackup as ReturnType<typeof vi.fn>).mockResolvedValue({
      success: true,
      message: "OK",
      volumes: [],
      total_size_mb: 1.0,
      total_duration_seconds: 2.0,
    });

    const { default: Step4 } = await import("../../src/components/wizard/Step4Backup");
    render(
      <Step4
        deviceId="device-1"
        deviceIp="192.168.1.1"
        deviceName="SoundTouch 10"
        onNext={vi.fn()}
        onPrevious={vi.fn()}
        onBackupComplete={vi.fn()}
      />
    );

    const backupBtn = screen.getByRole("button", { name: /create backup/i });
    await act(async () => {
      backupBtn.click();
    });

    const nextBtn = screen.getByRole("button", { name: /next/i });
    expect(nextBtn).not.toBeDisabled();
  });
});

// ------------------------------------------------------------------
// Step 6 — Hosts Modification
// ------------------------------------------------------------------
describe("Step6HostsModification — render", () => {
  it("renders the pre-filled server IP and the required domain list", async () => {
    const { default: Step6 } = await import("../../src/components/wizard/Step6HostsModification");
    render(
      <Step6
        deviceId="device-1"
        deviceIp="192.168.1.1"
        octIp="192.168.1.100"
        onNext={vi.fn()}
        onPrevious={vi.fn()}
        onHostsModified={vi.fn()}
      />
    );

    expect(screen.getByRole("heading", { name: "Modify hosts file" })).toBeInTheDocument();
    // The OCT server IP field is pre-filled from the octIp prop, not left blank.
    expect(screen.getByLabelText(/OpenCloudTouch server IP/i)).toHaveValue("192.168.1.100");
    // A required (non-deselectable) domain from the real domain list must be shown.
    expect(screen.getByText("bose.vtuner.com")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Modify hosts file now/i })).toBeInTheDocument();
  });

  it("says which speaker functions OCT does not replace", async () => {
    const { default: Step6 } = await import("../../src/components/wizard/Step6HostsModification");
    render(
      <Step6
        deviceId="device-1"
        deviceIp="192.168.1.1"
        octIp="192.168.1.100"
        onNext={vi.fn()}
        onPrevious={vi.fn()}
        onHostsModified={vi.fn()}
      />
    );

    expect(screen.getByText(/voice assistant \(Alexa\)/i)).toHaveTextContent(
      "Alexa does not work through OCT"
    );
  });

  it("calls onHostsModified with result and trimmed custom IP", async () => {
    const mockResult = { success: true, message: "OK" };
    const { modifyHosts } = await import("../../src/api/wizard");
    (modifyHosts as ReturnType<typeof vi.fn>).mockResolvedValue(mockResult);

    const onHostsModified = vi.fn();
    const { default: Step6 } = await import("../../src/components/wizard/Step6HostsModification");

    render(
      <Step6
        deviceId="device-1"
        deviceIp="192.168.1.1"
        octIp="  10.0.0.5  "
        onNext={vi.fn()}
        onPrevious={vi.fn()}
        onHostsModified={onHostsModified}
      />
    );

    // Click the modify-hosts button
    const modifyBtn = document.querySelector<HTMLButtonElement>("button.hosts-modify-btn");
    if (!modifyBtn) throw new Error("Modify hosts button not found");
    await act(async () => {
      modifyBtn.click();
    });

    await waitFor(() => {
      expect(onHostsModified).toHaveBeenCalledWith(mockResult, "10.0.0.5");
    });
  });
});

// ------------------------------------------------------------------
// Step 7 — NTP Patch (optional, skippable)
// ------------------------------------------------------------------
describe("Step7NtpPatch — render", () => {
  it("renders the optional-step notice and a pre-filled server field", async () => {
    const { default: Step7 } = await import("../../src/components/wizard/Step7NtpPatch");
    render(<Step7 deviceIp="192.168.1.1" onNext={vi.fn()} onPrevious={vi.fn()} />);

    expect(screen.getByText(/optional/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/NTP server/i)).toHaveValue("pool.ntp.org");
    expect(screen.getByRole("button", { name: /Apply NTP server/i })).toBeInTheDocument();
  });

  it("calls onNext with the trimmed server after a successful patch", async () => {
    const { patchNtp } = await import("../../src/api/wizard");
    (patchNtp as ReturnType<typeof vi.fn>).mockResolvedValue({
      success: true,
      message: "NTP server set to pool.ntp.org",
    });

    const onNext = vi.fn();
    const { default: Step7 } = await import("../../src/components/wizard/Step7NtpPatch");
    render(<Step7 deviceIp="192.168.1.1" onNext={onNext} onPrevious={vi.fn()} />);

    const patchBtn = screen.getByRole("button", { name: /Apply NTP server/i });
    await act(async () => {
      patchBtn.click();
    });

    await waitFor(() => {
      expect(screen.getByText("NTP server set to pool.ntp.org")).toBeInTheDocument();
    });

    const nextBtn = screen.getByRole("button", { name: /next/i });
    await act(async () => {
      nextBtn.click();
    });
    expect(onNext).toHaveBeenCalledWith("pool.ntp.org");
  });

  it("calls onNext(null) when the step is skipped", async () => {
    const onNext = vi.fn();
    const { default: Step7 } = await import("../../src/components/wizard/Step7NtpPatch");
    render(<Step7 deviceIp="192.168.1.1" onNext={onNext} onPrevious={vi.fn()} />);

    const skipBtn = screen.getByRole("button", { name: /skip/i });
    await act(async () => {
      skipBtn.click();
    });
    expect(onNext).toHaveBeenCalledWith(null);
  });

  it("no longer offers Skip once the patch has succeeded (would discard it)", async () => {
    const { patchNtp } = await import("../../src/api/wizard");
    (patchNtp as ReturnType<typeof vi.fn>).mockResolvedValue({
      success: true,
      message: "NTP server set to pool.ntp.org",
    });

    const { default: Step7 } = await import("../../src/components/wizard/Step7NtpPatch");
    render(<Step7 deviceIp="192.168.1.1" onNext={vi.fn()} onPrevious={vi.fn()} />);

    const patchBtn = screen.getByRole("button", { name: /Apply NTP server/i });
    await act(async () => {
      patchBtn.click();
    });

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /skip/i })).not.toBeInTheDocument();
    });
  });

  it("shows an error message when the patch fails", async () => {
    const { patchNtp } = await import("../../src/api/wizard");
    (patchNtp as ReturnType<typeof vi.fn>).mockResolvedValue({
      success: false,
      message: "ntpd sync failed",
    });

    const { default: Step7 } = await import("../../src/components/wizard/Step7NtpPatch");
    render(<Step7 deviceIp="192.168.1.1" onNext={vi.fn()} onPrevious={vi.fn()} />);

    const patchBtn = screen.getByRole("button", { name: /Apply NTP server/i });
    await act(async () => {
      patchBtn.click();
    });

    await waitFor(() => {
      expectNoRawText(document, "ntpd sync failed");
      expect(
        screen.getByText(i18next.t("errors.unknown"), { selector: "p, span, div" })
      ).toBeInTheDocument();
    });
  });
});

// ------------------------------------------------------------------
// Step 8 — Completion
// ------------------------------------------------------------------
const ALL_DONE = {
  1: "done",
  2: "done",
  3: "done",
  4: "done",
  5: "done",
  6: "done",
  7: "done",
} as const;

describe("Step9Completion — render", () => {
  it("shows the backup location when a backup was created", async () => {
    const { default: Step9 } = await import("../../src/components/wizard/Step9Completion");
    render(
      <Step9
        deviceName="SoundTouch 10"
        backupPath="/backup/remote_services.bak"
        ntpServer={null}
        outcomes={ALL_DONE}
        onFinish={vi.fn()}
      />
    );

    expect(screen.getByRole("heading", { name: "Congratulations" })).toBeInTheDocument();
    expect(
      screen.getByText("SoundTouch 10 has been successfully configured for OpenCloudTouch.")
    ).toBeInTheDocument();
    expect(screen.getByText("/backup/remote_services.bak")).toBeInTheDocument();
    expect(screen.queryByText("No backup created")).not.toBeInTheDocument();
  });

  it("shows the patched NTP server in the summary when set", async () => {
    const { default: Step9 } = await import("../../src/components/wizard/Step9Completion");
    render(
      <Step9
        deviceName="SoundTouch 10"
        backupPath="/backup/remote_services.bak"
        ntpServer="pool.ntp.org"
        outcomes={ALL_DONE}
        onFinish={vi.fn()}
      />
    );

    expect(screen.getByText(/pool\.ntp\.org/)).toBeInTheDocument();
  });

  it("shows a no-backup warning when backupPath is null", async () => {
    const { default: Step9 } = await import("../../src/components/wizard/Step9Completion");
    render(
      <Step9
        deviceName="SoundTouch 10"
        backupPath={null}
        ntpServer={null}
        outcomes={{ ...ALL_DONE, 3: "skipped" }}
        onFinish={vi.fn()}
      />
    );

    expect(screen.getByText("No backup created")).toBeInTheDocument();
    expect(screen.getByText(/No backup of your device was created/i)).toBeInTheDocument();
    expect(screen.queryByText("/backup/remote_services.bak")).not.toBeInTheDocument();
  });
});
