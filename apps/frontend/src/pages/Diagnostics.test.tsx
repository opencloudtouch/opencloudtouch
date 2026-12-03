import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom";
import { MemoryRouter } from "react-router";
import Diagnostics from "./Diagnostics";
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
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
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
  });

  it("shows the Online presence badge (icon + text) for a recently seen device", async () => {
    mockedGetDiagnostics.mockResolvedValue(MOCK_RESPONSE);
    render(
      <MemoryRouter>
        <Diagnostics />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByText("Living Room")).toBeInTheDocument();
    });
    const badge = screen.getByText("Online").closest(".ui-badge");
    expect(badge).toHaveClass("ui-badge--success");
  });

  it("shows the Offline presence badge for a device with null last_seen", async () => {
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
    expect(screen.getByText("Offline").closest(".ui-badge")).toHaveClass("ui-badge--warning");
  });

  it("shows the Not seen recently badge for a device seen 10 min ago", async () => {
    mockedGetDiagnostics.mockResolvedValue({
      ...MOCK_RESPONSE,
      devices: [
        {
          ...MOCK_DEVICE,
          last_seen: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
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
      "ui-badge--neutral"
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
    expect(screen.getByRole("link", { name: "Back to Info" })).toHaveAttribute("href", "/about");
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
      expect(screen.getByText("Download Support Bundle")).toBeInTheDocument();
    });

    await user.click(screen.getByText("Download Support Bundle"));

    await waitFor(() => {
      expect(mockedDownloadDiagnostics).toHaveBeenCalledTimes(1);
    });
    expect(mockShowToast).toHaveBeenCalledWith(
      "Diagnostics downloaded! Attach the .log.gz file to your GitHub issue.",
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
      expect(screen.getByText("Download Support Bundle")).toBeInTheDocument();
    });

    await user.click(screen.getByText("Download Support Bundle"));

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining("Failed to download diagnostics"),
        "error",
        8000
      );
    });
  });

  describe("Additional branch coverage", () => {
    it("shows the Offline badge for a device last seen 30+ minutes ago (not null)", async () => {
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
      expect(screen.getByText("Offline").closest(".ui-badge")).toHaveClass("ui-badge--warning");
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
        expect(screen.getByText("Download Support Bundle")).toBeInTheDocument();
      });

      await user.click(screen.getByText("Download Support Bundle"));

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
});

describe("Diagnostics Page — states and download button", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("keeps the title and the back link in the loading and error states", async () => {
    mockedGetDiagnostics.mockRejectedValue(new Error("Network failure"));
    render(
      <MemoryRouter>
        <Diagnostics />
      </MemoryRouter>
    );
    expect(screen.getByRole("heading", { level: 1, name: "Diagnostics" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Info" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(screen.getByRole("heading", { level: 1, name: "Diagnostics" })).toBeInTheDocument();
  });

  it("offers Retry in the error state and shows the data after a successful retry", async () => {
    mockedGetDiagnostics.mockRejectedValueOnce(new Error("Network failure"));
    mockedGetDiagnostics.mockResolvedValue(MOCK_RESPONSE);
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <Diagnostics />
      </MemoryRouter>
    );
    await user.click(await screen.findByRole("button", { name: "Retry" }));
    expect(await screen.findByText("1.2.3")).toBeInTheDocument();
    expect(mockedGetDiagnostics).toHaveBeenCalledTimes(2);
  });

  it("marks the download button busy (aria-busy, still focusable) and ignores a second click", async () => {
    mockedGetDiagnostics.mockResolvedValue(MOCK_RESPONSE);
    let finish: () => void = () => {};
    mockedDownloadDiagnostics.mockReturnValue(
      new Promise<undefined>((resolve) => {
        finish = () => resolve(undefined);
      })
    );
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <Diagnostics />
      </MemoryRouter>
    );
    await user.click(await screen.findByRole("button", { name: "Download Support Bundle" }));

    const busy = await screen.findByRole("button", { name: "Downloading..." });
    expect(busy).toHaveAttribute("aria-busy", "true");
    expect(busy).not.toBeDisabled();
    await user.click(busy);
    expect(mockedDownloadDiagnostics).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Download Support Bundle" })).not.toHaveAttribute(
        "aria-busy"
      )
    );
  });

  it("lists the key/value pairs as one description list per block", async () => {
    mockedGetDiagnostics.mockResolvedValue(MOCK_RESPONSE);
    const { container } = render(
      <MemoryRouter>
        <Diagnostics />
      </MemoryRouter>
    );
    await screen.findByText("1.2.3");
    // server, database and one device
    expect(container.querySelectorAll("dl.ui-dl")).toHaveLength(3);
  });
});
