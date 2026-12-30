import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom";
import { MemoryRouter } from "react-router";
import Diagnostics from "./Diagnostics";
import { _resetOfflineStore, markDeviceOffline } from "../api/offlineDeviceStore";
import type { DiagnosticsDevice, DiagnosticsResponse } from "../api/diagnostics";

// Mock getDiagnostics
vi.mock("../api/diagnostics", () => ({
  getDiagnostics: vi.fn(),
}));

// Mock downloadDiagnostics
vi.mock("../api/bugReport", () => ({
  downloadDiagnostics: vi.fn(),
}));

// Mock logBuffer
vi.mock("../utils/logBuffer", () => ({
  getLogEntries: vi.fn(() => []),
}));

// Mock ToastContext
const mockShowToast = vi.fn();
vi.mock("../contexts/ToastContext", () => ({
  useToast: () => ({ show: mockShowToast }),
}));

import { getDiagnostics } from "../api/diagnostics";
import { downloadDiagnostics } from "../api/bugReport";
import { expectNoRawText } from "../../tests/unit/helpers/translatedError";

const mockedGetDiagnostics = vi.mocked(getDiagnostics);
const mockedDownloadDiagnostics = vi.mocked(downloadDiagnostics);

const MOCK_DEVICE: DiagnosticsDevice = {
  device_id: "AABBCCDDEEFF",
  name: "Living Room",
  model: "SoundTouch 30",
  ip: "192.168.1.100",
  firmware_version: "24.0.5",
  setup_status: "complete",
  last_seen: new Date(Date.now() - 60_000).toISOString(), // 1 min ago → green
  setup_completed_at: "2026-01-01T00:00:00+00:00",
  ssh_permanent: true,
};

const MOCK_RESPONSE: DiagnosticsResponse = {
  server: {
    version: "1.2.3",
    python_version: "3.11.9",
    platform: "Linux-6.1.0",
    discovery_enabled: true,
    mock_mode: false,
    log_level: "INFO",
    manual_device_ips: 2,
    timestamp: "2026-06-01T12:00:00+00:00",
  },
  devices: [MOCK_DEVICE],
  db_stats: { devices: 1, presets: 6 },
};

describe("Diagnostics Page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders loading state", () => {
    mockedGetDiagnostics.mockReturnValue(new Promise(() => {})); // never resolves
    render(
      <MemoryRouter>
        <Diagnostics />
      </MemoryRouter>
    );
    expect(screen.getByText("Loading...")).toBeInTheDocument();
  });

  it("renders error state", async () => {
    mockedGetDiagnostics.mockRejectedValue(new Error("Network failure"));
    render(
      <MemoryRouter>
        <Diagnostics />
      </MemoryRouter>
    );
    await waitFor(() => {
      expectNoRawText(document, "Network failure");
      expect(screen.getByRole("alert")).toHaveTextContent(
        "The diagnostics could not be loaded. Nothing was changed."
      );
    });
  });

  it("offers Retry in the error state and reloads the data", async () => {
    mockedGetDiagnostics.mockRejectedValueOnce(new Error("Network failure"));
    mockedGetDiagnostics.mockResolvedValueOnce(MOCK_RESPONSE);
    render(
      <MemoryRouter>
        <Diagnostics />
      </MemoryRouter>
    );
    const retry = await screen.findByRole("button", { name: "Retry" });
    fireEvent.click(retry);
    await waitFor(() => {
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
    expect(mockedGetDiagnostics).toHaveBeenCalledTimes(2);
  });

  it("renders server info after loading", async () => {
    mockedGetDiagnostics.mockResolvedValue(MOCK_RESPONSE);
    render(
      <MemoryRouter>
        <Diagnostics />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByText("1.2.3")).toBeInTheDocument();
    });
    expect(screen.getByText("3.11.9")).toBeInTheDocument();
    expect(screen.getByText("Linux-6.1.0")).toBeInTheDocument();
    expect(screen.getByText("INFO")).toBeInTheDocument();
  });

  it("renders device cards", async () => {
    mockedGetDiagnostics.mockResolvedValue(MOCK_RESPONSE);
    render(
      <MemoryRouter>
        <Diagnostics />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByText("Living Room")).toBeInTheDocument();
    });
    expect(screen.getByText("SoundTouch 30")).toBeInTheDocument();
    expect(screen.getByText("192.168.1.100")).toBeInTheDocument();
    expect(screen.getByText("24.0.5")).toBeInTheDocument();
  });

  it("renders db stats", async () => {
    mockedGetDiagnostics.mockResolvedValue(MOCK_RESPONSE);
    render(
      <MemoryRouter>
        <Diagnostics />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByText("1")).toBeInTheDocument(); // devices count
    });
    expect(screen.getByText("6")).toBeInTheDocument(); // presets count
  });

  it("shows no-devices message when device list is empty", async () => {
    mockedGetDiagnostics.mockResolvedValue({
      ...MOCK_RESPONSE,
      devices: [],
      db_stats: { devices: 0, presets: 0 },
    });
    render(
      <MemoryRouter>
        <Diagnostics />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByText("No devices found")).toBeInTheDocument();
    });
    expect(screen.getByRole("link", { name: "Search for speakers" })).toHaveAttribute(
      "href",
      "/settings"
    );
  });

  it("shows the Seen recently badge (icon + text) for a recently seen device", async () => {
    mockedGetDiagnostics.mockResolvedValue(MOCK_RESPONSE);
    render(
      <MemoryRouter>
        <Diagnostics />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByText("Living Room")).toBeInTheDocument();
    });
    const badge = screen.getByText("Seen recently").closest(".ui-badge");
    expect(badge).toHaveClass("ui-badge--success");
  });

  it("does not call a speaker that was never seen offline (UA-131)", async () => {
    mockedGetDiagnostics.mockResolvedValue({
      ...MOCK_RESPONSE,
      devices: [{ ...MOCK_DEVICE, last_seen: null }],
    });
    render(
      <MemoryRouter>
        <Diagnostics />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByText("Living Room")).toBeInTheDocument();
    });
    expect(screen.getByText("Not seen recently")).toBeInTheDocument();
    expect(screen.queryByText("Offline")).toBeNull();
  });

  it("shows Offline only for a speaker with the live offline marker (UA-131)", async () => {
    markDeviceOffline(MOCK_DEVICE.device_id);
    mockedGetDiagnostics.mockResolvedValue(MOCK_RESPONSE);
    render(
      <MemoryRouter>
        <Diagnostics />
      </MemoryRouter>
    );
    const badge = (await screen.findByText("Offline")).closest(".ui-badge");
    expect(badge).toHaveClass("ui-badge--danger");
    _resetOfflineStore();
  });

  it("counts a speaker seen 6 minutes ago as seen: one check interval is 5 minutes (UA-131)", async () => {
    mockedGetDiagnostics.mockResolvedValue({
      ...MOCK_RESPONSE,
      devices: [{ ...MOCK_DEVICE, last_seen: new Date(Date.now() - 6 * 60_000).toISOString() }],
    });
    render(
      <MemoryRouter>
        <Diagnostics />
      </MemoryRouter>
    );
    expect(await screen.findByText("Seen recently")).toBeInTheDocument();
  });

  it("shows a restored speaker as not configured (UA-055)", async () => {
    mockedGetDiagnostics.mockResolvedValue({
      ...MOCK_RESPONSE,
      devices: [{ ...MOCK_DEVICE, setup_status: "restored" }],
    });
    render(
      <MemoryRouter>
        <Diagnostics />
      </MemoryRouter>
    );
    expect(await screen.findByText("Not configured")).toBeInTheDocument();
  });

  it("has one primary button and names the check of every speaker (UA-117, UA-119)", async () => {
    const second = { ...MOCK_DEVICE, device_id: "D2", name: "Kitchen" };
    mockedGetDiagnostics.mockResolvedValue({ ...MOCK_RESPONSE, devices: [MOCK_DEVICE, second] });
    render(
      <MemoryRouter>
        <Diagnostics />
      </MemoryRouter>
    );
    await screen.findByRole("button", { name: "Check device Living Room" });
    expect(screen.getByRole("button", { name: "Check device Kitchen" })).toBeInTheDocument();
    expect(document.querySelectorAll(".btn-primary")).toHaveLength(1);
    for (const title of ["Server Information", "Database"])
      expect(
        screen.getByRole("heading", { name: new RegExp(title, "i") }).closest(".ui-card")
      ).not.toBeNull();
  });

  it("shows the Not seen recently badge for a device seen 12 min ago", async () => {
    mockedGetDiagnostics.mockResolvedValue({
      ...MOCK_RESPONSE,
      devices: [
        {
          ...MOCK_DEVICE,
          last_seen: new Date(Date.now() - 12 * 60 * 1000).toISOString(),
        },
      ],
    });
    render(
      <MemoryRouter>
        <Diagnostics />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByText("Living Room")).toBeInTheDocument();
    });
    expect(screen.getByText("Not seen recently").closest(".ui-badge")).toHaveClass(
      "ui-badge--warning"
    );
  });

  it("links back to the About page", async () => {
    mockedGetDiagnostics.mockResolvedValue(MOCK_RESPONSE);
    render(
      <MemoryRouter>
        <Diagnostics />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByText("Living Room")).toBeInTheDocument();
    });
    expect(screen.getByRole("link", { name: "Info" })).toHaveAttribute("href", "/about");
  });

  it("calls downloadDiagnostics when download button is clicked", async () => {
    mockedGetDiagnostics.mockResolvedValue(MOCK_RESPONSE);
    mockedDownloadDiagnostics.mockResolvedValue(undefined);
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <Diagnostics />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByText("Download logs")).toBeInTheDocument();
    });

    await user.click(screen.getByText("Download logs"));

    await waitFor(() => {
      expect(mockedDownloadDiagnostics).toHaveBeenCalledTimes(1);
    });
    expect(mockShowToast).toHaveBeenCalledWith(
      "Diagnostics downloaded. Attach the .log.gz file to your GitHub issue.",
      "success",
      8000
    );
  });

  it("shows error toast when download fails", async () => {
    mockedGetDiagnostics.mockResolvedValue(MOCK_RESPONSE);
    mockedDownloadDiagnostics.mockRejectedValue(new Error("Download failed"));
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <Diagnostics />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByText("Download logs")).toBeInTheDocument();
    });

    await user.click(screen.getByText("Download logs"));

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining("Failed to download diagnostics"),
        "error",
        8000
      );
    });
  });

  describe("Additional branch coverage", () => {
    it("does not call a device last seen 40 minutes ago offline (UA-131)", async () => {
      mockedGetDiagnostics.mockResolvedValue({
        ...MOCK_RESPONSE,
        devices: [
          {
            ...MOCK_DEVICE,
            last_seen: new Date(Date.now() - 40 * 60 * 1000).toISOString(),
          },
        ],
      });
      render(
        <MemoryRouter>
          <Diagnostics />
        </MemoryRouter>
      );
      await waitFor(() => {
        expect(screen.getByText("Living Room")).toBeInTheDocument();
      });
      expect(screen.queryByText("Offline")).toBeNull();
      expect(screen.getByText("Not seen recently")).toBeInTheDocument();
    });

    it("executes the cancelled-guard arm when unmounted before the fetch resolves (coverage-only, see comment)", async () => {
      // NOTE: this closes the branch for coverage purposes only. React 18+ removed the
      // "update on unmounted component" console warning, so an unmounted setState call is
      // a silent no-op whether or not the `cancelled` guard exists - this assertion would
      // still pass even if the guard were deleted. No black-box console/DOM assertion can
      // discriminate the guard's actual behavior under this React version.
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
      let resolvePromise: (value: DiagnosticsResponse) => void;
      mockedGetDiagnostics.mockReturnValue(
        new Promise((resolve) => {
          resolvePromise = resolve;
        })
      );

      const { unmount } = render(
        <MemoryRouter>
          <Diagnostics />
        </MemoryRouter>
      );
      unmount();
      resolvePromise!(MOCK_RESPONSE);
      await new Promise((r) => setTimeout(r, 0));

      expect(consoleError).not.toHaveBeenCalled();
      consoleError.mockRestore();
    });

    it("executes the cancelled-guard arm when unmounted before the fetch rejects (coverage-only, see comment)", async () => {
      // NOTE: this closes the branch for coverage purposes only. React 18+ removed the
      // "update on unmounted component" console warning, so an unmounted setState call is
      // a silent no-op whether or not the `cancelled` guard exists - this assertion would
      // still pass even if the guard were deleted. No black-box console/DOM assertion can
      // discriminate the guard's actual behavior under this React version.
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
      let rejectPromise: (err: Error) => void;
      mockedGetDiagnostics.mockReturnValue(
        new Promise((_resolve, reject) => {
          rejectPromise = reject;
        })
      );

      const { unmount } = render(
        <MemoryRouter>
          <Diagnostics />
        </MemoryRouter>
      );
      unmount();
      rejectPromise!(new Error("too late"));
      await new Promise((r) => setTimeout(r, 0));

      expect(consoleError).not.toHaveBeenCalled();
      consoleError.mockRestore();
    });

    it("shows a translated message when the fetch rejects with a non-Error", async () => {
      mockedGetDiagnostics.mockRejectedValue("boom-string");
      render(
        <MemoryRouter>
          <Diagnostics />
        </MemoryRouter>
      );
      await waitFor(() => {
        expectNoRawText(document, "boom-string");
      });
    });

    it("shows the generic unknown-error toast when download rejects with a non-Error", async () => {
      mockedGetDiagnostics.mockResolvedValue(MOCK_RESPONSE);
      mockedDownloadDiagnostics.mockRejectedValue("network-blip");
      const user = userEvent.setup();

      render(
        <MemoryRouter>
          <Diagnostics />
        </MemoryRouter>
      );
      await waitFor(() => {
        expect(screen.getByText("Download logs")).toBeInTheDocument();
      });

      await user.click(screen.getByText("Download logs"));

      await waitFor(() => {
        expect(mockShowToast).toHaveBeenCalledWith(
          "Failed to download diagnostics: An unexpected error occurred. Please try again.",
          "error",
          8000
        );
      });
    });

    it("shows the neutral Disabled badge when discovery is disabled", async () => {
      mockedGetDiagnostics.mockResolvedValue({
        ...MOCK_RESPONSE,
        server: { ...MOCK_RESPONSE.server, discovery_enabled: false },
      });
      render(
        <MemoryRouter>
          <Diagnostics />
        </MemoryRouter>
      );
      await waitFor(() => {
        expect(screen.getByText("Disabled")).toBeInTheDocument();
      });
      expect(screen.getByText("Disabled").closest(".ui-badge")).not.toHaveClass(
        "ui-badge--success"
      );
    });

    it("shows the Not enabled badge when ssh_permanent is false", async () => {
      mockedGetDiagnostics.mockResolvedValue({
        ...MOCK_RESPONSE,
        devices: [{ ...MOCK_DEVICE, ssh_permanent: false }],
      });
      render(
        <MemoryRouter>
          <Diagnostics />
        </MemoryRouter>
      );
      await waitFor(() => {
        expect(screen.getByText("Living Room")).toBeInTheDocument();
      });
      expect(screen.getByText("Not enabled")).toBeInTheDocument();
    });
  });

  it("brings the speaker from the gear menu (?deviceId=) into view", async () => {
    mockedGetDiagnostics.mockResolvedValue(MOCK_RESPONSE);
    const router = await import("react-router");
    const spy = vi
      .spyOn(router, "useSearchParams")
      .mockReturnValue([new URLSearchParams("deviceId=AABBCCDDEEFF"), vi.fn()]);
    const scroll = vi.mocked(Element.prototype.scrollIntoView);
    scroll.mockClear();
    render(
      <MemoryRouter>
        <Diagnostics />
      </MemoryRouter>
    );
    await waitFor(() => expect(scroll).toHaveBeenCalled());
    const section = document.getElementById("dg-device-AABBCCDDEEFF");
    expect(section).toHaveAttribute("aria-current", "true");
    expect(section).toHaveFocus();
    // the way back leads to that speaker, not to "About"
    expect(screen.getByRole("link", { name: /Living Room/ })).toHaveAttribute(
      "href",
      "/?device=AABBCCDDEEFF"
    );
    expect(screen.queryByRole("link", { name: "Info" })).not.toBeInTheDocument();
    spy.mockRestore();
  });
});
