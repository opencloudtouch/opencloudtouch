/**
 * TDD tests for the Scan Button feature in the Settings page.
 *
 * Feature requirements:
 * - Scan button always visible in the Automatic Search card
 * - Button disabled while discovery is running
 * - On completion: toast with count of NEW devices (not pre-existing ones)
 * - Singular vs. plural phrasing in toast message
 */
import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import Settings from "../../src/pages/Settings";
import { ToastProvider } from "../../src/contexts/ToastContext";
import type { DiscoveryState } from "../../src/hooks/useDiscoveryStream";

// ---------------------------------------------------------------------------
// Module-level mock — isolated to this file
// ---------------------------------------------------------------------------
vi.mock("../../src/hooks/useDiscoveryStream", () => ({
  useDiscoveryStream: vi.fn(),
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function makeDiscoveryState(overrides: Partial<DiscoveryState> = {}): DiscoveryState {
  return {
    isDiscovering: false,
    devicesFound: [],
    completed: false,
    error: null,
    errorKind: null,
    stats: { discovered: 0, synced: 0, failed: 0 },
    failedIps: [],
    cancelled: false,
    ...overrides,
  };
}

function buildQueryClient(initialDevices: { device_id: string; ip: string }[] = []) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
  });
  if (initialDevices.length > 0) {
    qc.setQueryData(["devices"], initialDevices);
  }
  return qc;
}

function Wrapper({ qc, children }: { qc: QueryClient; children: ReactNode }) {
  return (
    <QueryClientProvider client={qc}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
}

function renderSettings(
  initialDevices: { device_id: string; ip: string }[] = [],
  qc?: QueryClient
) {
  const client = qc ?? buildQueryClient(initialDevices);
  return render(
    <Wrapper qc={client}>
      <Settings />
    </Wrapper>
  );
}

/** The toast, not the persistent result on the page (which repeats the text). */
const TOAST = { selector: '[data-test="toast-message"]' };

// ---------------------------------------------------------------------------
// Setup / Teardown
// ---------------------------------------------------------------------------
let mockFetch: Mock;
let mockStartDiscovery: Mock;

beforeEach(async () => {
  mockFetch = vi.fn();
  // The media server section loads its own list; it is not what these tests count.
  vi.stubGlobal("fetch", (url: string, ...rest: unknown[]) =>
    url.startsWith("/api/dlna/search-settings")
      ? Promise.resolve({ ok: true, json: async () => [] })
      : mockFetch(url, ...rest)
  );
  mockStartDiscovery = vi.fn();

  const { useDiscoveryStream } = await import("../../src/hooks/useDiscoveryStream");
  (useDiscoveryStream as Mock).mockReturnValue({
    ...makeDiscoveryState(),
    startDiscovery: mockStartDiscovery,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.resetAllMocks();
});

// ---------------------------------------------------------------------------
// Visibility
// ---------------------------------------------------------------------------
describe("Settings — Scan Button visibility", () => {
  it.each([
    { scenario: "IP list is empty", ips: [] as string[], devices: [] },
    { scenario: "IPs are configured", ips: ["192.168.1.10"], devices: [] },
    {
      scenario: "IPs match already-known devices",
      ips: ["192.168.1.10"],
      devices: [{ device_id: "AAA", ip: "192.168.1.10" }],
    },
    {
      scenario: "all configured IPs match known device IPs",
      ips: ["192.168.1.10", "192.168.1.20"],
      devices: [
        { device_id: "A", ip: "192.168.1.10" },
        { device_id: "B", ip: "192.168.1.20" },
      ],
    },
  ])("shows scan button even when $scenario", async ({ ips, devices }) => {
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ ips }) });

    renderSettings(devices);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /scan now/i })).toBeInTheDocument();
    });
  });
});

// ---------------------------------------------------------------------------
// Manual Discover Button visibility — REMOVED
// The manual discover button was replaced by direct probe on "+ Add".
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Trigger
// ---------------------------------------------------------------------------
describe("Settings — Scan Button trigger", () => {
  it("calls startDiscovery when button is clicked", async () => {
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ ips: [] }) });

    renderSettings();

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /scan now/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /scan now/i }));

    expect(mockStartDiscovery).toHaveBeenCalledTimes(1);
  });

  it("button stays focusable but inactive while discovery is running (SET-15)", async () => {
    const { useDiscoveryStream } = await import("../../src/hooks/useDiscoveryStream");
    (useDiscoveryStream as Mock).mockReturnValue({
      ...makeDiscoveryState({ isDiscovering: true }),
      startDiscovery: mockStartDiscovery,
    });

    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ ips: [] }) });

    renderSettings();

    // while scanning the button name is its busy label
    const button = await screen.findByRole("button", { name: /scanning/i });
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).not.toBeDisabled();
    button.focus();
    fireEvent.click(button);
    expect(mockStartDiscovery).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button);
  });
});

// ---------------------------------------------------------------------------
// Page reload during discovery
// ---------------------------------------------------------------------------
describe("Settings — Scan Button on page reload", () => {
  it("button becomes enabled once discovery completes after page reload", async () => {
    const { useDiscoveryStream } = await import("../../src/hooks/useDiscoveryStream");

    (useDiscoveryStream as Mock).mockReturnValue({
      ...makeDiscoveryState({ isDiscovering: true }),
      startDiscovery: mockStartDiscovery,
    });

    mockFetch.mockResolvedValue({ ok: true, json: async () => ({ ips: [] }) });

    const qc = buildQueryClient();
    const { rerender } = render(
      <Wrapper qc={qc}>
        <Settings />
      </Wrapper>
    );

    await waitFor(() => {
      // while scanning the button name is its busy label
      expect(screen.getByRole("button", { name: /scanning/i })).toHaveAttribute(
        "aria-disabled",
        "true"
      );
    });

    // Discovery finishes — update mock and force re-render with same QueryClient
    (useDiscoveryStream as Mock).mockReturnValue({
      ...makeDiscoveryState({ isDiscovering: false }),
      startDiscovery: mockStartDiscovery,
    });
    rerender(
      <Wrapper qc={qc}>
        <Settings />
      </Wrapper>
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /scan now/i })).not.toHaveAttribute(
        "aria-disabled"
      );
    });
  });
});

// ---------------------------------------------------------------------------
// Completion toast — new device counting
// ---------------------------------------------------------------------------
describe("Settings — Discover Button completion toast", () => {
  it("shows '0 new devices found' when all discovered devices were already known", async () => {
    const { useDiscoveryStream } = await import("../../src/hooks/useDiscoveryStream");
    (useDiscoveryStream as Mock).mockReturnValue({
      ...makeDiscoveryState({
        completed: true,
        devicesFound: [
          { device_id: "AAA", ip: "192.168.1.10", name: "TV", model: "ST300", firmware: "1.0" },
        ],
      }),
      startDiscovery: mockStartDiscovery,
    });

    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ ips: ["192.168.1.10"] }) });

    renderSettings([{ device_id: "AAA", ip: "192.168.1.10" }]);

    await waitFor(() => {
      expect(screen.getByText(/0 new devices found/i, TOAST)).toBeInTheDocument();
    });
  });

  it("shows '3 new devices found' when 3 new devices discovered, no pre-existing", async () => {
    const { useDiscoveryStream } = await import("../../src/hooks/useDiscoveryStream");
    (useDiscoveryStream as Mock).mockReturnValue({
      ...makeDiscoveryState({
        completed: true,
        devicesFound: [
          { device_id: "NEW1", ip: "192.168.1.11", name: "A", model: "ST10", firmware: "1.0" },
          { device_id: "NEW2", ip: "192.168.1.12", name: "B", model: "ST10", firmware: "1.0" },
          { device_id: "NEW3", ip: "192.168.1.13", name: "C", model: "ST10", firmware: "1.0" },
        ],
      }),
      startDiscovery: mockStartDiscovery,
    });

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ips: ["192.168.1.11", "192.168.1.12", "192.168.1.13"] }),
    });

    renderSettings([]);

    await waitFor(() => {
      expect(screen.getByText(/3 new devices found/i, TOAST)).toBeInTheDocument();
    });
  });

  it("counts only NEW devices in mix of known and unknown (expects '2 new devices')", async () => {
    const { useDiscoveryStream } = await import("../../src/hooks/useDiscoveryStream");
    (useDiscoveryStream as Mock).mockReturnValue({
      ...makeDiscoveryState({
        completed: true,
        devicesFound: [
          { device_id: "KNOWN1", ip: "192.168.1.10", name: "Alt", model: "ST10", firmware: "1.0" },
          { device_id: "NEW1", ip: "192.168.1.20", name: "Neu1", model: "ST10", firmware: "1.0" },
          { device_id: "NEW2", ip: "192.168.1.30", name: "Neu2", model: "ST10", firmware: "1.0" },
        ],
      }),
      startDiscovery: mockStartDiscovery,
    });

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ips: ["192.168.1.10", "192.168.1.20", "192.168.1.30"] }),
    });

    renderSettings([{ device_id: "KNOWN1", ip: "192.168.1.10" }]);

    await waitFor(() => {
      expect(screen.getByText(/2 new devices found/i, TOAST)).toBeInTheDocument();
    });
    // one device per line (rendered with white-space: pre-line)
    expect(screen.getByText(/2 new devices found/i, TOAST).textContent).toBe(
      "2 new devices found:\nNeu1 (192.168.1.20)\nNeu2 (192.168.1.30)"
    );
  });

  it("names the device like the manual search ('Neu (192.168.1.20) added') for exactly 1 new device", async () => {
    const { useDiscoveryStream } = await import("../../src/hooks/useDiscoveryStream");
    (useDiscoveryStream as Mock).mockReturnValue({
      ...makeDiscoveryState({
        completed: true,
        devicesFound: [
          { device_id: "KNOWN1", ip: "192.168.1.10", name: "Alt", model: "ST10", firmware: "1.0" },
          { device_id: "NEW1", ip: "192.168.1.20", name: "Neu", model: "ST10", firmware: "1.0" },
        ],
      }),
      startDiscovery: mockStartDiscovery,
    });

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ips: ["192.168.1.10", "192.168.1.20"] }),
    });

    renderSettings([{ device_id: "KNOWN1", ip: "192.168.1.10" }]);

    await waitFor(() => {
      expect(screen.getByText("Neu (192.168.1.20) added", TOAST)).toBeInTheDocument();
    });
  });

  it("shows exactly the toast of the manual search by IP for a single new device", async () => {
    const { useDiscoveryStream } = await import("../../src/hooks/useDiscoveryStream");
    (useDiscoveryStream as Mock).mockReturnValue({
      ...makeDiscoveryState({
        completed: true,
        devicesFound: [
          { device_id: "KNOWN1", ip: "192.168.1.10", name: "Alt", model: "ST10", firmware: "1.0" },
          { device_id: "NEW1", ip: "192.168.1.20", name: "Küche", model: "ST10", firmware: "1.0" },
        ],
      }),
      startDiscovery: mockStartDiscovery,
    });
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ ips: [] }) });

    renderSettings([{ device_id: "KNOWN1", ip: "192.168.1.10" }]);

    await waitFor(() => {
      expect(screen.getByText("Küche (192.168.1.20) added", TOAST)).toBeInTheDocument();
    });
  });

  it("lists the names of several new devices in the summary toast", async () => {
    const { useDiscoveryStream } = await import("../../src/hooks/useDiscoveryStream");
    (useDiscoveryStream as Mock).mockReturnValue({
      ...makeDiscoveryState({
        completed: true,
        devicesFound: [
          { device_id: "N1", ip: "192.168.1.11", name: "Küche", model: "ST10", firmware: "1.0" },
          { device_id: "N2", ip: "192.168.1.12", name: "Bad", model: "ST10", firmware: "1.0" },
        ],
      }),
      startDiscovery: mockStartDiscovery,
    });
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ ips: [] }) });

    renderSettings([]);

    await waitFor(() => {
      expect(
        screen.getByText(
          (_, el) =>
            el?.textContent === "2 new devices found:\nKüche (192.168.1.11)\nBad (192.168.1.12)" &&
            el.children.length === 0
        )
      ).toBeInTheDocument();
    });
  });

  it("shows the result toast again for every further scan, not only the first", async () => {
    const { useDiscoveryStream } = await import("../../src/hooks/useDiscoveryStream");
    const useStream = useDiscoveryStream as Mock;
    useStream.mockReturnValue({
      ...makeDiscoveryState({ completed: true, devicesFound: [] }),
      startDiscovery: mockStartDiscovery,
    });
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({ ips: [] }) });

    const qc = buildQueryClient();
    const { rerender } = render(
      <Wrapper qc={qc}>
        <Settings />
      </Wrapper>
    );
    await waitFor(() => {
      expect(screen.getByText("0 new devices found", TOAST)).toBeInTheDocument();
    });

    // second scan: starts (state is reset), runs, completes with one new device
    fireEvent.click(await screen.findByRole("button", { name: /scan now/i }));
    useStream.mockReturnValue({
      ...makeDiscoveryState({ isDiscovering: true }),
      startDiscovery: mockStartDiscovery,
    });
    rerender(
      <Wrapper qc={qc}>
        <Settings />
      </Wrapper>
    );
    useStream.mockReturnValue({
      ...makeDiscoveryState({
        completed: true,
        devicesFound: [
          { device_id: "NEW1", ip: "192.168.1.20", name: "Bad", model: "ST10", firmware: "1.0" },
        ],
      }),
      startDiscovery: mockStartDiscovery,
    });
    rerender(
      <Wrapper qc={qc}>
        <Settings />
      </Wrapper>
    );

    await waitFor(() => {
      expect(screen.getByText("Bad (192.168.1.20) added", TOAST)).toBeInTheDocument();
    });
  });

  it.each([
    {
      scenario: "discovery is still idle (not completed)",
      setup: () => {},
    },
    {
      scenario: "discovery errored (no completed flag)",
      setup: async () => {
        const { useDiscoveryStream } = await import("../../src/hooks/useDiscoveryStream");
        (useDiscoveryStream as Mock).mockReturnValue({
          ...makeDiscoveryState({
            completed: false,
            error: "Connection lost",
            errorKind: "failed",
          }),
          startDiscovery: mockStartDiscovery,
        });
      },
    },
  ])("does NOT show completion toast when $scenario", async ({ setup }) => {
    await setup();
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ ips: [] }) });

    renderSettings([]);

    await waitFor(() => {
      const button = screen.getByRole("button", { name: /scan now/i });
      expect(button).toBeInTheDocument();
      // Also covers the plain idle-render case: button starts out enabled.
      expect(button).not.toBeDisabled();
    });

    expect(screen.queryByText(/new devices found/i)).toBeNull();
    expect(screen.queryByText(/new device found/i)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// A failed scan is reported (regression: it used to end silently)
// ---------------------------------------------------------------------------
describe("Settings — failed scan feedback", () => {
  it.each([
    {
      error: "SSE connection failed",
      errorKind: "failed",
      message: "Error during device search. Please try again.",
    },
    {
      error: "Discovery already in progress",
      errorKind: "alreadyRunning",
      message: "Device search already running. Please wait...",
    },
  ] as const)(
    "shows a translated toast for the scan error '$error'",
    async ({ error, errorKind, message }) => {
      mockFetch.mockResolvedValue({ ok: true, json: async () => ({ ips: [] }) });
      const { useDiscoveryStream } = await import("../../src/hooks/useDiscoveryStream");
      (useDiscoveryStream as Mock).mockReturnValue({
        ...makeDiscoveryState({ error, errorKind }),
        startDiscovery: mockStartDiscovery,
      });

      renderSettings();

      await waitFor(() => {
        expect(screen.getByText(message, TOAST)).toBeInTheDocument();
      });
      expect(document.body.textContent).not.toContain(error);
    }
  );
});

// ---------------------------------------------------------------------------
// SET-16: the scan result stays on the page, not only in a timed toast
// ---------------------------------------------------------------------------
describe("Settings — persistent scan result", () => {
  const scanResult = () => screen.getByTestId("scan-result");

  it("mounts the result status empty before a scan finishes", async () => {
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({ ips: [] }) });
    renderSettings();
    await screen.findByRole("button", { name: /scan now/i });
    expect(scanResult().tagName).toBe("OUTPUT");
    expect(scanResult()).toBeEmptyDOMElement();
  });

  it("shows the count and every new device in the page after the scan", async () => {
    const { useDiscoveryStream } = await import("../../src/hooks/useDiscoveryStream");
    (useDiscoveryStream as Mock).mockReturnValue({
      ...makeDiscoveryState({
        completed: true,
        devicesFound: [
          { device_id: "AAA", ip: "192.168.1.10", name: "Alt", model: "ST10", firmware: "1.0" },
          ...["A", "B", "C", "D", "E"].map((name, i) => ({
            device_id: `NEW${i}`,
            ip: `192.168.1.2${i}`,
            name,
            model: "ST10",
            firmware: "1.0",
          })),
        ],
      }),
      startDiscovery: mockStartDiscovery,
    });
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({ ips: [] }) });
    renderSettings([{ device_id: "AAA", ip: "192.168.1.10" }]);

    await waitFor(() => expect(scanResult()).toHaveTextContent("5 new devices found"));
    // all of them, not cut like the toast
    expect(scanResult()).toHaveTextContent("E (192.168.1.24)");
    expect(scanResult()).not.toHaveTextContent("Alt");
  });

  it("names a single new device in the page like the toast", async () => {
    const { useDiscoveryStream } = await import("../../src/hooks/useDiscoveryStream");
    (useDiscoveryStream as Mock).mockReturnValue({
      ...makeDiscoveryState({
        completed: true,
        devicesFound: [
          { device_id: "N", ip: "192.168.1.20", name: "Bad", model: "ST10", firmware: "1.0" },
        ],
      }),
      startDiscovery: mockStartDiscovery,
    });
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({ ips: [] }) });
    renderSettings();
    await waitFor(() => expect(scanResult()).toHaveTextContent("Bad (192.168.1.20) added"));
  });

  it("shows a failed scan in the page", async () => {
    const { useDiscoveryStream } = await import("../../src/hooks/useDiscoveryStream");
    (useDiscoveryStream as Mock).mockReturnValue({
      ...makeDiscoveryState({ error: "SSE connection failed", errorKind: "failed" }),
      startDiscovery: mockStartDiscovery,
    });
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({ ips: [] }) });
    renderSettings();
    await waitFor(() =>
      expect(scanResult()).toHaveTextContent("Error during device search. Please try again.")
    );
  });
});
