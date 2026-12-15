/**
 * SHELL-09: device-list loading and load-error states at app start, inside the shell.
 * SHELL-08: the connection notice and the toast region are mounted empty with the shell.
 */
import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import App from "../../src/App";
import { reportFailure, reportSuccess } from "../../src/reachability/reachability";
import { QueryWrapper } from "../utils/reactQueryTestUtils";

vi.mock("react-router", async () => await vi.importActual("react-router"));

vi.mock("../../src/pages/About", () => ({
  default: () => <h1>About stub</h1>,
}));
vi.mock("../../src/pages/Devices", () => ({
  default: () => <h1>Devices stub</h1>,
}));
vi.mock("../../src/pages/MultiRoom", () => ({
  default: () => <h1>Zones stub</h1>,
}));

vi.mock("../../src/contexts/DeviceEventContext", () => ({
  useDeviceEventContext: () => ({
    subscribe: vi.fn(() => vi.fn()),
    connected: true,
    status: "connected",
    reconnect: vi.fn(),
  }),
  DeviceEventProvider: ({ children }: { children: React.ReactNode }) => children,
}));

const oneDevice = [{ device_id: "1", name: "Test Device", ip: "192.168.1.10" }];

type DevicesAnswer = () => Promise<unknown>;

let mockFetch: Mock;
function stubDevices(answers: DevicesAnswer[]) {
  let call = 0;
  mockFetch = vi.fn().mockImplementation((url: string) => {
    if (url.includes("/api/devices")) {
      const answer = answers[Math.min(call, answers.length - 1)]!;
      call += 1;
      return answer();
    }
    return Promise.resolve({ ok: true, json: async () => ({}) });
  });
  vi.stubGlobal("fetch", mockFetch);
}
const fail: DevicesAnswer = () => Promise.reject(new TypeError("Failed to fetch"));
const ok: DevicesAnswer = () =>
  Promise.resolve({ ok: true, json: async () => ({ devices: oneDevice }) });
function deferred(): { answer: DevicesAnswer; resolve: () => void } {
  let resolve: () => void = () => {};
  const promise = new Promise<unknown>((r) => {
    resolve = () => r({ ok: true, json: async () => ({ devices: oneDevice }) });
  });
  return { answer: () => promise, resolve };
}

const renderApp = () =>
  render(
    <QueryWrapper>
      <App />
    </QueryWrapper>
  );

describe("App start states (SHELL-09)", () => {
  beforeEach(() => {
    window.history.pushState({}, "", "/");
  });
  afterEach(() => {
    act(() => reportSuccess());
    vi.unstubAllGlobals();
  });

  it("the loading card has no aria-label and its text is in a polite live region", async () => {
    const pending = deferred();
    stubDevices([pending.answer]);
    renderApp();

    const card = await screen.findByTestId("devices-load-state");
    expect(card).not.toHaveAttribute("aria-label");
    expect(card).not.toHaveAttribute("role");
    const status = screen.getByTestId("devices-load-status");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(status).toHaveTextContent(/OpenCloudTouch is loading/i);
    expect(screen.getByTestId("devices-load-alert")).toBeEmptyDOMElement();
    // the shell is there while loading
    expect(screen.getByRole("navigation")).toBeInTheDocument();
    await act(async () => pending.resolve());
  });

  it("announces the error assertively when it appears after loading, in the same card", async () => {
    const pending = deferred();
    stubDevices([fail]);
    renderApp();
    const card = await screen.findByTestId("devices-load-state");
    const alert = screen.getByTestId("devices-load-alert");
    expect(alert).toHaveAttribute("aria-live", "assertive");

    await waitFor(() => expect(alert).toHaveTextContent(/Error loading devices/i));
    expect(screen.getByTestId("devices-load-state")).toBe(card);
    expect(screen.getByTestId("devices-load-alert")).toBe(alert);
    expect(screen.getByTestId("devices-load-status")).toBeEmptyDOMElement();
    expect(within(screen.getByRole("main")).queryByRole("alert")).not.toBeInTheDocument();
    pending.resolve();
  });

  it("shows an error that already exists as static content (not announced) on a later route", async () => {
    const user = userEvent.setup();
    window.history.pushState({}, "", "/about");
    stubDevices([fail]);
    renderApp();
    await screen.findByRole("heading", { name: "About stub" });
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    // let the failed query settle
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

    await user.click(screen.getByRole("link", { name: /Zones/i }));
    expect(
      await screen.findByRole("heading", { level: 1, name: /Error loading devices/i })
    ).toBeVisible();
    expect(screen.getByTestId("devices-load-alert")).toBeEmptyDOMElement();
    expect(within(screen.getByRole("main")).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps focus on Retry while the new attempt runs, then moves it to the page heading", async () => {
    const user = userEvent.setup();
    const pending = deferred();
    stubDevices([fail, pending.answer]);
    renderApp();
    const retry = await screen.findByRole("button", { name: /Retry/i });
    await user.click(retry);

    // the attempt runs: same button, still focused, busy without native disabled
    await waitFor(() =>
      expect(screen.getByTestId("devices-load-status")).toHaveTextContent(/loading/i)
    );
    const busyRetry = screen.getByRole("button", { name: /Retry/i });
    expect(busyRetry).toBe(retry);
    expect(document.activeElement).toBe(retry);
    expect(busyRetry).toHaveAttribute("aria-disabled", "true");
    expect(busyRetry).not.toBeDisabled();

    // pressing it again while busy sends no second request
    const calls = mockFetch.mock.calls.filter(([u]) => String(u).includes("/api/devices")).length;
    await user.click(busyRetry);
    expect(mockFetch.mock.calls.filter(([u]) => String(u).includes("/api/devices"))).toHaveLength(
      calls
    );

    await act(async () => pending.resolve());
    const heading = await screen.findByRole("heading", { level: 1, name: "Devices stub" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it("shows the OCT-unreachable notice inside the shell while the start load fails", async () => {
    stubDevices([fail]);
    renderApp();
    await screen.findByTestId("devices-load-state");
    act(() => reportFailure());

    const region = screen.getByTestId("connection-region");
    expect(within(region).getByTestId("connection-banner")).toHaveTextContent(
      /Connection to OCT lost/i
    );
    expect(screen.getByRole("navigation")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId("devices-load-alert")).toHaveTextContent(/Error loading devices/i)
    );
    expect(within(region).getByTestId("connection-banner")).toBeInTheDocument();
  });
});

describe("Shell live regions (SHELL-08)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("mounts the connection and toast live regions empty at app start", async () => {
    window.history.pushState({}, "", "/about");
    stubDevices([ok]);
    renderApp();
    await screen.findByRole("heading", { name: "About stub" });

    expect(screen.getByTestId("connection-live-polite")).toBeEmptyDOMElement();
    expect(screen.getByTestId("connection-live-assertive")).toBeEmptyDOMElement();
    expect(screen.getByTestId("toast-live-polite")).toBeEmptyDOMElement();
    expect(screen.getByTestId("toast-live-assertive")).toBeEmptyDOMElement();
    expect(screen.getByTestId("toast-live-polite").closest("section")).toHaveAttribute(
      "aria-label"
    );
  });
});
