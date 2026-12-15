/**
 * Smoke tests for wizard Steps 3–8 — i18n rendering coverage
 *
 * These tests verify that each step renders without crashing and
 * covers the useTranslation / t() calls added in the i18n migration.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, act, waitFor, fireEvent } from "@testing-library/react";
import React from "react";
import { expectNoRawText } from "./helpers/translatedError";
import { i18next } from "../../src/i18n";
import { WizardMemoryContext } from "../../src/hooks/useWizardState";

// Mock the wizard API to prevent async state updates during render
const mockNavigate = vi.hoisted(() => vi.fn());
vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router")>()),
  useNavigate: () => mockNavigate,
}));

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

    // Not "at least one button exists" — the exact SSH-decision buttons must
    // expose their real, translated accessible names.
    expect(screen.getByRole("button", { name: /Enable SSH permanently/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Do not keep permanently/i })).toBeInTheDocument();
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

  it("shows only the two decision buttons once SSH is reachable", async () => {
    await renderWithSSHAvailable();

    expect(screen.getByRole("button", { name: /Enable SSH permanently/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Do not keep permanently/i })).toBeInTheDocument();
    expect(document.querySelector(".risk-question")).toBeNull();
    expect(document.querySelector(".risk-level")).toBeNull();
  });

  it("keeps Next disabled until a decision is made", async () => {
    await renderWithSSHAvailable();

    const next = screen.getByRole("button", { name: /next/i });
    expect(next).toBeDisabled();
    await act(async () => {
      screen.getByRole("button", { name: /Do not keep permanently/i }).click();
    });
    expect(next).not.toBeDisabled();
  });

  it.each([
    [/Enable SSH permanently/i, true],
    [/Do not keep permanently/i, false],
  ])("passes the chosen decision %s to onSSHDecision", async (label, expected) => {
    const onSSHDecision = await renderWithSSHAvailable();

    await act(async () => {
      screen.getByRole("button", { name: label }).click();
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
describe("Step9Completion — two stages", () => {
  const renderStep = async (
    props: { backupPath?: string | null; ntpServer?: string | null } = {},
    memory = new Map<string, unknown>(),
    handlers: { onFinish?: () => void; onPrevious?: () => void } = {}
  ) => {
    const { default: Step9 } = await import("../../src/components/wizard/Step9Completion");
    render(
      <WizardMemoryContext value={memory}>
        <Step9
          deviceName="SoundTouch 10"
          backupPath={props.backupPath ?? null}
          ntpServer={props.ntpServer ?? null}
          onFinish={handlers.onFinish ?? vi.fn()}
          onPrevious={handlers.onPrevious}
        />
      </WizardMemoryContext>
    );
  };
  const finish = async () => {
    await act(async () => {
      screen.getByRole("button", { name: "Understood, finish" }).click();
    });
  };
  const rows = () =>
    [...document.querySelectorAll(".wz-sum-list .wz-sum-text")].map((e) => e.textContent);

  it("first says what OCT does not replace, with Back and the finish button", async () => {
    const onPrevious = vi.fn();
    const onFinish = vi.fn();
    await renderStep({}, new Map(), { onPrevious, onFinish });

    expect(screen.getByRole("heading", { name: "What OCT does not replace" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/Alexa/);
    expect(screen.getByText("If you do not want that")).toBeInTheDocument();
    expect(onFinish).not.toHaveBeenCalled();
    screen.getByRole("button", { name: /back/i }).click();
    expect(onPrevious).toHaveBeenCalledTimes(1);
  });

  it("'Understood, finish' only moves to the summary and reports nothing to the server", async () => {
    const onFinish = vi.fn();
    await renderStep({}, new Map(), { onFinish });
    await finish();

    expect(onFinish).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "SoundTouch 10 is set up" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "To the speakers" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /back/i })).not.toBeInTheDocument();
    expect(screen.getByText(/never changes an existing one/)).toBeInTheDocument();
  });

  it("names permanent SSH, the backup with its path and the NTP server when they happened", async () => {
    await renderStep(
      { backupPath: "/backup/remote_services.bak", ntpServer: "pool.ntp.org" },
      new Map<string, unknown>([
        ["power:sshDecision", true],
        ["backup:data", { success: true }],
        ["verify:finalize", { language_changed: true }],
      ])
    );
    await finish();

    expect(rows()).toEqual([
      "Done · SSH stays on permanently.",
      "Done · Backup created. /backup/remote_services.bak",
      "Done · Time server set (pool.ntp.org).",
      "Done · Speaker language set.",
    ]);
  });

  it("marks temporary SSH, a missing backup and a skipped time server as such", async () => {
    await renderStep(
      {},
      new Map<string, unknown>([
        ["power:sshDecision", false],
        ["backup:data", { success: false }],
        ["verify:finalize", { language_error: "x" }],
      ])
    );
    await finish();

    expect(rows()).toEqual([
      "Temporary · SSH was only open for the setup and is not kept permanently.",
      "Skipped · No backup created.",
      "Skipped · Time server not set.",
      "Not set · Speaker language: set it later in the device diagnosis.",
    ]);
  });

  it("leaves out the SSH and language rows when nothing is known about them", async () => {
    await renderStep();
    await finish();
    expect(rows()).toEqual(["Skipped · No backup created.", "Skipped · Time server not set."]);
  });

  it("the last button sends the completion once; the wizard navigates afterwards", async () => {
    const onFinish = vi.fn();
    await renderStep({}, new Map(), { onFinish });
    await finish();
    await act(async () => {
      screen.getByRole("button", { name: "To the speakers" }).click();
    });
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});

// ------------------------------------------------------------------
// Going back and forth (plan W8): each step comes back as it was left, its action can be repeated,
// and Back is locked while the action runs.
// ------------------------------------------------------------------
describe("wizard steps keep their result when the user comes back", () => {
  const api = async () => {
    const mod = await import("../../src/api/wizard");
    const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
    return {
      checkPorts: mocked(mod.checkPorts),
      createBackup: mocked(mod.createBackup),
      detectStrategy: mocked(mod.detectStrategy),
      modifyConfig: mocked(mod.modifyConfig),
      validateHostname: mocked(mod.validateHostname),
      modifyHosts: mocked(mod.modifyHosts),
      patchNtp: mocked(mod.patchNtp),
    };
  };
  /** Renders a step inside the wizard memory; `unmount` stands for leaving the step. */
  const renderInWizard = (memory: Map<string, unknown>, ui: React.ReactElement) =>
    render(<WizardMemoryContext value={memory}>{ui}</WizardMemoryContext>);
  const click = async (name: RegExp) => {
    await act(async () => {
      screen.getByRole("button", { name }).click();
    });
  };

  it("Step 2 (start and SSH) keeps the check and the choice, and can check again", async () => {
    const { checkPorts } = await api();
    checkPorts.mockResolvedValue({ success: true, has_ssh: true, message: "ok" });
    const { default: Step3 } = await import("../../src/components/wizard/Step3PowerCycle");
    const ui = (
      <Step3
        deviceIp="192.168.1.1"
        deviceName="SoundTouch 10"
        onSSHDecision={vi.fn()}
        onPrevious={vi.fn()}
      />
    );
    const memory = new Map<string, unknown>();
    const first = renderInWizard(memory, ui);
    await click(/Check now/i);
    await click(/Enable SSH permanently/i);
    first.unmount();

    renderInWizard(memory, ui);
    expect(screen.getByText(/SSH available/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Enable SSH permanently/i })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(screen.getByRole("button", { name: /next/i })).toBeEnabled();
    checkPorts.mockClear();
    await click(/Check again/i);
    expect(checkPorts).toHaveBeenCalledTimes(1);
  });

  it("Step 2 locks Back and Next while the check runs", async () => {
    const { checkPorts } = await api();
    checkPorts.mockResolvedValueOnce({ success: true, has_ssh: true, message: "ok" });
    const { default: Step3 } = await import("../../src/components/wizard/Step3PowerCycle");
    renderInWizard(
      new Map(),
      <Step3
        deviceIp="192.168.1.1"
        deviceName="SoundTouch 10"
        onSSHDecision={vi.fn()}
        onPrevious={vi.fn()}
      />
    );
    await click(/Check now/i);
    await click(/Enable SSH permanently/i);
    checkPorts.mockReturnValueOnce(new Promise(() => {}));
    await click(/Check again/i);
    expect(screen.getByRole("button", { name: /^back$/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /next/i })).toBeDisabled();
  });

  const backupResult = {
    success: true,
    message: "OK",
    volumes: [
      {
        volume: "rootfs",
        path: "/media/usb1/oct-backup/ST-20261215-103000-rootfs.tar",
        size_mb: 1,
        duration_seconds: 2,
      },
    ],
    total_size_mb: 1,
    total_duration_seconds: 2,
  };
  const backupStep = async () => {
    const { default: Step4 } = await import("../../src/components/wizard/Step4Backup");
    return (
      <Step4
        deviceId="device-1"
        deviceIp="192.168.1.1"
        deviceName="SoundTouch 10"
        onNext={vi.fn()}
        onPrevious={vi.fn()}
        onBackupComplete={vi.fn()}
      />
    );
  };

  it("Step 3 (backup) keeps the result and files, and can create another backup", async () => {
    const { createBackup } = await api();
    createBackup.mockResolvedValue(backupResult);
    const ui = await backupStep();
    const memory = new Map<string, unknown>();
    const first = renderInWizard(memory, ui);
    await click(/create backup/i);
    first.unmount();

    renderInWizard(memory, ui);
    expect(screen.getByText("/media/usb1/oct-backup/ST-20261215-103000-rootfs.tar")).toBeVisible();
    createBackup.mockClear();
    await click(/create another backup/i);
    expect(createBackup).toHaveBeenCalledTimes(1);
  });

  it("Step 3 locks Back while the backup runs", async () => {
    const { createBackup } = await api();
    createBackup.mockReturnValue(new Promise(() => {}));
    renderInWizard(new Map(), await backupStep());
    await click(/create backup/i);
    expect(screen.getByRole("button", { name: /^back$/i })).toBeDisabled();
  });

  const configStep = async () => {
    const { default: Step5 } = await import("../../src/components/wizard/Step5ConfigModification");
    return (
      <Step5
        deviceId="device-1"
        deviceIp="192.168.1.1"
        octUrl="http://192.168.1.50:7777"
        onNext={vi.fn()}
        onPrevious={vi.fn()}
        onConfigModified={vi.fn()}
      />
    );
  };
  const reachableHost = {
    resolvable: true,
    resolved_ip: "192.168.1.60",
    matches_expected: null,
    oct_reachable: true,
    error: null,
    oct_error: null,
  };

  it("Step 4 (configuration) keeps the typed address and the result, and can apply again", async () => {
    const { modifyConfig, validateHostname, detectStrategy } = await api();
    validateHostname.mockResolvedValue(reachableHost);
    modifyConfig.mockResolvedValue({
      success: true,
      old_url: "https://streaming.bose.com",
      new_url: "http://192.168.1.60:7777",
      backup_path: null,
      diff: null,
    });
    const ui = await configStep();
    const memory = new Map<string, unknown>();
    const first = renderInWizard(memory, ui);
    const input = await screen.findByLabelText(/Server URL/i);
    fireEvent.change(input, { target: { value: "192.168.1.60" } });
    await click(/Apply configuration/i);
    expect(modifyConfig).toHaveBeenCalledTimes(1);
    first.unmount();

    detectStrategy.mockClear();
    renderInWizard(memory, ui);
    expect(detectStrategy).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/Server URL/i)).toHaveValue("192.168.1.60");
    expect(screen.getByRole("button", { name: /next/i })).toBeEnabled();
    // the repeat is the second choice, with its cost right under it
    const again = screen.getByRole("button", { name: /Apply configuration again/i });
    expect(again).toHaveClass("btn-outline");
    expect(again.closest(".wz-repeat")).toHaveTextContent(/"Verification" step starts over/);
    await click(/Apply configuration again/i);
    expect(modifyConfig).toHaveBeenCalledTimes(2);
  });

  it("Step 4 locks Back while the change runs", async () => {
    const { modifyConfig, validateHostname } = await api();
    validateHostname.mockResolvedValue(reachableHost);
    modifyConfig.mockReturnValue(new Promise(() => {}));
    renderInWizard(new Map(), await configStep());
    await screen.findByLabelText(/Server URL/i);
    await click(/Apply configuration/i);
    expect(screen.getByRole("button", { name: /^back$/i })).toBeDisabled();
    expect(
      screen.getByText(/Back is possible as soon as this step is finished/)
    ).toBeInTheDocument();
  });

  const hostsStep = async () => {
    const { default: Step6 } = await import("../../src/components/wizard/Step6HostsModification");
    return (
      <Step6
        deviceId="device-1"
        deviceIp="192.168.1.1"
        octIp="192.168.1.50"
        onNext={vi.fn()}
        onPrevious={vi.fn()}
        onHostsModified={vi.fn()}
      />
    );
  };

  it("Step 5 (hosts) keeps the options and the result, and can change the file again", async () => {
    const { modifyHosts } = await api();
    modifyHosts.mockResolvedValue({ success: true, diff: "+ bmx.bose.com", backup_path: null });
    const ui = await hostsStep();
    const memory = new Map<string, unknown>();
    const first = renderInWizard(memory, ui);
    fireEvent.click(screen.getByLabelText("update.bose.com"));
    await click(/Modify hosts file now/i);
    first.unmount();

    renderInWizard(memory, ui);
    expect(screen.getByLabelText("update.bose.com")).toBeChecked();
    expect(screen.getByRole("button", { name: /next/i })).toBeEnabled();
    modifyHosts.mockClear();
    await click(/Modify hosts file again/i);
    expect(modifyHosts).toHaveBeenCalledWith(expect.objectContaining({ include_optional: true }));
  });

  it("Step 5 locks Back while the change runs", async () => {
    const { modifyHosts } = await api();
    modifyHosts.mockReturnValue(new Promise(() => {}));
    renderInWizard(new Map(), await hostsStep());
    await click(/Modify hosts file now/i);
    expect(screen.getByRole("button", { name: /^back$/i })).toBeDisabled();
  });

  it("Step 6 (time server) keeps the server and the result, and can apply it again", async () => {
    const { patchNtp } = await api();
    patchNtp.mockResolvedValue({ success: true, message: "NTP server set to time.example" });
    const onPatched = vi.fn();
    const onNext = vi.fn();
    const { default: Step7 } = await import("../../src/components/wizard/Step7NtpPatch");
    const ui = (
      <Step7 deviceIp="192.168.1.1" onNext={onNext} onPrevious={vi.fn()} onPatched={onPatched} />
    );
    const memory = new Map<string, unknown>();
    const first = renderInWizard(memory, ui);
    fireEvent.change(screen.getByLabelText(/NTP server/i), { target: { value: "time.example" } });
    await click(/Apply NTP server/i);
    expect(onPatched).toHaveBeenCalledTimes(1);
    first.unmount();

    renderInWizard(memory, ui);
    expect(screen.getByText("NTP server set to time.example")).toBeInTheDocument();
    expect(screen.getByLabelText(/NTP server/i)).toHaveValue("time.example");
    await click(/Apply NTP server again/i);
    expect(patchNtp).toHaveBeenLastCalledWith({
      device_ip: "192.168.1.1",
      ntp_server: "time.example",
    });
    expect(onPatched).toHaveBeenCalledTimes(2);
    await click(/next/i);
    expect(onNext).toHaveBeenCalledWith("time.example");
  });

  it("Step 6 locks Back while the change runs", async () => {
    const { patchNtp } = await api();
    patchNtp.mockReturnValue(new Promise(() => {}));
    const { default: Step7 } = await import("../../src/components/wizard/Step7NtpPatch");
    renderInWizard(
      new Map(),
      <Step7 deviceIp="192.168.1.1" onNext={vi.fn()} onPrevious={vi.fn()} />
    );
    await click(/Apply NTP server/i);
    expect(screen.getByRole("button", { name: /^back$/i })).toBeDisabled();
  });
});
