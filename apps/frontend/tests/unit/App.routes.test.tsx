/**
 * App shell: guards, error page and connection notice around the routes (real router).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import App from "../../src/App";
import { resetReachabilityForTests } from "../../src/reachability/reachability";

vi.mock("react-router", async () => await vi.importActual("react-router"));

let streamStatus = "connected";
vi.mock("../../src/contexts/DeviceEventContext", () => ({
  useDeviceEventContext: () => ({
    subscribe: () => () => undefined,
    connected: true,
    status: streamStatus,
    reconnect: () => undefined,
  }),
  DeviceEventProvider: ({ children }: { children: React.ReactNode }) => children,
}));

const DEVICE = { device_id: "AA11", name: "Kitchen", ip: "192.0.2.10", model: "SoundTouch 10" };

let devicesAnswer: () => Promise<unknown>;

function answer(body: unknown, status = 200) {
  return Promise.resolve({
    ok: status < 400,
    status,
    statusText: "",
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => body,
    text: async () => JSON.stringify(body),
  });
}

function renderApp(path: string) {
  window.history.pushState({}, "", path);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>
  );
  return client;
}

beforeEach(() => {
  streamStatus = "connected";
  devicesAnswer = () => answer({ devices: [DEVICE] });
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      if (/\/api\/devices$/.test(String(url))) return devicesAnswer();
      if (/\/api\/diagnostics$/.test(String(url)))
        return answer({ server: {}, devices: [], db_stats: { devices: 0, presets: 0 } });
      if (String(url).includes("/api/dlna/search-settings")) return answer([]);
      return answer({});
    })
  );
});

afterEach(() => {
  resetReachabilityForTests();
  vi.unstubAllGlobals();
  window.history.pushState({}, "", "/");
});

describe("failed refresh of the speaker list (UA-002)", () => {
  it("keeps the open page when a list is already cached", async () => {
    const client = renderApp("/recovery/emergency");
    const title = await screen.findByRole("heading", { level: 1, name: "Emergency recovery" });

    devicesAnswer = () => answer({}, 500);
    await act(() => client.refetchQueries({ queryKey: ["devices"] }));
    await waitFor(() => expect(client.getQueryState(["devices"])?.status).toBe("error"));

    expect(title).toBeInTheDocument();
    expect(screen.queryByText("Error loading devices")).not.toBeInTheDocument();
  });

  it("still shows the error page with Retry when the first load fails", async () => {
    devicesAnswer = () => answer({}, 500);
    renderApp("/settings");
    expect(await screen.findByText("Error loading devices")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });
});

describe("pages that need no speaker (UA-003)", () => {
  beforeEach(() => {
    devicesAnswer = () => answer({ devices: [] });
  });

  it.each([
    ["/recovery/emergency"],
    ["/recovery/backups"],
    ["/diagnostics"],
    ["/settings"],
    ["/about"],
    ["/licenses"],
  ])("%s opens without a known speaker, with the menu", async (path) => {
    renderApp(path);
    expect(await screen.findByRole("navigation", { name: "Main navigation" })).toBeInTheDocument();
    expect(window.location.pathname).toBe(path);
    expect(await screen.findByRole("heading", { level: 1 })).toBeInTheDocument();
  });

  it.each([["/"], ["/multiroom"], ["/alarms"], ["/devices/AA11/settings"]])(
    "%s still leads to the welcome page",
    async (path) => {
      renderApp(path);
      await waitFor(() => expect(window.location.pathname).toBe("/welcome"));
    }
  );
});

describe("connection notice on the early screens (UA-051)", () => {
  it("shows it on the loading screen and on the error page", async () => {
    streamStatus = "disconnected";
    let fail: (reason: Error) => void = () => undefined;
    devicesAnswer = () => new Promise((_, reject) => (fail = reject));
    renderApp("/");
    expect(screen.getByTestId("connection-banner")).toBeInTheDocument();

    await act(async () => fail(new TypeError("Failed to fetch")));
    expect(await screen.findByText("Error loading devices")).toBeInTheDocument();
    expect(screen.getByTestId("connection-banner")).toBeInTheDocument();
  });
});

describe("page titles and focus (UA-005)", () => {
  it.each([
    ["/", "Devices"],
    ["/recovery/emergency", "Emergency recovery"],
    ["/licenses", "Open-source licenses"],
    ["/no-such-page", "Page not found"],
  ])("%s is named in the browser tab", async (path, title) => {
    renderApp(path);
    await waitFor(() => expect(document.title).toBe(`${title} · OpenCloudTouch`));
  });

  it("names the welcome page and does not steal the focus on the first load", async () => {
    devicesAnswer = () => answer({ devices: [] });
    renderApp("/");
    await waitFor(() => expect(document.title).toBe("Welcome to OpenCloudTouch"));
    expect(document.body).toHaveFocus();
  });

  it("moves the focus to the title of the page that was opened from a link", async () => {
    renderApp("/diagnostics");
    const link = await screen.findByRole("link", { name: "Settings" });
    await userEvent.click(link);
    expect(await screen.findByRole("heading", { level: 1 })).toHaveFocus();
    expect(document.title).toBe("Settings · OpenCloudTouch");
  });
});
