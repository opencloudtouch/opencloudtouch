/**
 * Tests for App.jsx
 *
 * Combines: Basic functionality + Error handling
 */
import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import App from "../../src/App";
import { QueryWrapper } from "../utils/reactQueryTestUtils";

// tests/setup.ts stubs useLocation/useNavigate; routing, the route announcer and the route boundary
// need the real router
vi.mock("react-router", async () => await vi.importActual("react-router"));

// About is replaced by a page that can be told to crash (route-level error boundary tests)
const aboutControl = { crash: false };
vi.mock("../../src/pages/About", () => ({
  default: function AboutStub() {
    if (aboutControl.crash) throw new Error("About crashed");
    return <h1>About stub</h1>;
  },
}));

// Mock DeviceEventContext — hooks depend on it
vi.mock("../../src/contexts/DeviceEventContext", () => ({
  useDeviceEventContext: () => ({
    subscribe: vi.fn(() => vi.fn()),
    connected: true,
  }),
  DeviceEventProvider: ({ children }: { children: React.ReactNode }) => children,
}));

interface FetchMockOverrides {
  devices?: Array<{ id?: string; device_id?: string; name?: string; ip?: string }>;
  devicesError?: Error | null;
}

let mockFetch: Mock;

const renderWithProviders = (component: React.ReactElement) => {
  return render(<QueryWrapper>{component}</QueryWrapper>);
};

// Helper to create fetch mock that handles all endpoints
const createFetchMock = (overrides: FetchMockOverrides = {}) => {
  const devices = overrides.devices ?? [];
  const devicesError = overrides.devicesError ?? null;

  return (url: string) => {
    if (url.includes("/api/devices")) {
      if (devicesError) {
        return Promise.reject(devicesError);
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({ devices }),
      });
    }
    if (url.includes("/api/settings/manual-ips")) {
      return Promise.resolve({
        ok: true,
        json: async () => ({ ips: [] }),
      });
    }
    if (url.includes("/api/zones")) {
      return Promise.resolve({
        ok: true,
        json: async () => [],
      });
    }
    if (url.includes("/api/presets")) {
      return Promise.resolve({
        ok: true,
        json: async () => [],
      });
    }
    return Promise.resolve({
      ok: true,
      json: async () => ({}),
    });
  };
};

describe("App Component", () => {
  beforeEach(() => {
    window.history.pushState({}, "", "/");
    aboutControl.crash = false;
    // Default mock that returns empty devices
    mockFetch = vi.fn().mockImplementation(createFetchMock());
    vi.stubGlobal("fetch", mockFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe("Basic Functionality", () => {
    it("shows empty state when no devices found", async () => {
      renderWithProviders(<App />);

      await waitFor(() => {
        expect(screen.getByText(/Welcome to OpenCloudTouch/i)).toBeInTheDocument();
      });
    });

    it("renders navigation when devices exist", async () => {
      mockFetch = vi
        .fn()
        .mockImplementation(
          createFetchMock({ devices: [{ id: "1", device_id: "1", name: "Test Device" }] })
        );
      vi.stubGlobal("fetch", mockFetch);

      renderWithProviders(<App />);

      await waitFor(() => {
        expect(screen.getByRole("navigation")).toBeInTheDocument();
      });
    });
  });

  describe("Error Handling", () => {
    it("should display error state when API fetch fails", async () => {
      // Arrange: Mock fetch to fail for devices
      mockFetch = vi
        .fn()
        .mockImplementation(createFetchMock({ devicesError: new Error("Network error") }));
      vi.stubGlobal("fetch", mockFetch);

      // Act: Render app
      renderWithProviders(<App />);

      // Assert: Should show error message and a retry button
      await waitFor(() => {
        expect(screen.getByText(/Error loading devices/i)).toBeInTheDocument();
      });
      expect(screen.getByRole("button", { name: /Retry/i })).toBeInTheDocument();
    });

    it("should display error state when API returns non-OK status", async () => {
      // Arrange: Mock 500 error for devices endpoint
      mockFetch = vi.fn().mockImplementation((url: string) => {
        if (url.includes("/api/devices")) {
          return Promise.resolve({
            ok: false,
            status: 500,
            statusText: "Internal Server Error",
          });
        }
        return createFetchMock()(url);
      });
      vi.stubGlobal("fetch", mockFetch);

      // Act: Render app
      renderWithProviders(<App />);

      // Assert: Should show error message
      await waitFor(() => {
        expect(screen.getByText(/Error loading devices/i)).toBeInTheDocument();
      });
    });

    it("should retry fetching devices when retry button clicked", async () => {
      // Arrange: Mock fetch to fail once, then succeed
      let callCount = 0;
      mockFetch = vi.fn().mockImplementation((url: string) => {
        if (url.includes("/api/devices")) {
          callCount++;
          if (callCount === 1) {
            return Promise.reject(new Error("Network error"));
          }
          return Promise.resolve({
            ok: true,
            json: async () => ({
              devices: [{ device_id: "123", name: "Test Device", ip: "192.168.1.100" }],
            }),
          });
        }
        return createFetchMock()(url);
      });
      vi.stubGlobal("fetch", mockFetch);

      // Act: Render app and click retry
      renderWithProviders(<App />);
      await waitFor(() => {
        expect(screen.getByRole("button", { name: /Retry/i })).toBeInTheDocument();
      });

      const retryButton = screen.getByRole("button", { name: /Retry/i });
      await userEvent.click(retryButton);

      // Assert: Should load devices successfully
      await waitFor(() => {
        expect(screen.queryByText(/Error loading devices/i)).not.toBeInTheDocument();
      });

      // Check navigation is rendered (uses data-test, not data-testid)
      expect(screen.getByRole("navigation")).toBeInTheDocument();
    });

    it("should show loading state during retry", async () => {
      // Arrange: Mock fetch to fail once, then delay success
      let callCount = 0;
      mockFetch = vi.fn().mockImplementation((url: string) => {
        if (url.includes("/api/devices")) {
          callCount++;
          if (callCount === 1) {
            return Promise.reject(new Error("Network error"));
          }
          return new Promise((resolve) =>
            setTimeout(
              () =>
                resolve({
                  ok: true,
                  json: async () => ({ devices: [] }),
                }),
              100
            )
          );
        }
        return createFetchMock()(url);
      });
      vi.stubGlobal("fetch", mockFetch);

      // Act: Render app and click retry
      renderWithProviders(<App />);
      await waitFor(() => {
        expect(screen.getByRole("button", { name: /Retry/i })).toBeInTheDocument();
      });

      const retryButton = screen.getByRole("button", { name: /Retry/i });
      await userEvent.click(retryButton);

      // Assert: Should show loading state
      expect(screen.getByText(/OpenCloudTouch is loading/i)).toBeInTheDocument();

      // Wait for loading to finish
      await waitFor(() => {
        expect(screen.queryByText(/OpenCloudTouch is loading/i)).not.toBeInTheDocument();
      });
    });
  });

  describe("Navigation on Setup Wizard", () => {
    it("renders navigation bar on /setup-wizard route", async () => {
      // Set URL to setup-wizard before render
      window.history.pushState({}, "", "/setup-wizard?deviceId=AABB11223344");

      mockFetch = vi.fn().mockImplementation(
        createFetchMock({
          devices: [{ device_id: "AABB11223344", name: "Test Device", ip: "192.168.1.100" }],
        })
      );
      vi.stubGlobal("fetch", mockFetch);

      renderWithProviders(<App />);

      // Navigation must be present on wizard page — regression for App.tsx routing fix
      await waitFor(() => {
        expect(screen.getByRole("navigation")).toBeInTheDocument();
      });

      // Clean up URL
      window.history.pushState({}, "", "/");
    });
  });
  describe("Device-independent routes (SHELL-01)", () => {
    const oneDevice = [{ device_id: "1", name: "Test Device", ip: "192.168.1.10" }];

    it.each(["/settings", "/about", "/recovery/emergency"])(
      "renders %s with header and navigation when there are zero devices",
      async (path) => {
        window.history.pushState({}, "", path);
        renderWithProviders(<App />);

        await waitFor(() => expect(screen.getByRole("navigation")).toBeInTheDocument());
        expect(window.location.pathname).toBe(path);
        expect(screen.queryByText(/Welcome to OpenCloudTouch/i)).not.toBeInTheDocument();
      }
    );

    it("renders device-independent routes when the device load failed", async () => {
      window.history.pushState({}, "", "/about");
      mockFetch = vi
        .fn()
        .mockImplementation(createFetchMock({ devicesError: new Error("Network error") }));
      vi.stubGlobal("fetch", mockFetch);
      renderWithProviders(<App />);

      await waitFor(() =>
        expect(screen.getByRole("heading", { name: "About stub" })).toBeVisible()
      );
      expect(screen.getByRole("navigation")).toBeInTheDocument();
      expect(screen.queryByText(/Error loading devices/i)).not.toBeInTheDocument();
    });

    it("shows the device-load error inside the shell on device-bound routes", async () => {
      window.history.pushState({}, "", "/multiroom");
      mockFetch = vi
        .fn()
        .mockImplementation(createFetchMock({ devicesError: new Error("Network error") }));
      vi.stubGlobal("fetch", mockFetch);
      renderWithProviders(<App />);

      await waitFor(() => expect(screen.getByText(/Error loading devices/i)).toBeInTheDocument());
      expect(screen.getByRole("navigation")).toBeInTheDocument();
      expect(screen.getByRole("main")).toHaveTextContent(/Error loading devices/i);
    });

    it("redirects device-bound routes to the welcome screen when there are zero devices", async () => {
      window.history.pushState({}, "", "/alarms");
      renderWithProviders(<App />);

      expect(await screen.findByText(/Welcome to OpenCloudTouch/i)).toBeInTheDocument();
      expect(window.location.pathname).toBe("/welcome");
    });

    it("moves focus to the page heading and sets the title after a nav click", async () => {
      const user = userEvent.setup();
      window.history.pushState({}, "", "/recovery/emergency");
      mockFetch = vi.fn().mockImplementation(createFetchMock({ devices: oneDevice }));
      vi.stubGlobal("fetch", mockFetch);
      renderWithProviders(<App />);

      await waitFor(() => expect(screen.getByRole("navigation")).toBeInTheDocument());
      expect(document.title).toBe("Emergency recovery – OpenCloudTouch");
      expect(document.activeElement).toBe(document.body);

      await user.click(screen.getByRole("link", { name: /Info/i }));
      const heading = await screen.findByRole("heading", { level: 1, name: "About stub" });
      expect(document.title).toBe("About – OpenCloudTouch");
      expect(document.activeElement).toBe(heading);
    });
  });

  describe("Route-level error boundary (SHELL-05)", () => {
    it("keeps header and navigation when a page crashes, Retry remounts the page", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const user = userEvent.setup();
      aboutControl.crash = true;
      window.history.pushState({}, "", "/about");
      renderWithProviders(<App />);

      await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
      expect(screen.getByRole("navigation")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /skip to content/i })).toBeInTheDocument();
      expect(screen.getByRole("main")).toContainElement(screen.getByRole("alert"));

      aboutControl.crash = false;
      await act(async () => {
        await user.click(screen.getByRole("button", { name: "Retry" }));
      });
      expect(screen.getByRole("heading", { name: "About stub" })).toBeVisible();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  });
});
