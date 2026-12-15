/**
 * SET-29: a failed probe says what went wrong (no device at the IP, timeout, OCT server unreachable,
 * other server error) and the message disappears as soon as the input changes.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, type Mock } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import Settings from "../../src/pages/Settings";
import { i18next } from "../../src/i18n";
import { QueryWrapper } from "../utils/reactQueryTestUtils";
import { ToastProvider } from "../../src/contexts/ToastContext";

/** English strings of this change; added without overwriting, so the real locale strings win once merged. */
const EN: Record<string, string> = {
  "settings.manualIps.probeErrorTimeout": "{{ip}} did not answer in time.",
  "settings.manualIps.probeErrorNetwork":
    "The OCT server cannot be reached, so {{ip}} was not checked.",
  "settings.manualIps.probeErrorOther":
    "{{ip}} could not be checked because of an error on the OCT server.",
};

let mockFetch: Mock;

const renderSettings = () =>
  render(
    <QueryWrapper>
      <ToastProvider>
        <Settings />
      </ToastProvider>
    </QueryWrapper>
  );

const jsonError = (status: number, detail: string) => ({
  ok: false,
  status,
  statusText: "",
  text: async () => JSON.stringify({ detail }),
  json: async () => ({ detail }),
});

async function probe(ip = "192.168.1.30") {
  renderSettings();
  const input = await screen.findByPlaceholderText("192.168.1.10");
  fireEvent.change(input, { target: { value: ip } });
  fireEvent.click(screen.getByRole("button", { name: "+ Add" }));
  return input;
}

describe("Settings probe errors (SET-29)", () => {
  beforeAll(() => {
    for (const [key, text] of Object.entries(EN)) {
      if (!i18next.exists(key, { lng: "en" })) i18next.addResource("en", "translation", key, text);
    }
  });

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockFetch = vi.fn();
    vi.stubGlobal("fetch", (url: string, options?: RequestInit) => {
      if (url === "/api/logs/level")
        return Promise.resolve({ ok: true, json: async () => ({ level: "INFO" }) });
      if (url.startsWith("/api/dlna/search-settings"))
        return Promise.resolve({ ok: true, json: async () => [] });
      if (url === "/api/devices/probe") return mockFetch(url, options);
      return new Promise(() => {});
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("says no device was found only when no speaker answered (404)", async () => {
    mockFetch.mockResolvedValue(jsonError(404, "Device not reachable at 192.168.1.30"));
    await probe();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      i18next.t("settings.manualIps.probeError", { ip: "192.168.1.30" })
    );
  });

  it("reports an unreachable OCT server as a connection problem, not as a missing device", async () => {
    mockFetch.mockRejectedValue(new TypeError("Failed to fetch"));
    await probe();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      i18next.t("settings.manualIps.probeErrorNetwork", { ip: "192.168.1.30" })
    );
    expect(alert).not.toHaveTextContent(/No device found/);
  });

  it("reports a timeout as such", async () => {
    mockFetch.mockResolvedValue(jsonError(504, "Gateway Timeout"));
    await probe();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      i18next.t("settings.manualIps.probeErrorTimeout", { ip: "192.168.1.30" })
    );
  });

  it("reports other server errors without claiming the device is missing", async () => {
    mockFetch.mockResolvedValue(jsonError(500, "Internal Server Error"));
    await probe();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      i18next.t("settings.manualIps.probeErrorOther", { ip: "192.168.1.30" })
    );
    expect(alert).not.toHaveTextContent(/No device found/);
  });

  it("clears the error as soon as the input changes and shows the hint again", async () => {
    mockFetch.mockResolvedValue(jsonError(404, "Device not reachable at 192.168.1.30"));
    const input = await probe();
    await screen.findByRole("alert");
    expect(input).toHaveAttribute("aria-invalid", "true");

    fireEvent.change(input, { target: { value: "192.168.1.31" } });

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(input).not.toHaveAttribute("aria-invalid");
    expect(screen.getByText(i18next.t("settings.manualIps.hint"))).toBeInTheDocument();
  });
});
