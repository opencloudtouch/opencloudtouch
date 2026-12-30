/**
 * Tests for Step8Verification — finalize, reboot, full verification
 *
 * Tests the Issue #184 flow: finalize device (Sources.xml), mandatory reboot with
 * a wait for the speaker to go and come back, account pairing via setMargeAccount (GAP-03), then full verification.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { expectReadOnce } from "./helpers/readOnce";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import React from "react";

// Mock wizard API — hoisted mock functions
const mockFinalizeDevice = vi.fn();
const mockVerifySetup = vi.fn();
const mockVerifyRedirect = vi.fn();
const mockRebootDevice = vi.fn();
const mockPairAccount = vi.fn();

vi.mock("../../src/api/wizard", () => ({
  finalizeDevice: (...args: unknown[]) => mockFinalizeDevice(...args),
  verifySetup: (...args: unknown[]) => mockVerifySetup(...args),
  verifyRedirect: (...args: unknown[]) => mockVerifyRedirect(...args),
  rebootDevice: (...args: unknown[]) => mockRebootDevice(...args),
  pairAccount: (...args: unknown[]) => mockPairAccount(...args),
}));

// OCT's diagnosis of the speaker, polled after the restart command (plan W7)
const mockGetDeviceDiagnosis = vi.fn();
vi.mock("../../src/api/diagnostics", () => ({
  getDeviceDiagnosis: (...args: unknown[]) => mockGetDeviceDiagnosis(...args),
}));
const diagnosis = (code: string) => ({ device_id: "AABBCCDDEEFF", findings: [{ code }] });
const GONE = diagnosis("reachable.no_answer");
const BACK = diagnosis("reachable.ok");
/** Default restart: gone at the first poll (3 s), back at the second (6 s). */
const RESTART_MS = 6000;

// Every test starts with a speaker that pairs successfully after the reboot.
beforeEach(() => {
  mockGetDeviceDiagnosis.mockReset();
  mockGetDeviceDiagnosis.mockResolvedValueOnce(GONE).mockResolvedValue(BACK);
  mockPairAccount.mockResolvedValue({
    success: true,
    uuid: "5522049",
    had_uuid: true,
    message: "paired",
    error: null,
  });
});

// Mock framer-motion (not available in jsdom)
vi.mock("framer-motion", () => ({
  motion: {
    div: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => (
      <div {...props}>{children}</div>
    ),
    span: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => (
      <span {...props}>{children}</span>
    ),
  },
  AnimatePresence: ({ children }: React.PropsWithChildren) => children,
}));

import Step8Verification from "../../src/components/wizard/Step8Verification";
import { i18next } from "../../src/i18n";
import { expectNoRawText } from "./helpers/translatedError";
import { WizardMemoryContext } from "../../src/hooks/useWizardState";

const defaultProps = {
  deviceIp: "192.168.1.100",
  deviceId: "AABBCCDDEEFF",
  deviceName: "Küche",
  octIp: "192.168.1.50",
  ntpServer: null,
  onNext: vi.fn(),
  onPrevious: vi.fn(),
};

/** Helper: mock a successful finalize + verify flow to reach DNS phase */
function mockSuccessFlow() {
  mockFinalizeDevice.mockResolvedValue({
    success: true,
    uuid: "5522049",
    had_uuid: false,
    sources_written: true,
    sources_backup_path: "/mnt/nv/BoseApp-Persistence/1/Sources.xml.bak",
    system_config_written: true,
    message: "Device finalized: UUID=5522049, Sources=written, SystemConfig=created",
  });
  mockVerifySetup.mockResolvedValue({
    success: true,
    checks: [
      {
        name: "uuid_present",
        passed: true,
        message: "Device UUID: 5522049",
        details: { uuid: "5522049" },
      },
      {
        name: "sources_complete",
        passed: true,
        message: "All 5 required sources present",
        details: {
          found: ["AUX", "BLUETOOTH", "QPLAY", "TUNEIN", "STORED_MUSIC", "PRODUCT"],
          missing: [],
        },
      },
    ],
    passed_count: 2,
    failed_count: 0,
    message: "2/2 checks passed",
  });
}

describe("Step8Verification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ===================================================================
  // Initial render
  // ===================================================================

  it("renders finalize button in idle state", () => {
    render(<Step8Verification {...defaultProps} />);
    expect(screen.getByRole("button", { name: /finalize/i })).toBeInTheDocument();
  });

  it("renders navigation buttons", () => {
    render(<Step8Verification {...defaultProps} />);
    expect(screen.getByRole("button", { name: /back/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /next/i })).toBeInTheDocument();
  });

  it("disables next button initially (no tests passed yet)", () => {
    render(<Step8Verification {...defaultProps} />);
    expect(screen.getByRole("button", { name: /next/i })).toBeDisabled();
  });

  it("does not show reboot section before finalize", () => {
    render(<Step8Verification {...defaultProps} />);
    // Reboot section only appears after finalize succeeds
    const buttons = screen.getAllByRole("button");
    const rebootBtn = buttons.find((b) =>
      (b.textContent || "").toLowerCase().includes("restart device")
    );
    expect(rebootBtn).toBeFalsy();
  });

  // ===================================================================
  // Finalize — success path
  // ===================================================================

  it("opens in its reset state after an earlier step was repeated", () => {
    const memory = new Map<string, unknown>([["verify:reset", true]]);
    render(
      <WizardMemoryContext value={memory}>
        <Step8Verification {...defaultProps} />
      </WizardMemoryContext>
    );
    expect(screen.getByText("Verification starts over")).toBeInTheDocument();
    // every check says in words that it has not run (no empty dots)
    expect(screen.getAllByText(/: not checked yet$/)).toHaveLength(3);
    expect(screen.getByRole("button", { name: "Start verification" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /finalize/i })).toBeNull();
  });

  it("calls finalizeDevice with correct device_ip and device_id", async () => {
    mockSuccessFlow();

    render(<Step8Verification {...defaultProps} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /finalize/i }));
    });

    expect(mockFinalizeDevice).toHaveBeenCalledWith({
      device_ip: "192.168.1.100",
      device_id: "AABBCCDDEEFF",
      language: "en",
    });
  });

  it.each([
    [{ language_changed: true }, /Speaker language set/, "passed"],
    [{ language_error: "unreadable" }, /Speaker language could not be set/, "warning"],
  ])("shows the language step's outcome (%o)", async (extra, expected, tone) => {
    mockSuccessFlow();
    mockFinalizeDevice.mockResolvedValue({ ...(await mockFinalizeDevice()), ...extra });

    render(<Step8Verification {...defaultProps} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /finalize/i }));
    });

    expect(screen.getByText(expected)).toBeInTheDocument();
    // a failed language is a warning (icon and word), never an error
    expect(screen.getByText(expected).closest(".verify-check-item")).toHaveClass(tone);
    // A language problem never blocks the setup: the reboot step follows
    expect(screen.getByRole("button", { name: /restart/i })).toBeInTheDocument();
  });

  it.each([
    ["household", /Speaker uses the shared OCT account: 5522049/],
    ["unknown", /Device UUID set: 5522049/],
  ])("words the UUID line by source (%s)", async (uuidSource, expected) => {
    mockSuccessFlow();
    mockFinalizeDevice.mockResolvedValue({
      ...(await mockFinalizeDevice()),
      uuid_source: uuidSource,
    });

    render(<Step8Verification {...defaultProps} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /finalize/i }));
    });

    expect(screen.getByText(expected)).toBeInTheDocument();
  });

  it("does not call verifySetup immediately after finalize (needs reboot first)", async () => {
    mockSuccessFlow();

    render(<Step8Verification {...defaultProps} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /finalize/i }));
    });

    // verifySetup must NOT be called right after finalize — reboot is required first
    expect(mockVerifySetup).not.toHaveBeenCalled();
  });

  it("shows reboot button after successful finalize", async () => {
    mockSuccessFlow();

    render(<Step8Verification {...defaultProps} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /finalize/i }));
    });

    await waitFor(() => {
      expect(document.body.textContent).toContain("Device UUID set: 5522049");
      // Plan W9: an existing Sources.xml is left alone and gets no line; SystemConfigurationDB.xml is not touched
      expect(document.body.textContent).not.toContain("Sources file created");
      expect(document.body.textContent).not.toContain("Sources.xml");
      expect(document.body.textContent).not.toContain("SystemConfigurationDB.xml");
      const buttons = screen.getAllByRole("button");
      const rebootBtn = buttons.find((b) =>
        (b.textContent || "").toLowerCase().includes("restart")
      );
      expect(rebootBtn).toBeTruthy();
    });
  });

  it("names a created Sources.xml, the only case worth a line", async () => {
    mockSuccessFlow();
    mockFinalizeDevice.mockResolvedValue({
      success: true,
      uuid: "5522049",
      had_uuid: false,
      sources_written: true,
      sources_created: true,
      sources_backup_path: "",
      system_config_written: false,
      message: "",
    });
    render(<Step8Verification {...defaultProps} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /finalize/i }));
    });
    expect(
      screen.getByText("Sources file created (the speaker had none)").closest(".passed")
    ).not.toBeNull();
  });

  it("says when Sources.xml could not be checked (plan W9)", async () => {
    mockSuccessFlow();
    mockFinalizeDevice.mockResolvedValue({
      success: true,
      uuid: "5522049",
      had_uuid: false,
      sources_written: false,
      sources_backup_path: "",
      system_config_written: false,
      message: "",
    });
    render(<Step8Verification {...defaultProps} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /finalize/i }));
    });
    expect(screen.getByText("Sources.xml could not be checked").closest(".failed")).not.toBeNull();
  });

  it("displays verify check results after full verification", async () => {
    vi.useFakeTimers();
    mockSuccessFlow();
    mockRebootDevice.mockResolvedValue({});

    render(<Step8Verification {...defaultProps} />);

    // 1. Finalize
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /finalize/i }));
    });

    // 2. Reboot
    const buttons = screen.getAllByRole("button");
    const rebootBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("restart"));
    await act(async () => {
      fireEvent.click(rebootBtn!);
    });

    // 3. Fast-forward countdown
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RESTART_MS);
    });

    vi.useRealTimers();

    // 4. Click full verification
    await waitFor(() => {
      const btns = screen.getAllByRole("button");
      const verifyBtn = btns.find((b) =>
        (b.textContent || "").toLowerCase().includes("start check")
      );
      expect(verifyBtn).toBeTruthy();
    });

    const btns2 = screen.getAllByRole("button");
    const verifyBtn = btns2.find((b) =>
      (b.textContent || "").toLowerCase().includes("start check")
    );
    await act(async () => {
      fireEvent.click(verifyBtn!);
    });

    await waitFor(() => {
      // uuid_present is hidden (duplicate of finalizeUuid), only sources_complete shown
      expect(document.body.textContent).toContain("All required sources present");
    });
  });

  // ===================================================================
  // Finalize — error path
  // ===================================================================

  it("shows error when finalize returns success=false", async () => {
    mockFinalizeDevice.mockResolvedValue({
      success: false,
      error: "SSH connection refused",
    });

    render(<Step8Verification {...defaultProps} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /finalize/i }));
    });

    await waitFor(() => {
      // the sentence of the step; the raw text goes to the console only (UA-026)
      expect(document.body.textContent).toContain("The speaker could not be set up");
      expectNoRawText(document, "SSH connection refused");
    });
  });

  it("shows error when finalizeDevice throws", async () => {
    mockFinalizeDevice.mockRejectedValue(new Error("Network error"));

    render(<Step8Verification {...defaultProps} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /finalize/i }));
    });

    await waitFor(() => {
      expectNoRawText(document, "Network error");
    });
  });

  it("does not call verifySetup when finalize fails", async () => {
    mockFinalizeDevice.mockResolvedValue({
      success: false,
      error: "Device unreachable",
    });

    render(<Step8Verification {...defaultProps} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /finalize/i }));
    });

    expect(mockVerifySetup).not.toHaveBeenCalled();
  });

  it("shows retry button after finalize error", async () => {
    mockFinalizeDevice.mockRejectedValue(new Error("Timeout"));

    render(<Step8Verification {...defaultProps} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /finalize/i }));
    });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
    });
  });

  // ===================================================================
  // Reboot (after finalize)
  // ===================================================================

  it("calls rebootDevice with device IP after finalize", async () => {
    mockSuccessFlow();
    mockRebootDevice.mockResolvedValue({});

    render(<Step8Verification {...defaultProps} />);

    // Finalize first
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /finalize/i }));
    });

    // Find reboot/restart button
    const buttons = screen.getAllByRole("button");
    const rebootBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("restart"));
    expect(rebootBtn).toBeTruthy();

    await act(async () => {
      fireEvent.click(rebootBtn!);
    });

    expect(mockRebootDevice).toHaveBeenCalledWith({ ip: "192.168.1.100" });
  });

  it("shows error message when reboot fails", async () => {
    mockSuccessFlow();
    mockRebootDevice.mockRejectedValue(new Error("Connection lost"));

    render(<Step8Verification {...defaultProps} />);

    // Finalize first
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /finalize/i }));
    });

    const buttons = screen.getAllByRole("button");
    const rebootBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("restart"));

    expect(rebootBtn).toBeTruthy();
    await act(async () => {
      fireEvent.click(rebootBtn!);
    });

    await waitFor(() => {
      expectNoRawText(document, "Connection lost");
    });
  });

  // ===================================================================
  // Full verification (after reboot)
  // ===================================================================

  /** Helper: finalize + reboot + countdown to reach verification phase */
  async function reachVerificationPhase(
    memory?: Map<string, unknown>,
    props: { hostsExpected?: boolean } = {}
  ) {
    vi.useFakeTimers();
    mockSuccessFlow();
    mockRebootDevice.mockResolvedValue({});

    const view = render(
      <WizardMemoryContext value={memory ?? null}>
        <Step8Verification {...defaultProps} {...props} />
      </WizardMemoryContext>
    );

    // Finalize
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /finalize/i }));
    });

    // Reboot
    const buttons = screen.getAllByRole("button");
    const rebootBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("restart"));
    await act(async () => {
      fireEvent.click(rebootBtn!);
    });

    // Fast-forward countdown
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RESTART_MS);
    });

    // Switch back to real timers so waitFor works
    vi.useRealTimers();
    return view;
  }

  // ===================================================================
  // Words and focus of the phases (UI audit)
  // ===================================================================

  it("a failed summary check says so in words and in its icon (UA-027)", async () => {
    await reachVerificationPhase(undefined, { hostsExpected: true });
    mockVerifySetup.mockResolvedValue({
      success: false,
      checks: [
        { name: "config_files_present", passed: false, message: "", details: {} },
        { name: "sources_complete", passed: true, message: "", details: {} },
      ],
      passed_count: 1,
      failed_count: 1,
      message: "",
    });
    mockVerifyRedirect.mockResolvedValue({ success: false, matches_expected: false });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /start check/i }));
    });
    const failed = await screen.findByText("Configurations missing or wrong");
    const row = failed.closest("li")!;
    expect(row.querySelector("[role=img]")).toHaveAccessibleName("Failed");
    expect(screen.getByText("At least one redirect does not lead to OCT")).toBeInTheDocument();
    expect(screen.queryByText("Configurations present and correct")).toBeNull();
    expect(document.querySelector(".passed [role=img]")).toHaveAccessibleName("Passed");
  });

  it("the focus goes on to the next action, never to the page (UA-019)", async () => {
    mockSuccessFlow();
    mockRebootDevice.mockResolvedValue({});
    render(<Step8Verification {...defaultProps} />);
    const finalize = screen.getByRole("button", { name: /finalize/i });
    finalize.focus();
    await act(async () => {
      fireEvent.click(finalize);
    });
    const restart = screen.getByRole("button", { name: /restart speaker/i });
    expect(restart).toHaveFocus();
    await act(async () => {
      fireEvent.click(restart);
    });
    expect(document.querySelector(".reboot-status--waiting")).toHaveFocus();
    expectReadOnce();
  });

  it("Retry after a failed pairing repeats the pairing, not the whole setup", async () => {
    await reachVerificationPhase();
    mockPairAccount.mockResolvedValue({ success: false, uuid: "", error: "RAW" });
    screen.getByRole("button", { name: /start check/i }).focus();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /start check/i }));
    });
    expect(document.querySelectorAll(".btn-primary")).toHaveLength(1);
    // the alert reads the message, the focus waits on the next action
    expect(screen.getByRole("button", { name: "Retry" })).toHaveFocus();
    expectReadOnce();
    mockFinalizeDevice.mockClear();
    mockPairAccount.mockClear();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    });
    expect(mockPairAccount).toHaveBeenCalledTimes(1);
    expect(mockFinalizeDevice).not.toHaveBeenCalled();
  });

  // ===================================================================
  // Going back and forth (plan W8)
  // ===================================================================

  it("comes back with the restart done and the check passed, and can run the check again", async () => {
    mockVerifyRedirect.mockResolvedValue({
      success: true,
      resolved_ip: "192.168.1.50",
      expected_ip: "192.168.1.50",
      matches_expected: true,
      message: "OK",
    });
    const memory = new Map<string, unknown>();
    const first = await reachVerificationPhase(memory);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /start check/i }));
    });
    await screen.findByText(/All checks passed/i);
    first.unmount();

    render(
      <WizardMemoryContext value={memory}>
        <Step8Verification {...defaultProps} />
      </WizardMemoryContext>
    );
    expect(screen.getByText(/All checks passed/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /next/i })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /finalize/i })).not.toBeInTheDocument();

    mockPairAccount.mockClear();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /check again/i }));
    });
    await waitFor(() => expect(mockPairAccount).toHaveBeenCalledTimes(1));
    // The check is repeated, the restart is not
    expect(mockRebootDevice).toHaveBeenCalledTimes(1);
  });

  it("locks Back while the setup runs", async () => {
    mockFinalizeDevice.mockReturnValue(new Promise(() => {}));
    render(<Step8Verification {...defaultProps} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /finalize/i }));
    });
    expect(screen.getByRole("button", { name: /back/i })).toHaveAttribute("aria-disabled", "true");
  });

  it("locks Back during the restart wait", async () => {
    vi.useFakeTimers();
    mockSuccessFlow();
    mockRebootDevice.mockResolvedValue({});
    render(<Step8Verification {...defaultProps} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /finalize/i }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /restart speaker/i }));
    });
    expect(screen.getByRole("button", { name: /back/i })).toHaveAttribute("aria-disabled", "true");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RESTART_MS);
    });
    vi.useRealTimers();
    expect(screen.getByRole("button", { name: /back/i })).toBeEnabled();
  });

  // ===================================================================
  // Waiting for the speaker after the restart (plan W7)
  // ===================================================================

  async function startRestart() {
    vi.useFakeTimers();
    mockSuccessFlow();
    mockRebootDevice.mockResolvedValue({});
    render(<Step8Verification {...defaultProps} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /finalize/i }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /restart speaker/i }));
    });
  }

  async function advance(ms: number) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }

  const restartDone = () => screen.queryByText('Restart of "Küche" is complete.');

  it("asks the speaker every 3 seconds and continues once it was gone and came back", async () => {
    await startRestart();
    expect(screen.getByText(/about one to two minutes/)).toBeInTheDocument();
    // one word above the bar; gone and back stay internal
    expect(screen.getByText("Restarting")).toBeInTheDocument();
    expect(screen.queryByText(/no longer answers|was gone|answers again/)).toBeNull();
    await advance(3000);
    expect(screen.getByText("Restarting")).toBeInTheDocument();
    expect(mockGetDeviceDiagnosis).toHaveBeenCalledWith("AABBCCDDEEFF");
    expect(restartDone()).toBeNull();
    await advance(3000);
    expect(mockGetDeviceDiagnosis).toHaveBeenCalledTimes(2);
    expect(restartDone()).toBeInTheDocument();
    vi.useRealTimers();
  });

  it("does not trust the answers right after the command: without a seen outage it waits 100 seconds", async () => {
    mockGetDeviceDiagnosis.mockReset();
    mockGetDeviceDiagnosis.mockResolvedValue(BACK);
    await startRestart();
    await advance(99_000);
    expect(restartDone()).toBeNull();
    await advance(3000);
    expect(restartDone()).toBeInTheDocument();
    vi.useRealTimers();
  });

  it("does not count an error of OCT itself as the speaker being gone", async () => {
    mockGetDeviceDiagnosis.mockReset();
    mockGetDeviceDiagnosis.mockRejectedValueOnce(new Error("HTTP 500")).mockResolvedValue(BACK);
    await startRestart();
    await advance(6000);
    expect(restartDone()).toBeNull();
    vi.useRealTimers();
  });

  it("shows an indeterminate bar, no extra spinner and no remaining time", async () => {
    mockGetDeviceDiagnosis.mockReset();
    mockGetDeviceDiagnosis.mockResolvedValue(GONE);
    await startRestart();
    await advance(30_000);
    const bar = document.querySelector(".reboot-status--waiting .wz-progress--indeterminate");
    expect(bar).not.toBeNull();
    expect(bar!.querySelector(".wz-progress-bar")).not.toHaveAttribute("style");
    // the bar is the one indicator of this operation
    expect(document.querySelectorAll(".reboot-status--waiting .wz-spinner")).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/\d+\s?s\b/);
    // Back is locked and says why
    expect(screen.getByText("Not possible during the restart.")).toBeInTheDocument();
    vi.useRealTimers();
  });

  it("shows an error after 240 seconds without an answer and checks again on request", async () => {
    mockGetDeviceDiagnosis.mockReset();
    mockGetDeviceDiagnosis.mockResolvedValue(GONE);
    await startRestart();
    await advance(240_000);
    expect(screen.getByText(/has not answered/i).closest("[role=alert]")).not.toBeNull();
    expect(screen.getByText(/Nothing was reset/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /back/i })).toBeEnabled();
    // "Check again" is the one primary action
    expect(screen.getByRole("button", { name: /check again/i })).toHaveClass("btn-primary");

    mockGetDeviceDiagnosis.mockResolvedValue(BACK);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /check again/i }));
    });
    expect(restartDone()).toBeInTheDocument();
    vi.useRealTimers();
  });

  it("pairs in words: the pairing line runs, then the check, with Back locked and a result notice", async () => {
    await reachVerificationPhase();
    let finishPairing: (value: unknown) => void = () => {};
    mockPairAccount.mockReturnValue(
      new Promise((resolve) => {
        finishPairing = resolve;
      })
    );
    const start = screen.getByRole("button", { name: /start check/i });
    start.focus();
    await act(async () => {
      fireEvent.click(start);
    });

    // pairing: one spinner, nothing written by OCT, Back locked with its reason
    expect(screen.getByText("“Küche” is being paired with OCT")).toBeInTheDocument();
    expect(screen.getByText(/OCT writes no files to it/)).toBeInTheDocument();
    expect(screen.getByText("This can take a few minutes.")).toBeInTheDocument();
    // one indicator: the spinner in the button that started it (UA-092, UA-093)
    expect(screen.getByRole("button", { name: "Checking …" })).toHaveFocus();
    expect(document.querySelectorAll('[class*="spinner"], .wz-progress')).toHaveLength(1);
    expect(screen.getByRole("button", { name: /back/i })).toHaveAttribute("aria-disabled", "true");
    expect(
      screen.getByText("Back is possible as soon as pairing is finished.")
    ).toBeInTheDocument();

    await act(async () => {
      finishPairing({ success: true, uuid: "1", had_uuid: false, message: "", error: null });
    });
    // the check follows once the speaker is paired
    await screen.findByText(/All checks passed/i);
    expect(screen.getByText("“Küche” is paired with OCT")).toBeInTheDocument();
    expect(screen.getByText("The speaker has written its files.")).toBeInTheDocument();
  });

  it("shows full verification button after reboot completes", async () => {
    await reachVerificationPhase();

    await waitFor(() => {
      const buttons = screen.getAllByRole("button");
      const verifyBtn = buttons.find((b) =>
        (b.textContent || "").toLowerCase().includes("start check")
      );
      expect(verifyBtn).toBeTruthy();
    });
  });

  it("calls verifySetup and verifyRedirect during full verification", async () => {
    await reachVerificationPhase();

    mockVerifyRedirect.mockResolvedValue({
      success: true,
      resolved_ip: "192.168.1.50",
      expected_ip: "192.168.1.50",
      matches_expected: true,
      message: "OK",
    });

    // Click full verification button
    let verifyBtn: HTMLElement | undefined;
    await waitFor(() => {
      const buttons = screen.getAllByRole("button");
      verifyBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("start check"));
      expect(verifyBtn).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(verifyBtn!);
    });

    await waitFor(() => {
      expect(mockVerifySetup).toHaveBeenCalledWith({
        device_ip: "192.168.1.100",
        device_id: "AABBCCDDEEFF",
        expected_oct_ip: "192.168.1.50",
        hosts_expected: false,
      });
      expect(mockVerifySetup).toHaveBeenCalled();
    });
    // without the hosts step no Bose name is redirected, so no DNS redirect test runs
    expect(mockVerifyRedirect).not.toHaveBeenCalled();
  });

  it("tests the DNS redirects when the hosts step ran", async () => {
    await reachVerificationPhase(undefined, { hostsExpected: true });
    mockVerifyRedirect.mockResolvedValue({
      success: true,
      resolved_ip: "192.168.1.50",
      expected_ip: "192.168.1.50",
      matches_expected: true,
      message: "OK",
    });
    const verifyBtn = await screen.findByRole("button", { name: /start check/i });
    await act(async () => {
      fireEvent.click(verifyBtn);
    });
    await waitFor(() => {
      // one test per domain (bose.vtuner.com, streaming.bose.com)
      expect(mockVerifyRedirect).toHaveBeenCalledTimes(2);
    });
  });

  describe("hosts checks depend on the hosts step", () => {
    const runVerification = async (
      checks: { name: string; passed: boolean; message: string; details: object }[],
      hostsExpected: boolean
    ) => {
      await reachVerificationPhase(undefined, { hostsExpected });
      mockVerifySetup.mockResolvedValue({
        success: true,
        checks,
        passed_count: checks.length,
        failed_count: 0,
        message: "ok",
      });
      mockVerifyRedirect.mockResolvedValue({
        success: true,
        resolved_ip: "192.168.1.50",
        expected_ip: "192.168.1.50",
        matches_expected: true,
        message: "OK",
      });
      const verifyBtn = await screen.findByRole("button", { name: /start check/i });
      await act(async () => {
        fireEvent.click(verifyBtn);
      });
    };
    const sources = { name: "sources_complete", passed: true, message: "ok", details: {} };
    const hostsIp = { name: "hosts_ip_correct", passed: true, message: "ok", details: {} };

    it("sends hosts_expected true and shows the hosts group when the checks are present", async () => {
      await runVerification([sources, hostsIp], true);
      expect(await screen.findByText("/etc/hosts")).toBeInTheDocument();
      expect(mockVerifySetup).toHaveBeenCalledWith(
        expect.objectContaining({ hosts_expected: true })
      );
    });

    it("hides the hosts group when the backend leaves the hosts checks out", async () => {
      await runVerification([sources], false);
      await screen.findByText("Sources.xml");
      expect(screen.queryByText("/etc/hosts")).not.toBeInTheDocument();
    });
  });

  it("pairs the account after the reboot, before verifying", async () => {
    await reachVerificationPhase();
    mockVerifyRedirect.mockResolvedValue({
      success: true,
      resolved_ip: "192.168.1.50",
      expected_ip: "192.168.1.50",
      matches_expected: true,
      message: "OK",
    });

    const verifyBtn = await screen.findByRole("button", { name: /start check/i });
    await act(async () => {
      fireEvent.click(verifyBtn);
    });

    await waitFor(() => expect(mockVerifySetup).toHaveBeenCalled());
    expect(mockPairAccount).toHaveBeenCalledWith({
      device_ip: "192.168.1.100",
      device_id: "AABBCCDDEEFF",
    });
    expect(mockPairAccount.mock.invocationCallOrder[0]).toBeLessThan(
      mockVerifySetup.mock.invocationCallOrder[0]!
    );
  });

  it("stops with an error and skips verification when pairing fails", async () => {
    await reachVerificationPhase();
    mockPairAccount.mockResolvedValue({
      success: false,
      uuid: "",
      had_uuid: true,
      message: "",
      error: "setMargeAccount answered HTTP 500",
    });

    const verifyBtn = await screen.findByRole("button", { name: /start check/i });
    await act(async () => {
      fireEvent.click(verifyBtn);
    });

    await waitFor(() => expect(mockPairAccount).toHaveBeenCalled());
    await waitFor(() =>
      expect(document.body.textContent).toContain("could not be paired with OCT")
    );
    expectNoRawText(document, "setMargeAccount answered HTTP 500");
    expect(mockVerifySetup).not.toHaveBeenCalled();
  });

  it("displays DNS test error in results (not crash)", async () => {
    await reachVerificationPhase(undefined, { hostsExpected: true });

    mockVerifyRedirect.mockRejectedValue(new Error("DNS resolution failed"));

    let verifyBtn: HTMLElement | undefined;
    await waitFor(() => {
      const buttons = screen.getAllByRole("button");
      verifyBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("start check"));
      expect(verifyBtn).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(verifyBtn!);
    });

    await waitFor(() => {
      expect(document.body.textContent).toContain("Some checks failed");
    });
  });

  it("shows error when verifySetup itself throws", async () => {
    await reachVerificationPhase();

    mockVerifySetup.mockRejectedValue(new Error("Server unreachable"));

    let verifyBtn: HTMLElement | undefined;
    await waitFor(() => {
      const buttons = screen.getAllByRole("button");
      verifyBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("start check"));
      expect(verifyBtn).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(verifyBtn!);
    });

    await waitFor(() => {
      expectNoRawText(document, "Server unreachable");
    });
  });

  it("shows its own sentence, not the backend message, when config_bmx_url has no bmx_url detail", async () => {
    await reachVerificationPhase();

    mockVerifySetup.mockResolvedValue({
      success: true,
      checks: [{ name: "config_bmx_url", passed: true, message: "BMX URL correct", details: {} }],
      passed_count: 1,
      failed_count: 0,
      message: "1/1 checks passed",
    });
    mockVerifyRedirect.mockResolvedValue({
      success: true,
      resolved_ip: "192.168.1.50",
      expected_ip: "192.168.1.50",
      matches_expected: true,
      message: "OK",
    });

    let verifyBtn: HTMLElement | undefined;
    await waitFor(() => {
      const buttons = screen.getAllByRole("button");
      verifyBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("start check"));
      expect(verifyBtn).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(verifyBtn!);
    });

    await waitFor(() => {
      expect(document.body.textContent).toContain("This check passed");
    });
  });

  it("renders ungrouped checks that are not in any defined group", async () => {
    await reachVerificationPhase();

    mockVerifySetup.mockResolvedValue({
      success: true,
      checks: [
        { name: "some_unknown_check", passed: true, message: "Custom check OK", details: {} },
      ],
      passed_count: 1,
      failed_count: 0,
      message: "1/1 checks passed",
    });
    mockVerifyRedirect.mockResolvedValue({
      success: true,
      resolved_ip: "192.168.1.50",
      expected_ip: "192.168.1.50",
      matches_expected: true,
      message: "OK",
    });

    let verifyBtn: HTMLElement | undefined;
    await waitFor(() => {
      const buttons = screen.getAllByRole("button");
      verifyBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("start check"));
      expect(verifyBtn).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(verifyBtn!);
    });

    await waitFor(() => {
      expect(document.body.textContent).toContain("This check passed");
      expectNoRawText(document, "Custom check OK");
    });
  });

  it("renders skip button after verification and calls onSkip when clicked", async () => {
    vi.useFakeTimers();
    mockSuccessFlow();
    mockRebootDevice.mockResolvedValue({});
    mockVerifyRedirect.mockResolvedValue({
      success: false,
      resolved_ip: "1.2.3.4",
      expected_ip: "192.168.1.50",
      matches_expected: false,
      message: "Mismatch",
    });

    const onSkip = vi.fn();
    render(<Step8Verification {...defaultProps} hostsExpected onSkip={onSkip} />);

    // Finalize
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /finalize/i }));
    });

    // Reboot
    const rebootBtn = screen
      .getAllByRole("button")
      .find((b) => (b.textContent || "").toLowerCase().includes("restart"));
    await act(async () => {
      fireEvent.click(rebootBtn!);
    });

    // Countdown
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RESTART_MS);
    });
    vi.useRealTimers();

    // Full verification
    let verifyBtn: HTMLElement | undefined;
    await waitFor(() => {
      const buttons = screen.getAllByRole("button");
      verifyBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("start check"));
      expect(verifyBtn).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(verifyBtn!);
    });

    // Wait for skip button to appear
    await waitFor(() => {
      const skipBtn = screen
        .getAllByRole("button")
        .find((b) => (b.textContent || "").toLowerCase().includes("continue anyway"));
      expect(skipBtn).toBeTruthy();
    });

    const skipBtn = screen
      .getAllByRole("button")
      .find((b) => (b.textContent || "").toLowerCase().includes("continue anyway"));
    fireEvent.click(skipBtn!);
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  // ===================================================================
  // getCheckMessage / formatBmxHostPort branch coverage
  // ===================================================================

  it("formats BMX URL with port as HOST:PORT in check message", async () => {
    await reachVerificationPhase();

    mockVerifySetup.mockResolvedValue({
      success: true,
      checks: [
        {
          name: "config_bmx_url",
          passed: true,
          message: "BMX URL correct",
          details: { bmx_url: "https://example.com:8443/api" },
        },
      ],
      passed_count: 1,
      failed_count: 0,
      message: "1/1 checks passed",
    });
    mockVerifyRedirect.mockResolvedValue({
      success: true,
      resolved_ip: "192.168.1.50",
      expected_ip: "192.168.1.50",
      matches_expected: true,
      message: "OK",
    });

    let verifyBtn: HTMLElement | undefined;
    await waitFor(() => {
      const buttons = screen.getAllByRole("button");
      verifyBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("start check"));
      expect(verifyBtn).toBeTruthy();
    });
    await act(async () => {
      fireEvent.click(verifyBtn!);
    });

    await waitFor(() => {
      expect(screen.getByText(/example\.com:8443/)).toBeInTheDocument();
    });
  });

  it("formats BMX URL without port as HOST only", async () => {
    await reachVerificationPhase();

    mockVerifySetup.mockResolvedValue({
      success: true,
      checks: [
        {
          name: "config_bmx_url",
          passed: true,
          message: "BMX URL correct",
          details: { bmx_url: "https://myserver.local/path" },
        },
      ],
      passed_count: 1,
      failed_count: 0,
      message: "1/1 checks passed",
    });
    mockVerifyRedirect.mockResolvedValue({
      success: true,
      resolved_ip: "192.168.1.50",
      expected_ip: "192.168.1.50",
      matches_expected: true,
      message: "OK",
    });

    let verifyBtn: HTMLElement | undefined;
    await waitFor(() => {
      const buttons = screen.getAllByRole("button");
      verifyBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("start check"));
      expect(verifyBtn).toBeTruthy();
    });
    await act(async () => {
      fireEvent.click(verifyBtn!);
    });

    await waitFor(() => {
      expect(screen.getByText(/myserver\.local/)).toBeInTheDocument();
    });
  });

  it("shows its own sentence for an invalid BMX URL", async () => {
    await reachVerificationPhase();

    mockVerifySetup.mockResolvedValue({
      success: true,
      checks: [
        {
          name: "config_bmx_url",
          passed: true,
          message: "BMX URL: not-a-url",
          details: { bmx_url: "not-a-valid-url" },
        },
      ],
      passed_count: 1,
      failed_count: 0,
      message: "1/1 checks passed",
    });
    mockVerifyRedirect.mockResolvedValue({
      success: true,
      resolved_ip: "192.168.1.50",
      expected_ip: "192.168.1.50",
      matches_expected: true,
      message: "OK",
    });

    let verifyBtn: HTMLElement | undefined;
    await waitFor(() => {
      const buttons = screen.getAllByRole("button");
      verifyBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("start check"));
      expect(verifyBtn).toBeTruthy();
    });
    await act(async () => {
      fireEvent.click(verifyBtn!);
    });

    await waitFor(() => {
      expect(screen.getByText("This check passed")).toBeInTheDocument();
    });
  });

  it("shows translated hosts_ip_correct check with octIp", async () => {
    await reachVerificationPhase();

    mockVerifySetup.mockResolvedValue({
      success: true,
      checks: [
        { name: "hosts_ip_correct", passed: true, message: "Hosts IP correct", details: {} },
      ],
      passed_count: 1,
      failed_count: 0,
      message: "1/1 checks passed",
    });
    mockVerifyRedirect.mockResolvedValue({
      success: true,
      resolved_ip: "192.168.1.50",
      expected_ip: "192.168.1.50",
      matches_expected: true,
      message: "OK",
    });

    let verifyBtn: HTMLElement | undefined;
    await waitFor(() => {
      const buttons = screen.getAllByRole("button");
      verifyBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("start check"));
      expect(verifyBtn).toBeTruthy();
    });
    await act(async () => {
      fireEvent.click(verifyBtn!);
    });

    await waitFor(() => {
      expect(screen.getByText(/192\.168\.1\.50/)).toBeInTheDocument();
    });
  });

  it("shows translated ntp_server_correct passed check with the applied server", async () => {
    await reachVerificationPhase();

    mockVerifySetup.mockResolvedValue({
      success: true,
      checks: [
        {
          name: "ntp_server_correct",
          passed: true,
          message: "NTP server set to: pool.ntp.org",
          details: { ntp_server: "pool.ntp.org" },
        },
      ],
      passed_count: 1,
      failed_count: 0,
      message: "1/1 checks passed",
    });
    mockVerifyRedirect.mockResolvedValue({
      success: true,
      resolved_ip: "192.168.1.50",
      expected_ip: "192.168.1.50",
      matches_expected: true,
      message: "OK",
    });

    let verifyBtn: HTMLElement | undefined;
    await waitFor(() => {
      const buttons = screen.getAllByRole("button");
      verifyBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("start check"));
      expect(verifyBtn).toBeTruthy();
    });
    await act(async () => {
      fireEvent.click(verifyBtn!);
    });

    await waitFor(() => {
      expect(screen.getByText(/pool\.ntp\.org/)).toBeInTheDocument();
    });
  });

  it("translates failed checks with missing details", async () => {
    await reachVerificationPhase();

    mockVerifySetup.mockResolvedValue({
      success: true,
      checks: [
        {
          name: "sources_complete",
          passed: false,
          message: "Missing sources",
          details: { missing: ["BLUETOOTH", "TUNEIN"] },
        },
        { name: "hosts_ip_correct", passed: false, message: "IP mismatch", details: {} },
      ],
      passed_count: 0,
      failed_count: 2,
      message: "0/2 checks passed",
    });
    mockVerifyRedirect.mockResolvedValue({
      success: true,
      resolved_ip: "192.168.1.50",
      expected_ip: "192.168.1.50",
      matches_expected: true,
      message: "OK",
    });

    let verifyBtn: HTMLElement | undefined;
    await waitFor(() => {
      const buttons = screen.getAllByRole("button");
      verifyBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("start check"));
      expect(verifyBtn).toBeTruthy();
    });
    await act(async () => {
      fireEvent.click(verifyBtn!);
    });

    await waitFor(() => {
      // Failed sources check with missing details rendered
      expect(screen.getByText(/BLUETOOTH, TUNEIN/)).toBeInTheDocument();
    });
  });

  it("shows a translated message for a failed config_bmx_url, never the backend text", async () => {
    await reachVerificationPhase();

    mockVerifySetup.mockResolvedValue({
      success: true,
      checks: [
        {
          name: "config_bmx_url",
          passed: false,
          message: "BMX URL still points to Bose cloud (https://bmx.bose.com)",
          details: {},
        },
      ],
      passed_count: 0,
      failed_count: 1,
      message: "0/1 checks passed",
    });
    mockVerifyRedirect.mockResolvedValue({
      success: true,
      resolved_ip: "192.168.1.50",
      expected_ip: "192.168.1.50",
      matches_expected: true,
      message: "OK",
    });

    let verifyBtn: HTMLElement | undefined;
    await waitFor(() => {
      const buttons = screen.getAllByRole("button");
      verifyBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("start check"));
      expect(verifyBtn).toBeTruthy();
    });
    await act(async () => {
      fireEvent.click(verifyBtn!);
    });

    await waitFor(() => {
      expect(
        screen.getByText(i18next.t("setup.wizard.step8.checkBmxUrlWrong"))
      ).toBeInTheDocument();
    });
    expect(screen.queryByText(/bmx\.bose\.com/)).not.toBeInTheDocument();
    await waitFor(() => {
      expect(true).toBe(true);
    });
  });
});
