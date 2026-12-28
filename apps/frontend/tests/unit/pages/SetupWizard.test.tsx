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
import * as wizardApi from "../../../src/api/wizard";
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
let mockSearchParams = new URLSearchParams();
vi.mock("react-router", async () => {
  const actual = await vi.importActual("react-router");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
    useSearchParams: () => [mockSearchParams, vi.fn()],
  };
});

// Mock framer-motion to avoid animation issues in jsdom
vi.mock("framer-motion", () => ({
  motion: {
    /* eslint-disable @typescript-eslint/no-unused-vars */
    div: ({
      children,
      initial,
      animate,
      transition,
      onAnimationComplete,
      ...props
    }: Record<string, unknown>) => <div {...props}>{children as React.ReactNode}</div>,
    /* eslint-enable @typescript-eslint/no-unused-vars */
  },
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

vi.mock("../../../src/components/wizard/Step3PowerCycle", async () => {
  const { useWizardState } = await import("../../../src/hooks/useWizardState");
  return {
    default: function Step3Mock({
      onSSHDecision,
      onContinueWithoutSsh,
    }: {
      onSSHDecision: (make: boolean) => Promise<void>;
      onContinueWithoutSsh: () => void;
    }) {
      const [, setLost] = useWizardState("power:sshLost", false);
      return (
        <div data-testid="step3-power-cycle">
          <button onClick={() => void onSSHDecision(false)}>Power weiter</button>
          <button onClick={() => void onSSHDecision(true)}>SSH dauerhaft</button>
          <button onClick={() => setLost(true)}>SSH ohne Antwort</button>
          <button onClick={onContinueWithoutSsh}>Ohne SSH weiter</button>
        </div>
      );
    },
  };
});

// The backup step keeps a counter in the wizard memory, so tests can see whether its state survives
vi.mock("../../../src/components/wizard/Step4Backup", async () => {
  const { useWizardState } = await import("../../../src/hooks/useWizardState");
  return {
    default: function Step4Mock({
      onNext,
      onPrevious,
      onBackupComplete,
    }: {
      onNext: () => void;
      onPrevious: () => void;
      onBackupComplete: (data: unknown) => void;
    }) {
      const [count, setCount] = useWizardState("backup:count", 0);
      const [ssh] = useWizardState<string | null>("power:sshResult", null);
      return (
        <div data-testid="step4-backup">
          <span data-testid="backup-count">{count}</span>
          <span data-testid="ssh-result">{ssh}</span>
          <button onClick={() => setCount(count + 1)}>Backup zählen</button>
          <button onClick={onPrevious}>Step4 zurück</button>
          <Step4Buttons onNext={onNext} onBackupComplete={onBackupComplete} />
        </div>
      );
    },
  };
});

function Step4Buttons({
  onNext,
  onBackupComplete,
}: {
  onNext: () => void;
  onBackupComplete: (data: unknown) => void;
}) {
  return (
    <div>
      <button onClick={onNext}>Step4 weiter</button>
      <button
        onClick={() =>
          // the shape the server sends (step4_backup.py): each volume carries "path"
          onBackupComplete({
            success: true,
            volumes: [
              {
                volume: "rootfs",
                path: "/media/usb1/oct-backup/soundtouch-ST30001-20261215-103000-rootfs.tar",
              },
            ],
          })
        }
      >
        Backup fertig
      </button>
    </div>
  );
}

/** The strategy the mocked config step reports on mount ("hosts_only" = HTTPS proxy detected). */
let mockStrategy = "hosts_only";
vi.mock("../../../src/components/wizard/Step5ConfigModification", async () => {
  const { useEffect } = await import("react");
  return {
    default: function Step5Mock({
      onNext,
      onPrevious,
      onConfigModified,
      onStrategyDetected,
    }: {
      onNext: () => void;
      onPrevious: () => void;
      onConfigModified: (data: unknown) => void;
      onStrategyDetected: (s: {
        proxy_available: boolean;
        strategy: string;
        message: string;
      }) => void;
    }) {
      useEffect(() => {
        onStrategyDetected({
          proxy_available: mockStrategy === "hosts_only",
          strategy: mockStrategy,
          message: "",
        });
      }, []); // eslint-disable-line @eslint-react/exhaustive-deps
      return (
        <div data-testid="step5-config">
          <button onClick={onNext}>Config weiter</button>
          <button onClick={onPrevious}>Config zurück</button>
          <button onClick={() => onConfigModified({ success: true })}>Config anwenden</button>
        </div>
      );
    },
  };
});

vi.mock("../../../src/components/wizard/Step6HostsModification", () => ({
  default: ({
    onNext,
    onPrevious,
    onHostsModified,
  }: {
    onNext: () => void;
    onPrevious: () => void;
    onHostsModified: (data: unknown, ip: string) => void;
  }) => (
    <div data-testid="step6-hosts">
      <button onClick={onNext}>Hosts weiter</button>
      <button onClick={onPrevious}>Hosts zurück</button>
      <button onClick={() => onHostsModified({ success: true }, "10.0.0.42")}>
        Hosts modify with IP
      </button>
      <button onClick={() => onHostsModified({ success: true }, "")}>Hosts modify empty IP</button>
    </div>
  ),
}));

/** Every speaker address the NTP step was rendered with. */
const ntpStepIps: string[] = [];
vi.mock("../../../src/components/wizard/Step7NtpPatch", () => ({
  default: ({
    deviceIp,
    onNext,
    onPrevious,
  }: {
    deviceIp: string;
    onNext: (server: string | null) => void;
    onPrevious: () => void;
  }) => {
    ntpStepIps.push(deviceIp);
    return (
      <div data-testid="step7-ntp">
        <button onClick={() => onNext(null)}>NTP weiter</button>
        <button onClick={onPrevious}>NTP zurück</button>
      </div>
    );
  },
}));

vi.mock("../../../src/components/wizard/Step8Verification", async () => {
  const { useWizardState } = await import("../../../src/hooks/useWizardState");
  return {
    default: function Step8Mock({
      onNext,
      onPrevious,
      onSkip,
      octIp,
      hostsExpected,
    }: {
      onNext: () => void;
      onPrevious: () => void;
      onSkip?: () => void;
      octIp?: string;
      hostsExpected?: boolean;
    }) {
      const [passed, setPassed] = useWizardState("verify:passed", false);
      const [phase, setPhase] = useWizardState("verify:phase", "idle");
      const [restarted] = useWizardState("verify:reset", false);
      return (
        <div data-testid="step8-verify">
          <span data-testid="verify-restarted">{restarted ? "restarted" : "first"}</span>
          <button onClick={() => setPhase("done")}>Verify starten ({phase})</button>
          <span data-testid="verify-passed">{passed ? "passed" : "open"}</span>
          <button onClick={() => setPassed(true)}>Verify bestehen</button>
          <button onClick={onPrevious}>Verify zurück</button>
          <button onClick={onNext}>Verify weiter</button>
          {onSkip && <button onClick={onSkip}>Verify überspringen</button>}
          {octIp && <span data-testid="step8-oct-ip">{octIp}</span>}
          <span data-testid="step8-hosts-expected">{String(hostsExpected)}</span>
        </div>
      );
    },
  };
});

vi.mock("../../../src/components/wizard/Step9Completion", () => ({
  default: ({ onFinish, backupPath }: { onFinish: () => void; backupPath: string | null }) => (
    <div data-testid="step9-completion">
      <span data-testid="step9-backup-path">{backupPath}</span>
      <button onClick={onFinish}>Fertig</button>
    </div>
  ),
}));

vi.mock("../../../src/components/wizard/RestoreChoice", () => ({
  default: ({ onPrevious }: { onPrevious: () => void }) => (
    <div data-testid="restore-choice">
      <button onClick={onPrevious}>Restore zurück</button>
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
    vi.clearAllMocks();
    mockStrategy = "hosts_only";
    mockSearchParams = new URLSearchParams();
  });

  // -- Empty State --

  describe("Empty State", () => {
    it("shows empty state message when no devices provided", () => {
      renderWizard(<SetupWizard devices={[]} />);
      expect(screen.getByText(/No devices found/)).toBeInTheDocument();
    });

    it("shows loading spinner when isLoading is true", () => {
      renderWizard(<SetupWizard devices={[]} isLoading={true} />);
      expect(screen.getByRole("status")).toBeInTheDocument();
      expect(screen.queryByText(/No devices found/)).not.toBeInTheDocument();
    });

    it("leads to the search for speakers in the empty state", () => {
      renderWizard(<SetupWizard devices={[]} />);
      expect(screen.getByRole("link", { name: "Search for speakers" })).toHaveAttribute(
        "href",
        "/welcome"
      );
    });
  });

  // -- Direct Wizard Start --

  describe("Direct Wizard Start", () => {
    it("starts the setup flow directly when no mode is given (no choice screen)", () => {
      renderWizard(<SetupWizard devices={mockDevices} />);
      expect(screen.getByTestId("step2-usb-preparation")).toBeInTheDocument();
      expect(screen.queryByTestId("restore-choice")).not.toBeInTheDocument();
    });

    it("starts the setup flow for mode=setup and the restore flow for mode=restore", () => {
      mockSearchParams = new URLSearchParams("deviceId=ST30-001&mode=setup");
      const { unmount } = renderWizard(<SetupWizard devices={mockDevices} />);
      expect(screen.getByTestId("step2-usb-preparation")).toBeInTheDocument();
      unmount();
      mockSearchParams = new URLSearchParams("deviceId=ST30-001&mode=restore");
      renderWizard(<SetupWizard devices={mockDevices} />);
      expect(screen.getByTestId("restore-choice")).toBeInTheDocument();
      expect(screen.queryByTestId("step2-usb-preparation")).not.toBeInTheDocument();
    });

    it("Back on the first restore step returns to the selected speaker", () => {
      mockSearchParams = new URLSearchParams("deviceId=ST30-001&mode=restore");
      renderWizard(<SetupWizard devices={mockDevices} />);
      fireEvent.click(screen.getByRole("button", { name: /restore zurück/i }));
      expect(mockNavigate).toHaveBeenCalledWith("/?device=ST30-001");
    });

    it("renders ProgressTracker and USB step in setup mode", async () => {
      renderWizard(<SetupWizard devices={mockDevices} />);
      await waitFor(() => {
        expect(screen.getByTestId("progress-tracker")).toBeInTheDocument();
        expect(screen.getByTestId("step2-usb-preparation")).toBeInTheDocument();
      });
    });

    it("translates the tracker labels when the language changes inside the wizard", async () => {
      const original = i18next.language;
      renderWizard(<SetupWizard devices={mockDevices} />);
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

    it("ProgressTracker starts at step 1 in setup mode", async () => {
      renderWizard(<SetupWizard devices={mockDevices} />);
      await waitFor(() => {
        expect(screen.getByText("Step 1")).toBeInTheDocument();
      });
    });
  });

  // -- Step Navigation --

  describe("Step Navigation", () => {
    it("advances from USB Preparation to Power Cycle step", async () => {
      renderWizard(<SetupWizard devices={mockDevices} />);
      await waitFor(() => expect(screen.getByTestId("step2-usb-preparation")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /usb prep weiter/i }));
      await waitFor(() => {
        expect(screen.getByTestId("step3-power-cycle")).toBeInTheDocument();
      });
    });

    it("advances from Power Cycle to Backup step", async () => {
      renderWizard(<SetupWizard devices={mockDevices} />);
      await waitFor(() => expect(screen.getByTestId("step2-usb-preparation")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /usb prep weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step3-power-cycle")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /power weiter/i }));
      await waitFor(() => {
        expect(screen.getByTestId("step4-backup")).toBeInTheDocument();
      });
    });

    it("offers the way back to the selected speaker in setup", async () => {
      renderWizard(<SetupWizard devices={mockDevices} />);
      const backLink = () =>
        document.querySelector<HTMLAnchorElement>('[data-test="back-to-device"]');
      expect(backLink()).toHaveAttribute("href", "/?device=ST30-001");
      expect(backLink()).toHaveTextContent("Living Room");
      await waitFor(() => expect(screen.getByTestId("step2-usb-preparation")).toBeInTheDocument());
      expect(backLink()).toHaveAttribute("href", "/?device=ST30-001");
    });

    it.each([
      [
        "permanent stays permanent: temporary undoes nothing",
        ["SSH dauerhaft", "Power weiter"],
        "permanent",
      ],
      ["temporary", ["Power weiter"], "temporary"],
      ["refused", ["Ohne SSH weiter"], "failed"],
      ["no answer", ["SSH ohne Antwort", "Ohne SSH weiter"], "unknown"],
      ["no answer, then temporary", ["SSH ohne Antwort", "Power weiter"], "unknown"],
      ["no answer, then permanent", ["SSH ohne Antwort", "SSH dauerhaft"], "permanent"],
    ])("keeps what is known about permanent SSH: %s (UA-022)", async (_name, clicks, result) => {
      mockSearchParams = new URLSearchParams("deviceId=ST30-001&step=3");
      renderWizard(<SetupWizard devices={mockDevices} />);
      for (const name of clicks) {
        const back = screen.queryByRole("button", { name: "Step4 zurück" });
        if (back) fireEvent.click(back);
        await act(async () => void fireEvent.click(screen.getByRole("button", { name })));
      }
      expect(screen.getByTestId("ssh-result")).toHaveTextContent(result);
    });

    it("offers the way back to the speaker in restore mode opened from the gear menu", () => {
      mockSearchParams = new URLSearchParams("deviceId=ST30-001&mode=restore");
      renderWizard(<SetupWizard devices={mockDevices} />);
      expect(screen.getByTestId("restore-choice")).toBeInTheDocument();
      expect(document.querySelector('[data-test="back-to-device"]')).toHaveAttribute(
        "href",
        "/?device=ST30-001"
      );
    });

    it("shows DeviceInfoHeader with device name", async () => {
      renderWizard(<SetupWizard devices={mockDevices} />);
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

  // -- Backup path in the summary --

  describe("backup path in the summary", () => {
    it("shows the folder of the backup the server reports, not a placeholder", async () => {
      renderWizard(<SetupWizard devices={mockDevices} />);
      await waitFor(() => expect(screen.getByTestId("step2-usb-preparation")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /usb prep weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step3-power-cycle")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /power weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step4-backup")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /backup fertig/i }));
      fireEvent.click(screen.getByRole("button", { name: /step4 weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step5-config")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /config weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step6-hosts")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /hosts weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step7-ntp")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /ntp weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step8-verify")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /verify weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step9-completion")).toBeInTheDocument());

      expect(screen.getByTestId("step9-backup-path")).toHaveTextContent("/media/usb1/oct-backup");
      expect(screen.getByTestId("step9-backup-path")).not.toHaveTextContent("USB:/oct-backup");
    });

    it("the final button reports the completion to the server and then goes to the speakers after 500 ms", async () => {
      renderWizard(<SetupWizard devices={mockDevices} />);
      await waitFor(() => expect(screen.getByTestId("step2-usb-preparation")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /usb prep weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step3-power-cycle")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /power weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step4-backup")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /backup fertig/i }));
      fireEvent.click(screen.getByRole("button", { name: /step4 weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step5-config")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /config weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step6-hosts")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /hosts weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step7-ntp")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /ntp weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step8-verify")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /verify weiter/i }));
      await waitFor(() => expect(screen.getByTestId("step9-completion")).toBeInTheDocument());

      mockNavigate.mockClear();
      vi.useFakeTimers({ toFake: ["setTimeout"] });
      try {
        fireEvent.click(screen.getByRole("button", { name: "Fertig" }));
        await vi.advanceTimersByTimeAsync(0);
        expect(wizardApi.completeWizard).toHaveBeenCalledWith({ device_id: "ST30-001" });
        expect(mockNavigate).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(500);
        expect(mockNavigate).toHaveBeenCalledWith("/");
      } finally {
        vi.useRealTimers();
      }
    });
  });

  // -- Hosts step only with an HTTPS proxy ("hosts_only") --

  describe("hosts step depends on the detected strategy", () => {
    const click = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));
    const reachConfigStep = async () => {
      renderWizard(<SetupWizard devices={mockDevices} />);
      await screen.findByTestId("step2-usb-preparation");
      click(/usb prep weiter/i);
      await screen.findByTestId("step3-power-cycle");
      click(/power weiter/i);
      await screen.findByTestId("step4-backup");
      click(/step4 weiter/i);
      await screen.findByTestId("step5-config");
    };

    it("shows the hosts step and expects hosts checks with an HTTPS proxy", async () => {
      await reachConfigStep();
      click(/config weiter/i);
      await screen.findByTestId("step6-hosts");
      click(/hosts weiter/i);
      click(/ntp weiter/i);
      expect(await screen.findByTestId("step8-hosts-expected")).toHaveTextContent("true");
    });

    it("skips the hosts step forward and back without a proxy", async () => {
      mockStrategy = "bmx_and_hosts";
      await reachConfigStep();
      click(/config weiter/i);
      await screen.findByTestId("step7-ntp");
      expect(screen.queryByTestId("step6-hosts")).not.toBeInTheDocument();
      click(/ntp zurück/i);
      expect(await screen.findByTestId("step5-config")).toBeInTheDocument();
      click(/config weiter/i);
      click(/ntp weiter/i);
      expect(await screen.findByTestId("step8-hosts-expected")).toHaveTextContent("false");
    });
  });

  // -- Skip Verification --

  describe("Skip Verification", () => {
    it("navigates home when skip button is clicked on verification step", async () => {
      renderWizard(<SetupWizard devices={mockDevices} />);
      // Navigate: Choice → USB → Power → Backup → Config → Hosts → Verify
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
  // -- Going back and forth (plan W8) --

  describe("going back shows each step as it was left", () => {
    const click = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));
    const reachBackupStep = async () => {
      await screen.findByTestId("step2-usb-preparation");
      click(/usb prep weiter/i);
      await screen.findByTestId("step3-power-cycle");
      click(/power weiter/i);
      await screen.findByTestId("step4-backup");
    };
    const reachVerifyStep = async () => {
      await reachBackupStep();
      click(/step4 weiter/i);
      click(/config weiter/i);
      click(/hosts weiter/i);
      click(/ntp weiter/i);
      await screen.findByTestId("step8-verify");
    };

    it("keeps the result of a step when the user goes forward and back", async () => {
      renderWizard(<SetupWizard devices={mockDevices} />);
      await reachBackupStep();
      click(/backup zählen/i);
      click(/step4 weiter/i);
      await screen.findByTestId("step5-config");
      click(/config zurück/i);
      expect(await screen.findByTestId("backup-count")).toHaveTextContent("1");
    });

    it("resets the check when the configuration is changed again", async () => {
      renderWizard(<SetupWizard devices={mockDevices} />);
      await reachVerifyStep();
      click(/verify bestehen/i);
      click(/verify zurück/i);
      click(/ntp zurück/i);
      click(/hosts zurück/i);
      click(/config anwenden/i);
      click(/config weiter/i);
      click(/hosts weiter/i);
      click(/ntp weiter/i);
      expect(await screen.findByTestId("verify-passed")).toHaveTextContent("open");
    });

    it("says that the check begins again only when it had started", async () => {
      renderWizard(<SetupWizard devices={mockDevices} />);
      await reachVerifyStep();
      click(/verify zurück/i);
      click(/ntp zurück/i);
      click(/hosts zurück/i);
      click(/config anwenden/i);
      click(/config weiter/i);
      click(/hosts weiter/i);
      click(/ntp weiter/i);
      // nothing had been checked yet: nothing to begin again
      expect(await screen.findByTestId("verify-restarted")).toHaveTextContent("first");

      click(/verify starten/i);
      click(/verify zurück/i);
      click(/ntp zurück/i);
      click(/hosts zurück/i);
      click(/config anwenden/i);
      click(/config weiter/i);
      click(/hosts weiter/i);
      click(/ntp weiter/i);
      expect(await screen.findByTestId("verify-restarted")).toHaveTextContent("restarted");
    });

    it("resets the check when the hosts file is changed again", async () => {
      renderWizard(<SetupWizard devices={mockDevices} />);
      await reachVerifyStep();
      click(/verify bestehen/i);
      click(/verify zurück/i);
      click(/ntp zurück/i);
      click(/hosts modify with ip/i);
      click(/hosts weiter/i);
      click(/ntp weiter/i);
      expect(await screen.findByTestId("verify-passed")).toHaveTextContent("open");
    });

    it("keeps the check when only another backup is made", async () => {
      renderWizard(<SetupWizard devices={mockDevices} />);
      await reachVerifyStep();
      click(/verify bestehen/i);
      click(/verify zurück/i);
      click(/ntp zurück/i);
      click(/hosts zurück/i);
      click(/config zurück/i);
      click(/backup fertig/i);
      click(/step4 weiter/i);
      click(/config weiter/i);
      click(/hosts weiter/i);
      click(/ntp weiter/i);
      expect(await screen.findByTestId("verify-passed")).toHaveTextContent("passed");
    });

    it("renders a step opened by link only once the speaker is known", async () => {
      // A step without the speaker was replaced a moment later; while it faded out it sent requests without an address
      ntpStepIps.length = 0;
      mockSearchParams = new URLSearchParams("deviceId=ST30-001&step=7");
      renderWizard(<SetupWizard devices={mockDevices} />);
      await screen.findByTestId("step7-ntp");
      expect(ntpStepIps.length).toBeGreaterThan(0);
      expect(ntpStepIps.every((ip) => ip === mockDevice.ip)).toBe(true);
    });

    it("forgets the results when another speaker is chosen", async () => {
      const other: Device = { ...mockDevice, device_id: "ST10-002", name: "Kitchen" };
      const { rerender } = renderWizard(<SetupWizard devices={[mockDevice, other]} />);
      await reachBackupStep();
      click(/backup zählen/i);
      expect(screen.getByTestId("backup-count")).toHaveTextContent("1");

      mockSearchParams = new URLSearchParams("deviceId=ST10-002");
      rerender(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <SetupWizard devices={[mockDevice, other]} />
          </MemoryRouter>
        </QueryClientProvider>
      );
      await waitFor(() =>
        expect(screen.getByTestId("device-info-header")).toHaveTextContent("Kitchen")
      );
      expect(screen.getByTestId("backup-count")).toHaveTextContent("0");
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
