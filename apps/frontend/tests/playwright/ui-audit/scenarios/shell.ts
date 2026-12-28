import { expect } from "@playwright/test";
import { home, problem } from "../fixtures";
import type { Scenario } from "../types";
import { all, banner, click, goOffline, goTo, says, sees } from "./helpers";

const card = '[data-test="device-card"]';
const loading = { "GET /api/devices": "hang" } as const;

const PAGES = {
  devices: "/",
  multiroom: "/multiroom",
  alarms: "/alarms",
  settings: "/settings",
  diagnostics: "/diagnostics",
  emergency: "/recovery/emergency",
  backups: "/recovery/backups",
  about: "/about",
  licenses: "/licenses",
  wizard: "/setup-wizard",
  "speaker-settings": "/devices/AABBCC000000/settings",
};

export const shell: Scenario[] = [
  {
    id: "shell-loading",
    area: "shell",
    title: "Start: the device list loads",
    path: "/",
    mocks: loading,
    matrix: "compact",
    ready: says("main .ui-state", "common.openCloudTouchLoading"),
  },
  {
    id: "shell-loading-hint",
    area: "shell",
    title: "Start takes over 3 s: hint",
    path: "/",
    mocks: loading,
    matrix: "compact",
    actions: ({ advance }) => advance(5),
    ready: says("main .ui-small", "common.loadingHint"),
  },
  {
    id: "shell-loading-retry",
    area: "shell",
    title: "Start takes over 8 s: hint and retry button",
    path: "/",
    mocks: loading,
    actions: ({ advance }) => advance(8),
    ready: all(says("main .ui-small", "common.loadingHint"), sees("main .ui-state .btn")),
  },
  {
    id: "shell-loading-timeout",
    area: "shell",
    title: "Start takes over 10 s: timeout text and retry",
    path: "/",
    mocks: loading,
    matrix: "compact",
    actions: ({ advance }) => advance(11),
    ready: says("main .ui-state", "common.loadingTimeout"),
  },
  ...(
    [
      ["500", problem(500, "internal_error")],
      ["unreachable", "abort"],
    ] as const
  ).map(
    ([name, reply]): Scenario => ({
      id: `shell-devices-error-${name}`,
      area: "shell",
      title: `The device list cannot be loaded (${name})`,
      path: "/",
      // a server that is down answers no probe either; else the app would load again at once
      mocks: { "GET /api/devices": reply, ...(reply === "abort" ? { "GET /health": reply } : {}) },
      matrix: name === "500" ? "full" : "compact",
      actions: ({ advance }) => advance(3),
      ready: says("main h1", "errors.devicesLoadTitle"),
    })
  ),
  {
    id: "shell-not-found",
    area: "shell",
    title: "Unknown address",
    path: "/does-not-exist",
    ready: says("h1", "errors.pageNotFound"),
  },
  {
    id: "shell-crash",
    area: "shell",
    title: "Error boundary with open details",
    path: "/multiroom",
    // an answer of the wrong shape makes a render throw
    mocks: { "GET /api/zones": { json: { unexpected: true } } },
    actions: click(".eb-details summary"),
    ready: sees(".eb-stack"),
  },
  {
    id: "shell-language-menu",
    area: "shell",
    title: "Language menu open",
    path: home(),
    actions: click(".lang-selector"),
    ready: sees(".lang-dropdown"),
    popup: { selector: ".lang-dropdown", trigger: ".lang-selector" },
    overlay: ".lang-dropdown",
  },
  {
    id: "shell-skip-link",
    area: "shell",
    title: "Skip link focused",
    path: "/about",
    matrix: "compact",
    actions: async ({ page }) => {
      await page.locator(".ab-title").waitFor();
      await page.locator(".skip-link").focus();
    },
    ready: async ({ page }) => expect(page.locator(".skip-link")).toBeInViewport(),
    overlay: ".skip-link",
  },
  {
    id: "shell-stream-reconnecting",
    area: "shell",
    title: "Live connection lost, the browser reconnects",
    path: home(),
    actions: async (ctx) => {
      await sees(card)(ctx);
      await ctx.dropStream();
    },
    ready: says(banner, "connection.reconnectingTitle"),
  },
  {
    id: "shell-stream-lost",
    area: "shell",
    title: "Live connection lost for over 10 s: button",
    path: home(),
    actions: async (ctx) => {
      await sees(card)(ctx);
      await ctx.dropStream();
      await ctx.advance(11);
    },
    ready: says(banner, "connection.lostTitle"),
  },
  ...Object.entries(PAGES).map(
    ([name, path]): Scenario => ({
      id: `shell-offline-${name}`,
      area: "shell",
      title: `The browser goes offline, then ${path} is opened`,
      path: home(),
      matrix: name === "devices" ? "full" : "compact",
      actions: async (ctx) => {
        await sees(card)(ctx);
        await goOffline(ctx);
        // no network: every new request fails at once
        ctx.mock({
          "GET /api/*": "abort",
          "GET /api/*/*": "abort",
          "GET /health": "abort",
          "GET /api/*/*/*": "abort",
        });
        await goTo(path)(ctx);
      },
      ready: all(says(banner, "connection.offlineTitle"), sees("main h1, main h2")),
    })
  ),
  {
    id: "shell-oct-down",
    area: "shell",
    title: "OCT is down: found by the first failing request",
    path: home(),
    matrix: "compact",
    actions: async (ctx) => {
      await sees(card)(ctx);
      ctx.mock({ "GET /api/alarms": "abort", "GET /health": "abort" });
      await goTo("/alarms")(ctx);
      await ctx.advance(12);
    },
    ready: all(says(banner, "connection.lostTitle"), sees('main [role="alert"]')),
  },
];
