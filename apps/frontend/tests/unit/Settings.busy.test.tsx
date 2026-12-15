/**
 * SET-15: busy controls on the Settings page stay focusable (aria-disabled instead of native disabled),
 * ignore repeated activation and keep the focus where the user left it.
 */
import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import Settings from "../../src/pages/Settings";
import { QueryWrapper } from "../utils/reactQueryTestUtils";
import { ToastProvider } from "../../src/contexts/ToastContext";

let mockFetch: Mock;
/** Pending responses that a test resolves itself. */
const pending: Record<string, (value: unknown) => void> = {};
const hold = (key: string) => new Promise((resolve) => (pending[key] = resolve));

const renderSettings = () =>
  render(
    <QueryWrapper>
      <ToastProvider>
        <Settings />
      </ToastProvider>
    </QueryWrapper>
  );

const loaded = () => screen.findByPlaceholderText("192.168.1.10");

describe("Settings busy controls (SET-15)", () => {
  beforeEach(() => {
    mockFetch = vi.fn((url: string, options?: RequestInit) => {
      if (url === "/api/settings/manual-ips")
        return Promise.resolve({ ok: true, json: async () => ({ ips: [] }) });
      if (url.startsWith("/api/dlna/search-settings"))
        return Promise.resolve({ ok: true, json: async () => [] });
      if (url === "/api/logs/level" && options?.method !== "PUT")
        return Promise.resolve({ ok: true, json: async () => ({ level: "INFO" }) });
      return hold(url);
    });
    vi.stubGlobal("fetch", mockFetch);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const callsTo = (url: string) => mockFetch.mock.calls.filter(([u]) => u === url).length;

  it("keeps the focus in the IP field while the device is probed and probes once", async () => {
    renderSettings();
    const input = (await loaded()) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "192.168.1.10" } });
    input.focus();
    const form = input.closest("form") as HTMLFormElement;
    fireEvent.submit(form);

    const add = await screen.findByRole("button", { name: /searching/i });
    expect(add).toHaveAttribute("aria-disabled", "true");
    expect(add).not.toBeDisabled();
    expect(input).not.toBeDisabled();
    expect(document.activeElement).toBe(input);

    fireEvent.submit(form);
    fireEvent.click(add);
    expect(callsTo("/api/devices/probe")).toBe(1);
  });

  it("keeps the download button focusable while it runs and downloads once", async () => {
    renderSettings();
    await loaded();
    const download = screen.getByRole("button", { name: /download logs/i });
    download.focus();
    fireEvent.click(download);
    await waitFor(() => expect(download).toHaveAttribute("aria-disabled", "true"));
    expect(download).not.toBeDisabled();
    expect(document.activeElement).toBe(download);
    fireEvent.click(download);
    expect(callsTo("/api/logs/backend")).toBe(1);
  });

  it("keeps the chosen log level option focusable while the level is saved", async () => {
    renderSettings();
    const debug = await screen.findByRole("radio", { name: "Debug" });
    debug.focus();
    fireEvent.click(debug);
    await waitFor(() => expect(debug).toHaveAttribute("aria-disabled", "true"));
    expect(debug).not.toBeDisabled();
    expect(document.activeElement).toBe(debug);
    fireEvent.click(screen.getByRole("radio", { name: "Critical only" }));
    const puts = mockFetch.mock.calls.filter(
      ([u, o]) => u === "/api/logs/level" && (o as RequestInit | undefined)?.method === "PUT"
    );
    expect(puts).toHaveLength(1);
  });
});
