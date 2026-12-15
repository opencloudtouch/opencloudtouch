/**
 * Tests for Step8Verification — finalize, reboot, full verification
 *
 * Tests the Issue #184 flow: finalize device (Sources.xml), mandatory reboot with
 * countdown, account pairing via setMargeAccount (GAP-03), then full verification.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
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

// Live device events: tests can emit connection states for the speaker (WIZ-03)
type ConnectionListener = (data: { connection_state: string }) => void;
const connectionListeners = new Set<ConnectionListener>();
const emitConnection = (state: string) => {
  for (const l of [...connectionListeners]) l({ connection_state: state });
};
vi.mock("../../src/contexts/DeviceEventContext", () => ({
  useDeviceEventContext: () => ({
    subscribe: (_type: string, _id: string, listener: ConnectionListener) => {
      connectionListeners.add(listener);
      return () => connectionListeners.delete(listener);
    },
  }),
}));

const mockDiagnose = vi.fn();
vi.mock("../../src/api/diagnostics", () => ({
  getDeviceDiagnosis: (...args: unknown[]) => mockDiagnose(...args),
}));
const HEALTHY_REPORT = { findings: [{ code: "reachable.ok" }, { code: "identity.ok" }] };
const UNREACHABLE_REPORT = { findings: [{ code: "reachable.no_answer" }] };

// Every test starts with a speaker that pairs successfully after the reboot and answers after it.
beforeEach(() => {
  connectionListeners.clear();
  mockDiagnose.mockResolvedValue(HEALTHY_REPORT);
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

const defaultProps = {
  deviceIp: "192.168.1.100",
  deviceId: "AABBCCDDEEFF",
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

  it("shows step 7, not a duplicate of the preceding NTP step's step 6", () => {
    render(<Step8Verification {...defaultProps} />);
    expect(screen.getByText("Step 7")).toBeInTheDocument();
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
    [{ language_changed: true }, /Speaker language set/],
    [{ language_error: "unreadable" }, /Speaker language could not be set/],
  ])("shows the language step's outcome (%o)", async (extra, expected) => {
    mockSuccessFlow();
    mockFinalizeDevice.mockResolvedValue({ ...(await mockFinalizeDevice()), ...extra });

    render(<Step8Verification {...defaultProps} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /finalize/i }));
    });

    expect(screen.getByText(expected)).toBeInTheDocument();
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
      expect(document.body.textContent).toContain("Sources.xml present");
      expect(document.body.textContent).toContain("SystemConfigurationDB.xml present");
      const buttons = screen.getAllByRole("button");
      const rebootBtn = buttons.find((b) =>
        (b.textContent || "").toLowerCase().includes("restart")
      );
      expect(rebootBtn).toBeTruthy();
    });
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
      vi.advanceTimersByTime(101000);
    });

    vi.useRealTimers();

    // 4. Click full verification
    await waitFor(() => {
      const btns = screen.getAllByRole("button");
      const verifyBtn = btns.find((b) =>
        (b.textContent || "").toLowerCase().includes("verification")
      );
      expect(verifyBtn).toBeTruthy();
    });

    const btns2 = screen.getAllByRole("button");
    const verifyBtn = btns2.find((b) =>
      (b.textContent || "").toLowerCase().includes("verification")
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
      expect(document.body.textContent).toContain("SSH connection refused");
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
  async function reachVerificationPhase() {
    vi.useFakeTimers();
    mockSuccessFlow();
    mockRebootDevice.mockResolvedValue({});

    render(<Step8Verification {...defaultProps} />);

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
      vi.advanceTimersByTime(101000);
    });

    // Switch back to real timers so waitFor works
    vi.useRealTimers();
  }

  it("shows full verification button after reboot completes", async () => {
    await reachVerificationPhase();

    await waitFor(() => {
      const buttons = screen.getAllByRole("button");
      const verifyBtn = buttons.find((b) =>
        (b.textContent || "").toLowerCase().includes("verification")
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
      verifyBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("verification"));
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
      });
      // verifyRedirect called for each test domain (bose.vtuner.com, streaming.bose.com)
      expect(mockVerifyRedirect).toHaveBeenCalledTimes(2);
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

    const verifyBtn = await screen.findByRole("button", { name: /verification/i });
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

    const verifyBtn = await screen.findByRole("button", { name: /verification/i });
    await act(async () => {
      fireEvent.click(verifyBtn);
    });

    await waitFor(() => expect(mockPairAccount).toHaveBeenCalled());
    await waitFor(() =>
      expect(document.body.textContent).toContain("setMargeAccount answered HTTP 500")
    );
    expect(mockVerifySetup).not.toHaveBeenCalled();
  });

  it("displays DNS test error in results (not crash)", async () => {
    await reachVerificationPhase();

    mockVerifyRedirect.mockRejectedValue(new Error("DNS resolution failed"));

    let verifyBtn: HTMLElement | undefined;
    await waitFor(() => {
      const buttons = screen.getAllByRole("button");
      verifyBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("verification"));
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
      verifyBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("verification"));
      expect(verifyBtn).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(verifyBtn!);
    });

    await waitFor(() => {
      expectNoRawText(document, "Server unreachable");
    });
  });

  it("falls back to backend message when config_bmx_url has no bmx_url detail", async () => {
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
      verifyBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("verification"));
      expect(verifyBtn).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(verifyBtn!);
    });

    await waitFor(() => {
      expect(document.body.textContent).toContain("BMX URL correct");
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
      verifyBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("verification"));
      expect(verifyBtn).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(verifyBtn!);
    });

    await waitFor(() => {
      expect(document.body.textContent).toContain("Custom check OK");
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
    render(<Step8Verification {...defaultProps} onSkip={onSkip} />);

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
      vi.advanceTimersByTime(101000);
    });
    vi.useRealTimers();

    // Full verification
    let verifyBtn: HTMLElement | undefined;
    await waitFor(() => {
      const buttons = screen.getAllByRole("button");
      verifyBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("verification"));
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
      verifyBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("verification"));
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
      verifyBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("verification"));
      expect(verifyBtn).toBeTruthy();
    });
    await act(async () => {
      fireEvent.click(verifyBtn!);
    });

    await waitFor(() => {
      expect(screen.getByText(/myserver\.local/)).toBeInTheDocument();
    });
  });

  it("falls back to message for invalid BMX URL", async () => {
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
      verifyBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("verification"));
      expect(verifyBtn).toBeTruthy();
    });
    await act(async () => {
      fireEvent.click(verifyBtn!);
    });

    await waitFor(() => {
      expect(screen.getByText(/BMX URL: not-a-url/)).toBeInTheDocument();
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
      verifyBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("verification"));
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
      verifyBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("verification"));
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
      verifyBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("verification"));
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
      verifyBtn = buttons.find((b) => (b.textContent || "").toLowerCase().includes("verification"));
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
  // ===================================================================
  // Focus, announcements and check-row semantics (WIZ-06, WIZ-09, WIZ-10)
  // ===================================================================

  describe("accessibility", () => {
    const passingRedirect = {
      success: true,
      resolved_ip: "192.168.1.50",
      expected_ip: "192.168.1.50",
      matches_expected: true,
      message: "OK",
    };

    /** Like reachVerificationPhase, but focuses each button before activating it, as a keyboard user does. */
    async function reachVerificationPhaseByKeyboard() {
      vi.useFakeTimers();
      mockSuccessFlow();
      mockRebootDevice.mockResolvedValue({});
      render(<Step8Verification {...defaultProps} />);

      const finalizeBtn = screen.getByRole("button", { name: /finalize/i });
      finalizeBtn.focus();
      await act(async () => {
        fireEvent.click(finalizeBtn);
      });
      const rebootBtn = screen.getByRole("button", { name: /restart/i });
      expect(document.activeElement).toBe(rebootBtn);
      await act(async () => {
        fireEvent.click(rebootBtn);
      });
      // The reboot button is gone while the speaker restarts: focus is on the status, not on <body>
      expect(document.activeElement).toHaveClass("reboot-status");
      expect(document.querySelector('.verification > [role="status"]')).toHaveTextContent(
        i18next.t("setup.wizard.step8.rebootWaiting")
      );
      await act(async () => {
        vi.advanceTimersByTime(101000);
      });
      vi.useRealTimers();
    }

    it("keeps focus on the finalize button while busy, then moves it to the reboot button (WIZ-06)", async () => {
      mockSuccessFlow();
      let resolveFinalize: (v: unknown) => void = () => {};
      mockFinalizeDevice.mockReturnValue(new Promise((r) => (resolveFinalize = r)));
      render(<Step8Verification {...defaultProps} />);

      const status = document.querySelector<HTMLElement>('.verification > [role="status"]')!;
      const finalizeBtn = screen.getByRole("button", { name: /finalize/i });
      finalizeBtn.focus();
      await act(async () => {
        fireEvent.click(finalizeBtn);
      });

      expect(document.activeElement).toBe(finalizeBtn);
      expect(finalizeBtn).toHaveAttribute("aria-disabled", "true");
      expect(finalizeBtn).not.toBeDisabled();
      expect(status).toHaveTextContent(i18next.t("setup.wizard.step8.finalizing"));

      // A second activation while busy sends nothing
      fireEvent.click(finalizeBtn);
      expect(mockFinalizeDevice).toHaveBeenCalledTimes(1);

      await act(async () => {
        resolveFinalize({
          success: true,
          uuid: "5522049",
          had_uuid: false,
          sources_written: true,
          system_config_written: true,
          message: "ok",
        });
      });

      expect(document.activeElement).toBe(screen.getByRole("button", { name: /restart/i }));
    });

    it("moves focus to the reboot status, then to the verification button (WIZ-06)", async () => {
      await reachVerificationPhaseByKeyboard();

      const verifyBtn = await screen.findByRole("button", { name: /verification/i });
      expect(document.activeElement).toBe(verifyBtn);
    });

    it("moves focus to the result heading and announces the result once, without an alert (WIZ-06, WIZ-09)", async () => {
      await reachVerificationPhaseByKeyboard();
      mockVerifyRedirect.mockRejectedValue(new Error("DNS resolution failed"));

      const verifyBtn = await screen.findByRole("button", { name: /verification/i });
      expect(document.activeElement).toBe(verifyBtn);
      await act(async () => {
        fireEvent.click(verifyBtn);
      });

      const failedTitle = i18next.t("setup.wizard.step8.someFailedTitle");
      const heading = await screen.findByRole("heading", { name: failedTitle });
      expect(document.activeElement).toBe(heading);
      expect(screen.queryByRole("alert")).toBeNull();
      const statuses = screen.getAllByRole("status").filter((el) => el.textContent === failedTitle);
      expect(statuses).toHaveLength(1);
    });

    it("renders check rows as list items with a pass/fail word (WIZ-10)", async () => {
      mockSuccessFlow();
      mockFinalizeDevice.mockResolvedValue({
        ...(await mockFinalizeDevice()),
        sources_written: false,
      });
      render(<Step8Verification {...defaultProps} />);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /finalize/i }));
      });

      const items = screen
        .getAllByRole("listitem")
        .filter((li) => li.classList.contains("verify-check-item"));
      expect(items.length).toBeGreaterThanOrEqual(3);
      const sourcesRow = items.find((li) =>
        li.textContent?.includes(i18next.t("setup.wizard.step8.finalizeSources"))
      );
      expect(sourcesRow).toHaveTextContent(i18next.t("setup.wizard.step8.checkStateFailed"));
      const passedRow = items.find((li) => li !== sourcesRow);
      expect(passedRow).toHaveTextContent(i18next.t("setup.wizard.step8.checkStatePassed"));
    });

    it("keeps the retry button outside the alert when finalize fails (WIZ-09)", async () => {
      mockFinalizeDevice.mockRejectedValue(new Error("boom"));
      render(<Step8Verification {...defaultProps} />);
      const finalizeBtn = screen.getByRole("button", { name: /finalize/i });
      finalizeBtn.focus();
      await act(async () => {
        fireEvent.click(finalizeBtn);
      });

      const alert = await screen.findByRole("alert");
      expect(alert.querySelector("button")).toBeNull();
      expect(screen.getAllByRole("alert")).toHaveLength(1);
      expect(document.activeElement).toBe(screen.getByRole("button", { name: /retry/i }));
    });

    it("moves focus to the result heading when all checks pass (WIZ-06)", async () => {
      await reachVerificationPhaseByKeyboard();
      mockVerifyRedirect.mockResolvedValue(passingRedirect);
      const verifyBtn = await screen.findByRole("button", { name: /verification/i });
      await act(async () => {
        fireEvent.click(verifyBtn);
      });
      const heading = await screen.findByRole("heading", {
        name: i18next.t("setup.wizard.step8.allPassedTitle"),
      });
      expect(document.activeElement).toBe(heading);
    });
  });
});

// ===================================================================
// WIZ-03: the reboot is done only when the speaker is observed back
// ===================================================================
describe("Step8Verification reboot outcome (WIZ-03)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  /** Finalize and send the reboot; fake timers stay on. */
  async function startReboot(props: Partial<React.ComponentProps<typeof Step8Verification>> = {}) {
    vi.useFakeTimers();
    mockSuccessFlow();
    mockRebootDevice.mockResolvedValue({});
    render(<Step8Verification {...defaultProps} {...props} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /finalize/i }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /restart device now/i }));
    });
  }

  const verifyButton = () => screen.queryByRole("button", { name: /run full verification/i });
  const liveRegion = () => document.querySelector<HTMLElement>('.verification > [role="status"]')!;

  it("does not report the reboot as done when the timer ends but the speaker does not answer", async () => {
    mockDiagnose.mockResolvedValue(UNREACHABLE_REPORT);
    await startReboot();

    await act(async () => {
      vi.advanceTimersByTime(101_000);
    });
    vi.useRealTimers();

    await waitFor(() =>
      expect(liveRegion()).toHaveTextContent(i18next.t("setup.wizard.step8.rebootLate"))
    );
    expect(verifyButton()).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain(i18next.t("setup.wizard.step8.rebootDone"));
    expect(mockDiagnose).toHaveBeenCalledWith(defaultProps.deviceId);

    // "Check again" confirms it once the speaker answers
    mockDiagnose.mockResolvedValue(HEALTHY_REPORT);
    const recheck = screen.getByRole("button", {
      name: i18next.t("setup.wizard.step8.btnRecheckReboot"),
    });
    recheck.focus();
    await act(async () => {
      fireEvent.click(recheck);
    });
    await waitFor(() => expect(verifyButton()).toBeInTheDocument());
    expect(liveRegion()).toHaveTextContent(i18next.t("setup.wizard.step8.rebootDone"));
    // The recheck button is gone: focus moved to the next action, not to <body>
    expect(document.activeElement).toBe(verifyButton());
  });

  it("reports the reboot as done as soon as the live stream sees the speaker go and come back", async () => {
    await startReboot();
    expect(verifyButton()).not.toBeInTheDocument();

    // Connected without having been offline is not a reboot yet
    act(() => emitConnection("connected"));
    expect(verifyButton()).not.toBeInTheDocument();

    act(() => emitConnection("disconnected"));
    act(() => emitConnection("connected"));
    vi.useRealTimers();

    expect(verifyButton()).toBeInTheDocument();
    expect(liveRegion()).toHaveTextContent(i18next.t("setup.wizard.step8.rebootDone"));
    expect(mockDiagnose).not.toHaveBeenCalled();
  });

  it("states the remaining waiting time as readable text", async () => {
    await startReboot();
    const status = document.querySelector<HTMLElement>(".reboot-status")!;
    expect(status).toHaveTextContent(
      i18next.t("setup.wizard.step8.rebootRemaining", { seconds: 100 })
    );
    await act(async () => {
      vi.advanceTimersByTime(10_000);
    });
    expect(status).toHaveTextContent(
      i18next.t("setup.wizard.step8.rebootRemaining", { seconds: 90 })
    );
    vi.useRealTimers();
  });

  it("reports its reboot as busy until the speaker is back (WIZ-16)", async () => {
    const onBusyChange = vi.fn();
    await startReboot({ onBusyChange });
    expect(onBusyChange).toHaveBeenLastCalledWith(true);

    act(() => emitConnection("failed"));
    act(() => emitConnection("connected"));
    vi.useRealTimers();
    expect(onBusyChange).toHaveBeenLastCalledWith(false);
  });
});
