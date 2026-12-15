/**
 * Tests for SetupWizard (pages/SetupWizard.tsx)
 *
 * Wizard starts directly at step 1 (no mode selection).
 * Sub-components are mocked to keep tests focused on wizard orchestration.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { i18next } from "../../../src/i18n";
import React from "react";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import SetupWizard from "../../../src/pages/SetupWizard";
import type { Device } from "../../../src/api/devices";

/** The wizard needs a QueryClient (it refreshes the device list when it is left) and a router (device icon link). */
const queryClient = new QueryClient();
const renderWizard = (ui: React.ReactElement) =>
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );

// tests/setup.ts mocks react-router's useNavigate with `() => vi.fn()`, which
// hands out a fresh, unassertable spy on every call. Override it locally with
// a stable mock so we can assert what it was called with (precedent:
// NotFound.test.tsx / EmptyState.test.tsx do the same per-file override).
const mockNavigate = vi.fn();
vi.mock("../../../src/contexts/DeviceEventContext", () => ({
  useDeviceEventContext: () => ({ subscribe: () => () => undefined }),
}));

vi.mock("react-router", async () => {
  const actual = await vi.importActual("react-router");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
    useSearchParams: () => [new URLSearchParams(), vi.fn()],
  };
});

// Mock framer-motion to avoid animation issues in jsdom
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

// Mock wizard sub-components
vi.mock("../../../src/components/wizard/DeviceInfoHeader", () => ({
  default: ({ device }: { device: { name: string } }) => (
    <div data-testid="device-info-header">{device.name}</div>
  ),
}));

vi.mock("../../../src/components/wizard/ProgressTracker", () => ({
  default: ({ currentStep, steps }: { currentStep: number; steps: { label: string }[] }) => (
    <div data-testid="progress-tracker">
      Step {currentStep}
      <span data-testid="tracker-labels">{steps.map((s) => s.label).join("|")}</span>
    </div>
  ),
}));

vi.mock("../../../src/components/wizard/Step2USBPreparation", () => ({
  default: ({ onNext }: { onNext: () => void }) => (
    <div data-testid="step2-usb-preparation">
      <button onClick={onNext}>USB Prep weiter</button>
    </div>
  ),
}));

vi.mock("../../../src/components/wizard/Step3PowerCycle", () => ({
  default: ({ onSSHDecision }: { onSSHDecision: (make: boolean) => void }) => (
    <div data-testid="step3-power-cycle">
      <button onClick={() => onSSHDecision(false)}>Power weiter</button>
    </div>
  ),
}));

vi.mock("../../../src/components/wizard/Step4Backup", () => ({
  default: ({ onNext }: { onNext: () => void }) => (
    <div data-testid="step4-backup">
      <button onClick={onNext}>Step4 weiter</button>
    </div>
  ),
}));

vi.mock("../../../src/components/wizard/Step5ConfigModification", () => ({
  default: ({ onNext }: { onNext: () => void }) => (
    <div data-testid="step5-config">
      <button onClick={onNext}>Config weiter</button>
    </div>
  ),
}));

vi.mock("../../../src/components/wizard/Step6HostsModification", () => ({
  default: ({
    onNext,
    onHostsModified,
  }: {
    onNext: () => void;
    onHostsModified: (data: unknown, ip: string) => void;
  }) => (
    <div data-testid="step6-hosts">
      <button onClick={onNext}>Hosts weiter</button>
      <button onClick={() => onHostsModified({ success: true }, "10.0.0.42")}>
        Hosts modify with IP
      </button>
      <button onClick={() => onHostsModified({ success: true }, "")}>Hosts modify empty IP</button>
    </div>
  ),
}));

vi.mock("../../../src/components/wizard/Step7NtpPatch", () => ({
  default: ({ onNext }: { onNext: (server: string | null) => void }) => (
    <div data-testid="step7-ntp">
      <button onClick={() => onNext(null)}>NTP weiter</button>
    </div>
  ),
}));

vi.mock("../../../src/components/wizard/Step8Verification", () => ({
  default: ({
    onNext,
    onSkip,
    octIp,
  }: {
    onNext: () => void;
    onSkip?: () => void;
    octIp?: string;
  }) => (
    <div data-testid="step8-verify">
      <button onClick={onNext}>Verify weiter</button>
      {onSkip && <button onClick={onSkip}>Verify überspringen</button>}
      {octIp && <span data-testid="step8-oct-ip">{octIp}</span>}
    </div>
  ),
}));

vi.mock("../../../src/components/wizard/Step9Completion", () => ({
  default: ({ onFinish }: { onFinish: () => void }) => (
    <div data-testid="step9-completion">
      <button onClick={onFinish}>Fertig</button>
    </div>
  ),
}));

vi.mock("../../../src/components/wizard/WizardChoice", () => ({
  default: ({ onSelectSetup }: { onSelectSetup: () => void; onSelectRestore: () => void }) => (
    <div data-testid="wizard-choice">
      <button onClick={onSelectSetup}>Setup wählen</button>
    </div>
  ),
}));

vi.mock("../../../src/api/wizard", () => ({
  enablePermanentSsh: vi.fn().mockResolvedValue({}),
  getServerInfo: vi.fn().mockResolvedValue({
    server_url: "http://192.168.1.50:7777",
    server_ip: "192.168.1.50",
    default_port: 7777,
    supported_protocols: ["http", "https"],
  }),
  detectStrategy: vi.fn().mockResolvedValue({
    proxy_available: false,
    strategy: "bmx_and_hosts",
    message: "No proxy detected",
  }),
  completeWizard: vi.fn().mockResolvedValue({
    success: true,
    device_id: "ST30-001",
    setup_status: "configured",
    message: "Setup abgeschlossen.",
  }),
}));

// --- Test fixtures ---

const mockDevice: Device = {
  device_id: "ST30-001",
  name: "Living Room",
  model: "SoundTouch 30",
  ip: "192.168.1.100",
  capabilities: { airplay: false },
};

const mockDevices: Device[] = [mockDevice];

// --- Tests ---

describe("SetupWizard (pages/SetupWizard)", () => {
  beforeEach(() => {
    sessionStorage.clear(); // the wizard store persists runs per device (WIZ-01)
    vi.clearAllMocks();
  });

  // -- Empty State --

  describe("Empty State", () => {
    it("shows empty state message when no devices provided", () => {
      renderWizard(<SetupWizard devices={[]} />);
      expect(screen.getByText("No devices found")).toBeInTheDocument();
    });

    it("shows loading spinner when isLoading is true", () => {
      renderWizard(<SetupWizard devices={[]} isLoading={true} />);
      expect(screen.getByRole("status")).toBeInTheDocument();
      expect(screen.queryByText("No devices found")).not.toBeInTheDocument();
    });

    it("shows back-to-home button in empty state", () => {
      renderWizard(<SetupWizard devices={[]} />);
      expect(screen.getByRole("button", { name: /back to home page/i })).toBeInTheDocument();
    });
  });

  // -- Direct Wizard Start --

  describe("Direct Wizard Start", () => {
    it("shows WizardChoice initially when devices are available", () => {
      renderWizard(<SetupWizard devices={mockDevices} />);
      expect(screen.getByTestId("wizard-choice")).toBeInTheDocument();
    });

    it("renders ProgressTracker and USB step after selecting setup", async () => {
      renderWizard(<SetupWizard devices={mockDevices} />);
      fireEvent.click(screen.getByRole("button", { name: /setup wählen/i }));
      await waitFor(() => {
        expect(screen.getByTestId("progress-tracker")).toBeInTheDocument();
        expect(screen.getByTestId("step2-usb-preparation")).toBeInTheDocument();
      });
    });

    it("translates the tracker labels when the language changes inside the wizard", async () => {
      const original = i18next.language;
      renderWizard(<SetupWizard devices={mockDevices} />);
      fireEvent.click(screen.getByRole("button", { name: /setup wählen/i }));
      const labelsBefore = await screen.findByTestId("tracker-labels");
      const before = labelsBefore.textContent;

      await act(async () => {
        await i18next.changeLanguage(original === "en" ? "de" : "en");
      });

      expect(screen.getByTestId("tracker-labels").textContent).not.toBe(before);
      await act(async () => {
        await i18next.changeLanguage(original);
      });
      expect(screen.getByTestId("tracker-labels").textContent).toBe(before);
    });

    it("ProgressTracker starts at step 1 after selecting setup", async () => {
      renderWizard(<SetupWizard devices={mockDevices} />);
      fireEvent.click(screen.getByRole("button", { name: /setup wählen/i }));
      await waitFor(() => {
        expect(screen.getByText("Step 1")).toBeInTheDocument();
      });
    });
  });

  // -- Step Navigation --

  describe("Step Navigation", () => {
    it("advances from USB Preparation to Power Cycle step", async () => {
      renderWizard(<SetupWizard devices={mockDevices} />);
      fireEvent.click(screen.getByRole("button", { name: /setup wählen/i }));
      await waitFor(() => expect(screen.getByTestId("step2-usb-preparation")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /usb prep weiter/i }));
      await waitFor(() => {
        expect(screen.getByTestId("step3-power-cycle")).toBeInTheDocument();
      });
    });

    it("advances from Power Cycle to Backup step", async () => {
      renderWizard(<SetupWizard devices={mockDevices} />);
      fireEvent.click(screen.getByRole("button", { name: /setup wählen/i }));
      await waitFor(() => expect(screen.getByTestId("step2-usb-preparation")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /usb prep weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step3-power-cycle")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /power weiter/i }));
      await waitFor(() => {
        expect(screen.getByTestId("step4-backup")).toBeInTheDocument();
      });
    });

    it("shows DeviceInfoHeader with device name", async () => {
      renderWizard(<SetupWizard devices={mockDevices} />);
      fireEvent.click(screen.getByRole("button", { name: /setup wählen/i }));
      await waitFor(() => {
        expect(screen.getByTestId("device-info-header")).toBeInTheDocument();
        expect(screen.getByText("Living Room")).toBeInTheDocument();
      });
    });
  });

  // -- handleHostsModified IP propagation --

  describe("handleHostsModified IP propagation", () => {
    const navigateToStep6 = async () => {
      renderWizard(<SetupWizard devices={mockDevices} />);
      fireEvent.click(screen.getByRole("button", { name: /setup wählen/i }));
      await waitFor(() => expect(screen.getByTestId("step2-usb-preparation")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /usb prep weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step3-power-cycle")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /power weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step4-backup")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /step4 weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step5-config")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /config weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step6-hosts")).toBeInTheDocument());
    };

    it("updates serverIp when handleHostsModified receives a non-empty IP", async () => {
      await navigateToStep6();
      // Trigger onHostsModified with a custom IP
      fireEvent.click(screen.getByRole("button", { name: /hosts modify with ip/i }));
      // Advance to the NTP step, then skip it to reach Verification
      fireEvent.click(screen.getByRole("button", { name: /hosts weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step7-ntp")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /ntp weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step8-verify")).toBeInTheDocument());
      // Verification should receive the updated octIp
      expect(screen.getByTestId("step8-oct-ip")).toHaveTextContent("10.0.0.42");
    });

    it("does not update serverIp when handleHostsModified receives empty IP", async () => {
      await navigateToStep6();
      // Trigger onHostsModified with empty IP
      fireEvent.click(screen.getByRole("button", { name: /hosts modify empty ip/i }));
      // Advance to the NTP step, then skip it to reach Verification
      fireEvent.click(screen.getByRole("button", { name: /hosts weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step7-ntp")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /ntp weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step8-verify")).toBeInTheDocument());
      // Verification octIp should still be the default (from getServerInfo mock: "192.168.1.50")
      expect(screen.getByTestId("step8-oct-ip")).toHaveTextContent("192.168.1.50");
    });
  });

  // -- Skip Verification --

  describe("Skip Verification", () => {
    it("navigates home when skip button is clicked on verification step", async () => {
      renderWizard(<SetupWizard devices={mockDevices} />);
      // Navigate: Choice → USB → Power → Backup → Config → Hosts → Verify
      fireEvent.click(screen.getByRole("button", { name: /setup wählen/i }));
      await waitFor(() => expect(screen.getByTestId("step2-usb-preparation")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /usb prep weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step3-power-cycle")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /power weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step4-backup")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /step4 weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step5-config")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /config weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step6-hosts")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /hosts weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step7-ntp")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /ntp weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step8-verify")).toBeInTheDocument());

      // Click skip
      fireEvent.click(screen.getByRole("button", { name: /verify überspringen/i }));

      // onSkip navigates home, carrying the auto-selected device's id as a
      // query param (mockDevices[0] is auto-selected since no deviceId is in the URL).
      expect(mockNavigate).toHaveBeenCalledWith("/?device=ST30-001");
    });
  });
  describe("persisted run (WIZ-01, WIZ-02)", () => {
    it("a reload lands on the stored step of this device, skipping the choice screen", async () => {
      sessionStorage.setItem(
        "oct.setupWizard.ST30-001",
        JSON.stringify({
          version: 1,
          step: 3,
          outcomes: { 1: "done", 2: "done" },
          results: { backup: { status: "running", startedAt: 1 } },
        })
      );
      renderWizard(<SetupWizard devices={mockDevices} />);
      expect(await screen.findByTestId("step4-backup")).toBeInTheDocument();
      expect(screen.queryByTestId("wizard-choice")).not.toBeInTheDocument();
      // The running backup cannot be observed any more: it is stored as interrupted
      await waitFor(() => {
        const stored = JSON.parse(sessionStorage.getItem("oct.setupWizard.ST30-001") ?? "{}");
        expect(stored.results.backup.status).toBe("interrupted");
      });
    });

    it("Back and Next keep the step order and store the current step", async () => {
      renderWizard(<SetupWizard devices={mockDevices} />);
      fireEvent.click(screen.getByRole("button", { name: /setup wählen/i }));
      fireEvent.click(await screen.findByRole("button", { name: /usb prep weiter/i }));
      await screen.findByTestId("step3-power-cycle");
      await waitFor(() => {
        const stored = JSON.parse(sessionStorage.getItem("oct.setupWizard.ST30-001") ?? "{}");
        expect(stored.step).toBe(2);
        expect(stored.outcomes).toEqual({ 1: "done" });
      });
    });
  });

  describe("device list refresh and back link", () => {
    it("refreshes the device list when the wizard is left", () => {
      const spy = vi.spyOn(queryClient, "invalidateQueries");
      const { unmount } = renderWizard(<SetupWizard devices={mockDevices} />);
      unmount();
      expect(spy).toHaveBeenCalledWith({ queryKey: ["devices"] });
      spy.mockRestore();
    });
  });
});
