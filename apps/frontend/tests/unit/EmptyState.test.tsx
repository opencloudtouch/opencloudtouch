/**
 * Tests for EmptyState.tsx
 *
 * User Story: "Als neuer User möchte ich durch das Setup geführt werden"
 *
 * Focus: Functional tests for initial device discovery
 * - Display welcome message and setup steps
 * - Auto-discovery flow (SSE via useDiscoveryStream)
 * - Manual IP configuration modal
 * - IP validation (format, invalid IPs)
 * - Navigation after successful discovery
 * - Error handling (no devices, API errors)
 */

import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from "vitest";
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { i18next } from "../../src/i18n";
import { BrowserRouter } from "react-router";
import React from "react";
import { ToastProvider } from "../../src/contexts/ToastContext";
import EmptyState from "../../src/components/EmptyState";
import { QueryWrapper } from "../utils/reactQueryTestUtils";

// Mock useNavigate
const mockNavigate = vi.fn();
vi.mock("react-router", async () => {
  const actual = await vi.importActual("react-router");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

// Mock useDiscoveryStream – control SSE state without real EventSource
const mockStartDiscovery = vi.fn();
const mockCancelDiscovery = vi.fn();
let mockDiscoveryState = {
  isDiscovering: false,
  devicesFound: [] as { device_id: string; name: string }[],
  failedIps: [] as string[],
  completed: false,
  cancelled: false,
  error: null as string | null,
  errorKind: null as "failed" | "alreadyRunning" | null,
  stats: { discovered: 0, synced: 0, failed: 0 },
  startDiscovery: mockStartDiscovery,
  cancelDiscovery: mockCancelDiscovery,
};

vi.mock("../../src/hooks/useDiscoveryStream", () => ({
  useDiscoveryStream: () => mockDiscoveryState,
}));

interface FetchMockOverrides {
  manualIps?: string[];
}

let mockFetch: Mock;

const renderWithProviders = (component: React.ReactElement) => {
  return render(
    <QueryWrapper>
      <BrowserRouter>
        <ToastProvider>{component}</ToastProvider>
      </BrowserRouter>
    </QueryWrapper>
  );
};

// Helper to create fetch mock that handles settings/devices endpoints
const createFetchMock = (overrides: FetchMockOverrides = {}) => {
  const manualIps = overrides.manualIps ?? [];

  return vi.fn((url: string) => {
    if (url.includes("/api/settings/manual-ips")) {
      return Promise.resolve({
        ok: true,
        json: async () => ({ ips: manualIps }),
      });
    }
    if (url.includes("/api/devices")) {
      return Promise.resolve({
        ok: true,
        json: async () => ({ devices: [] }),
      });
    }
    return Promise.resolve({
      ok: true,
      json: async () => ({}),
    });
  });
};

describe("EmptyState Component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Reset discovery mock state
    mockDiscoveryState = {
      isDiscovering: false,
      devicesFound: [],
      failedIps: [],
      completed: false,
      cancelled: false,
      error: null,
      errorKind: null,
      stats: { discovered: 0, synced: 0, failed: 0 },
      startDiscovery: mockStartDiscovery,
      cancelDiscovery: mockCancelDiscovery,
    };
    // Default fetch mock for settings/devices endpoints
    mockFetch = createFetchMock();
    vi.stubGlobal("fetch", mockFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe("Welcome & Setup Steps", () => {
    it("should display welcome message and setup instructions", () => {
      // Uses default createFetchMock from beforeEach
      renderWithProviders(<EmptyState />);

      expect(screen.getByText("Welcome to OpenCloudTouch")).toBeInTheDocument();
      expect(screen.getByText("No devices found yet.")).toBeInTheDocument();

      // Setup steps
      expect(screen.getByText("Turn on devices")).toBeInTheDocument();
      expect(screen.getByText("Search for devices")).toBeInTheDocument();
      expect(screen.getByText("Manage presets")).toBeInTheDocument();
    });

    it("offers the language selector before the content (no navigation on this page)", () => {
      renderWithProviders(<EmptyState />);

      const selector = screen.getByRole("button", { name: /language/i });
      const title = screen.getByText("Welcome to OpenCloudTouch");
      expect(selector.closest(".es-lang")).not.toBeNull();
      expect(
        selector.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    });

    it("should show discovery button", () => {
      // Uses default createFetchMock from beforeEach
      renderWithProviders(<EmptyState />);

      const discoverButton = screen.getByRole("button", { name: /Search for devices now/i });
      expect(discoverButton).toBeInTheDocument();
      expect(discoverButton).not.toBeDisabled();
    });
  });

  describe("Auto-Discovery Flow", () => {
    it("should call startDiscovery when clicking discover button", async () => {
      renderWithProviders(<EmptyState />);

      const discoverButton = screen.getByRole("button", { name: /Search for devices now/i });
      fireEvent.click(discoverButton);

      expect(mockStartDiscovery).toHaveBeenCalledTimes(1);
    });

    it("should navigate to dashboard after successful discovery", async () => {
      // Render with discovery already completed and devices found
      mockDiscoveryState = {
        ...mockDiscoveryState,
        completed: true,
        devicesFound: [{ device_id: "abc123", name: "Wohnzimmer" }],
      };

      renderWithProviders(<EmptyState />);

      await waitFor(() => {
        expect(mockNavigate).toHaveBeenCalledWith("/");
      });

      // BUG-15: navigate should only be called once, not in a loop
      const navigateCalls = (mockNavigate as Mock).mock.calls.length;
      expect(navigateCalls).toBe(1);
    });

    it("should show discovering state when isDiscovering is true", async () => {
      mockDiscoveryState = {
        ...mockDiscoveryState,
        isDiscovering: true,
      };

      renderWithProviders(<EmptyState />);

      // Busy pattern: aria-disabled keeps the focus on the button; a click does nothing
      const discoverButton = screen.getByRole("button", { name: /Searching.../i });
      expect(discoverButton).toHaveAttribute("aria-disabled", "true");
      expect(discoverButton).not.toBeDisabled();
      fireEvent.click(discoverButton);
      expect(mockStartDiscovery).not.toHaveBeenCalled();
    });
  });

  describe("DEV-09: the search result stays on the page", () => {
    const resultRegion = () =>
      document.querySelector<HTMLElement>('[data-test="discovery-result"]')!;

    it("mounts an empty status region before any search", () => {
      renderWithProviders(<EmptyState />);
      expect(resultRegion()).toHaveAttribute("role", "status");
      expect(resultRegion()).toBeEmptyDOMElement();
    });

    it("shows 'no devices found' with a manual IP action after an empty search", async () => {
      mockDiscoveryState = { ...mockDiscoveryState, completed: true };
      renderWithProviders(<EmptyState />);

      expect(resultRegion()).toHaveTextContent(
        "No devices found. Check if your devices are powered on and on the same network."
      );
      expect(
        screen.getByRole("button", { name: i18next.t("discovery.searchAgain") })
      ).toBeInTheDocument();
      fireEvent.click(
        within(resultRegion()).getByRole("button", { name: "Add device IPs manually" })
      );
      expect(await screen.findByText("Manual IP configuration")).toBeInTheDocument();
    });

    it("lists devices that were found but could not be saved", () => {
      mockDiscoveryState = {
        ...mockDiscoveryState,
        completed: true,
        failedIps: ["192.168.1.50"],
        stats: { discovered: 1, synced: 0, failed: 1 },
      };
      renderWithProviders(<EmptyState />);

      expect(resultRegion()).toHaveTextContent(i18next.t("discovery.saveFailedTitle", { n: 1 }));
      expect(resultRegion()).toHaveTextContent("192.168.1.50");
      expect(resultRegion()).toHaveTextContent(i18next.t("discovery.saveFailedHint"));
    });

    it("shows a failed search in the page and offers to search again", () => {
      mockDiscoveryState = { ...mockDiscoveryState, error: "Connection lost", errorKind: "failed" };
      renderWithProviders(<EmptyState />);

      expect(resultRegion()).toHaveTextContent("Error during device search. Please try again.");
      fireEvent.click(screen.getByRole("button", { name: i18next.t("discovery.searchAgain") }));
      expect(mockStartDiscovery).toHaveBeenCalledTimes(1);
    });
  });

  describe("DEV-11: expected duration and a way to stop the search", () => {
    const resultRegion = () =>
      document.querySelector<HTMLElement>('[data-test="discovery-result"]')!;
    const cancelButton = () =>
      document.querySelector<HTMLButtonElement>('[data-test="discovery-cancel"]');

    it("offers no stop button while no search runs", () => {
      renderWithProviders(<EmptyState />);
      expect(cancelButton()).toBeNull();
    });

    it("tells in the status region how long the search takes", () => {
      mockDiscoveryState = { ...mockDiscoveryState, isDiscovering: true };
      renderWithProviders(<EmptyState />);
      expect(within(resultRegion()).getByText(i18next.t("discovery.duration"))).toBeInTheDocument();
    });

    it("keeps the duration visible while found devices are listed", () => {
      mockDiscoveryState = {
        ...mockDiscoveryState,
        isDiscovering: true,
        devicesFound: [{ device_id: "a", name: "Küche" }],
        stats: { discovered: 1, synced: 1, failed: 0 },
      };
      renderWithProviders(<EmptyState />);
      expect(resultRegion()).toHaveTextContent(i18next.t("discovery.duration"));
      expect(resultRegion()).toHaveTextContent("Küche");
    });

    it("stops the search and moves the focus back to the search button", () => {
      mockDiscoveryState = { ...mockDiscoveryState, isDiscovering: true };
      renderWithProviders(<EmptyState />);

      const stop = cancelButton()!;
      expect(stop).toHaveAccessibleName(i18next.t("discovery.stopSearch"));
      stop.focus();
      fireEvent.click(stop);

      expect(mockCancelDiscovery).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toHaveAttribute("data-test", "discover-button");
    });

    it("says in the page that the search was stopped and offers to search again", () => {
      mockDiscoveryState = { ...mockDiscoveryState, cancelled: true };
      renderWithProviders(<EmptyState />);

      expect(resultRegion()).toHaveTextContent(i18next.t("discovery.cancelled"));
      expect(
        screen.getByRole("button", { name: i18next.t("discovery.searchAgain") })
      ).toBeInTheDocument();
      expect(cancelButton()).toBeNull();
    });
  });

  describe("DEV-10: one primary action", () => {
    it("the search is the only primary button, manual setup is secondary", () => {
      renderWithProviders(<EmptyState />);

      const search = screen.getByRole("button", { name: /Search for devices now/i });
      const setup = screen.getByRole("button", { name: "Set up device manually" });
      expect(search).toHaveClass("btn-primary");
      expect(setup).toHaveClass("btn-secondary");
      expect(setup).not.toHaveClass("btn-primary");
      expect(document.querySelectorAll(".es .btn-primary")).toHaveLength(1);
    });
  });

  describe("Manual IP Configuration", () => {
    it("should open modal when clicking manual add button", async () => {
      // Uses default createFetchMock from beforeEach
      renderWithProviders(<EmptyState />);

      // Expand help section
      const helpSummary = screen.getByText("No devices found?");
      fireEvent.click(helpSummary);

      // Click manual add button (using text since component uses data-test not data-testid)
      const manualAddButton = screen.getByRole("button", { name: /Add device IPs manually/i });
      fireEvent.click(manualAddButton);

      await waitFor(() => {
        expect(screen.getByText("Manual IP configuration")).toBeInTheDocument();
      });
    });

    it("should validate IP addresses and show error for invalid format", async () => {
      // Uses default createFetchMock from beforeEach
      renderWithProviders(<EmptyState />);

      // Open modal
      const helpSummary = screen.getByText("No devices found?");
      fireEvent.click(helpSummary);
      const manualAddButton = screen.getByRole("button", { name: /Add device IPs manually/i });
      fireEvent.click(manualAddButton);

      await waitFor(() => {
        expect(screen.getByRole("textbox")).toBeInTheDocument();
      });

      // Enter invalid IP
      const textarea = screen.getByRole("textbox");
      fireEvent.change(textarea, { target: { value: "invalid-ip\n999.999.999.999" } });

      // Save
      const saveButton = screen.getByRole("button", { name: /Save/i });
      fireEvent.click(saveButton);

      await waitFor(() => {
        expect(
          screen.getAllByText(/These entries are not valid IP addresses:/).length
        ).toBeGreaterThan(0);
      });
    });

    it("should save valid IP addresses successfully", async () => {
      // Uses default createFetchMock from beforeEach
      renderWithProviders(<EmptyState />);

      // Open modal
      const helpSummary = screen.getByText("No devices found?");
      fireEvent.click(helpSummary);
      const manualAddButton = screen.getByRole("button", { name: /Add device IPs manually/i });
      fireEvent.click(manualAddButton);

      await waitFor(() => {
        expect(screen.getByRole("textbox")).toBeInTheDocument();
      });

      // Enter valid IPs
      const textarea = screen.getByRole("textbox");
      fireEvent.change(textarea, {
        target: { value: "192.168.1.100\n192.168.1.101" },
      });

      // Save
      const saveButton = screen.getByRole("button", { name: /Save/i });
      fireEvent.click(saveButton);

      await waitFor(() => {
        expect(mockFetch).toHaveBeenCalledWith("/api/settings/manual-ips", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ips: ["192.168.1.100", "192.168.1.101"] }),
        });
      });

      // Success message
      await waitFor(() => {
        expect(screen.getByText("IP addresses saved.")).toBeInTheDocument();
      });
    });

    it("should close modal when clicking cancel button", async () => {
      // Uses default createFetchMock from beforeEach
      renderWithProviders(<EmptyState />);

      // Open modal
      const helpSummary = screen.getByText("No devices found?");
      fireEvent.click(helpSummary);
      const manualAddButton = screen.getByRole("button", { name: /Add device IPs manually/i });
      fireEvent.click(manualAddButton);

      await waitFor(() => {
        expect(screen.getByText("Manual IP configuration")).toBeInTheDocument();
      });

      // Click cancel
      const cancelButton = screen.getByRole("button", { name: /Cancel/i });
      fireEvent.click(cancelButton);

      await waitFor(() => {
        expect(screen.queryByText("Manual IP configuration")).not.toBeInTheDocument();
      });
    });
  });

  // ---------------------------------------------------------------------------
  // BUG-16: 409 Discovery Conflict should show INFO toast not ERROR toast
  // ---------------------------------------------------------------------------

  describe("BUG-16: 409 Conflict → info toast (not error)", () => {
    it("shows an info (not an error) when discovery is already in progress", () => {
      // Set error state to simulate 409 conflict response
      mockDiscoveryState.error = "Discovery already in progress";
      mockDiscoveryState.errorKind = "alreadyRunning";
      mockDiscoveryState.isDiscovering = false;

      renderWithProviders(<EmptyState />);

      // DEV-09: the outcome is shown in the page's status region instead of a toast
      const box = document.querySelector('[data-test="discovery-error"]')!;
      expect(box).toHaveTextContent("Device search already running. Please wait...");
      expect(box).not.toHaveClass("wz-status--error");
    });
  });

  // ---------------------------------------------------------------------------
  // BUG-31: showToast() must NOT be called synchronously during render
  // ---------------------------------------------------------------------------

  describe("BUG-31: showToast must be in useEffect, not render phase", () => {
    it("does not throw React warning from synchronous showToast in render", () => {
      // BUG-31: old code called showToast() synchronously in render:
      //   if (error?.statusCode === 409) { showToast("...", "info"); }
      // This caused: "Warning: Cannot update a component (ToastProvider) while
      // rendering a different component (EmptyState)"
      // Fix: moved to useEffect([error])

      mockDiscoveryState.error = "Discovery already in progress";
      mockDiscoveryState.errorKind = "alreadyRunning";

      // Capture console.error to detect React warnings
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      expect(() => {
        renderWithProviders(<EmptyState />);
      }).not.toThrow();

      // Verify no "Cannot update a component while rendering" React error
      const reactRenderWarnings = consoleSpy.mock.calls.filter(
        (args) =>
          typeof args[0] === "string" &&
          args[0].includes("Cannot update a component") &&
          args[0].includes("while rendering")
      );
      expect(reactRenderWarnings).toHaveLength(0);

      consoleSpy.mockRestore();
    });
  });
});
