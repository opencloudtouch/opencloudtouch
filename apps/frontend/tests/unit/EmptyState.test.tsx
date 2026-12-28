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
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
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
  completed: false,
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
      completed: false,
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
    it("names a speaker the search could not read, after the search", () => {
      mockDiscoveryState = {
        ...mockDiscoveryState,
        completed: true,
        failedDevices: [{ ip: "192.168.1.57" }],
      } as typeof mockDiscoveryState;
      renderWithProviders(<EmptyState />);
      expect(screen.getByText("192.168.1.57")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Check again 192.168.1.57" })).toBeInTheDocument();
    });

    it("should display welcome message and setup instructions", () => {
      // Uses default createFetchMock from beforeEach
      renderWithProviders(<EmptyState />);

      expect(screen.getByText("Welcome to OpenCloudTouch")).toBeInTheDocument();
      expect(screen.getByText("No devices found yet.")).toBeInTheDocument();

      // Setup steps
      expect(screen.getByText("Turn on devices")).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Find speakers" })).toBeInTheDocument();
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

      const discoverButton = screen.getByRole("button", { name: "Search for speakers" });
      expect(discoverButton).toBeInTheDocument();
      expect(discoverButton).not.toBeDisabled();
    });
  });

  describe("Auto-Discovery Flow", () => {
    it("should call startDiscovery when clicking discover button", async () => {
      renderWithProviders(<EmptyState />);

      const discoverButton = screen.getByRole("button", { name: "Search for speakers" });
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

      // The button keeps the focus and ignores clicks while discovering
      const discoverButton = screen.getByRole("button", { name: /Searching.../i });
      expect(discoverButton).toHaveAttribute("aria-disabled", "true");
      fireEvent.click(discoverButton);
      expect(mockStartDiscovery).not.toHaveBeenCalled();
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
      await waitFor(() => expect(textarea).not.toHaveAttribute("readonly"));
      fireEvent.change(textarea, { target: { value: "invalid-ip\n999.999.999.999" } });

      // Save
      const saveButton = screen.getByRole("button", { name: /Save/i });
      fireEvent.click(saveButton);

      await waitFor(() => {
        expect(screen.getAllByText(/Invalid format:/).length).toBeGreaterThan(0);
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
      await waitFor(() => expect(textarea).not.toHaveAttribute("readonly"));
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

      // The dialog closes at once and the search starts (UA-121)
      await waitFor(() => expect(mockStartDiscovery).toHaveBeenCalledTimes(1));
      expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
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

  describe("Outcome of a search", () => {
    const outcome = () => document.querySelector('[data-test="discovery-outcome"]');
    const help = () => document.querySelector(".es-help details");

    it("BUG-16: a search that runs already is a hint, not an error", () => {
      mockDiscoveryState.error = "Discovery already in progress";
      mockDiscoveryState.errorKind = "alreadyRunning";
      renderWithProviders(<EmptyState />);
      expect(outcome()).toHaveTextContent("Device search already running. Please wait...");
      expect(outcome()).not.toHaveClass("wz-status--error");
      expect(help()).not.toHaveAttribute("open");
    });

    it.each([
      ["failed", { error: "crashed", errorKind: "failed" as const }, "Error during device search"],
      ["empty", { completed: true }, "No devices found. Check"],
    ])(
      "a search that %s stays under the button and opens the help (UA-125)",
      async (_n, state, text) => {
        Object.assign(mockDiscoveryState, state);
        renderWithProviders(<EmptyState />);
        expect(outcome()).toHaveTextContent(text);
        expect(outcome()?.previousElementSibling).toBe(
          screen.getByRole("button", { name: "Search for speakers" })
        );
        expect(document.querySelector(".toast")).toBeNull();
        await waitFor(() => expect(help()).toHaveAttribute("open"));
      }
    );
  });

  describe("Ways out (UA-003, UA-118, UA-127, UA-129)", () => {
    it("has one primary button and names it in the steps", async () => {
      vi.stubGlobal("fetch", createFetchMock({ manualIps: ["10.0.0.1"] }));
      renderWithProviders(<EmptyState />);
      await screen.findByText(/Manual IP addresses have been configured/);
      const primary = document.querySelectorAll(".btn-primary");
      expect(primary).toHaveLength(1);
      expect(primary[0]).toHaveTextContent("Search for speakers");
      expect(screen.getByText(/^Choose "Search for speakers"/)).toBeInTheDocument();
    });

    it("the second button opens the address dialog; nothing leads to the wizard", () => {
      renderWithProviders(<EmptyState />);
      expect(document.querySelector('[href*="setup-wizard"]')).toBeNull();
      expect(screen.queryByText(/wizard/i)).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Add IP address" }));
      expect(screen.getByRole("dialog")).toHaveTextContent("Manual IP configuration");
    });

    it("links to the emergency guide and to diagnostics", () => {
      renderWithProviders(<EmptyState />);
      fireEvent.click(screen.getByText("No devices found?"));
      expect(screen.getByRole("link", { name: /Emergency recovery/ })).toHaveAttribute(
        "href",
        "/recovery/emergency"
      );
      expect(screen.getByRole("link", { name: "Open diagnostics and logs" })).toHaveAttribute(
        "href",
        "/diagnostics"
      );
    });
  });
});
