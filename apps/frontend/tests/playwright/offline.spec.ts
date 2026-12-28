/**
 * OCT is unreachable: every page tells the user at once and no page waits forever.
 *
 * Mocked API (nothing needs a server). The live event stream is a controllable fake that stays
 * "open" like a real one does when the browser goes offline in DevTools: the notice must not depend
 * on the stream. Offline is emulated with context.setOffline (navigator.onLine === false, every
 * request fails), a dead server with aborted API routes (navigator.onLine stays true).
 *
 * Run: npm run test:pw
 */
import { expect, test, type Page } from "@playwright/test";

const DEVICE_ID = "AABBCC000000";
const DEVICE = {
  id: 1,
  device_id: DEVICE_ID,
  name: "Wohnzimmer",
  model: "SoundTouch 20",
  ip: "192.0.2.10",
  mac_address: DEVICE_ID,
  firmware_version: "27.0.6",
  setup_status: "configured",
};

const PAGES = [
  "/",
  "/multiroom",
  "/alarms",
  "/settings",
  "/diagnostics",
  "/recovery/emergency",
  "/recovery/backups",
  "/about",
  "/licenses",
] as const;

interface ApiState {
  /** Answers every API call with this status instead of the mock data. */
  status?: number;
  /** Aborts every API call like a dead server (no answer at all). */
  dead: boolean;
  calls: string[];
}

/** Mocks the API; `state` switches behaviour during a test. */
async function mockApi(page: Page): Promise<ApiState> {
  const state: ApiState = { dead: false, calls: [] };
  await page.route(/\/(api|health)(\/|$)/, (route) => {
    const path = new URL(route.request().url()).pathname;
    state.calls.push(path);
    if (state.dead) return route.abort("connectionrefused");
    if (state.status) {
      const body =
        state.status === 503
          ? { code: "device_unreachable", detail: "Device unreachable", status: 503 }
          : { detail: "boom", status: state.status };
      return route.fulfill({ status: state.status, json: body });
    }
    const json = (body: unknown) => route.fulfill({ json: body });
    if (path === "/health") return json({ status: "healthy", version: "0.0.0" });
    if (path === "/api/devices") return json({ count: 1, devices: [DEVICE] });
    if (path.endsWith("/now-playing"))
      return json({ source: "STANDBY", state: "STOP_STATE", track: "" });
    if (path.endsWith("/volume")) return json({ actual: 40, target: 40, muted: false });
    if (path === "/api/zones") return json([]);
    if (path.startsWith("/api/presets/")) return json([]);
    return route.fulfill({ status: 404, json: { detail: "not mocked" } });
  });
  return state;
}

/** Replaces EventSource by a stream that opens at once and stays open; `__sse.drop()` breaks it. */
async function fakeEventStream(page: Page) {
  await page.addInitScript(() => {
    type Handler = (e: unknown) => void;
    class FakeEventSource {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSED = 2;
      readyState = 0;
      onopen: Handler | null = null;
      onerror: Handler | null = null;
      constructor() {
        (window as unknown as { __streams: FakeEventSource[] }).__streams ??= [];
        (window as unknown as { __streams: FakeEventSource[] }).__streams.push(this);
        setTimeout(() => {
          if ((window as unknown as { __down?: boolean }).__down) {
            this.onerror?.(new Event("error"));
          } else {
            this.readyState = 1;
            this.onopen?.(new Event("open"));
          }
        }, 0);
      }
      addEventListener() {}
      removeEventListener() {}
      close() {
        this.readyState = 2;
      }
    }
    (window as unknown as { EventSource: unknown }).EventSource = FakeEventSource;
    localStorage.setItem("oct-lang", "de");
  });
}

/** Client-side navigation: the app stays loaded, only its data requests happen. */
async function goTo(page: Page, path: string) {
  await page.evaluate((p) => {
    history.pushState({}, "", p);
    dispatchEvent(new PopStateEvent("popstate"));
  }, path);
}

const banner = (page: Page) => page.getByTestId("connection-banner");
const spinners = (page: Page) =>
  page.locator('[aria-busy="true"], .spinner, .spinner-small, .dsl-loading');

async function openHome(page: Page) {
  // the app's timers (retry, probe, give-up) run on a clock the test advances itself
  await page.clock.install();
  const state = await mockApi(page);
  await fakeEventStream(page);
  await page.goto(`/?device=${DEVICE_ID}`);
  await expect(page.getByTestId("preset-empty-1")).toBeVisible();
  await expect(banner(page)).toHaveCount(0);
  return state;
}

for (const path of PAGES) {
  test(`offline: ${path} shows the notice and no endless spinner`, async ({ page, context }) => {
    await openHome(page);
    await context.setOffline(true);
    // the event stream is still "open", only the browser's own offline signal tells
    await expect(banner(page)).toContainText("offline", { timeout: 2500 });
    await goTo(page, path);
    await expect(banner(page)).toBeVisible();
    // every request of the page fails at once: nothing waits for a network that is not there
    await expect(spinners(page)).toHaveCount(0, { timeout: 4000 });
  });
}

test("a dead server is noticed by the first failing request, without the browser going offline", async ({
  page,
}) => {
  const api = await openHome(page);
  api.dead = true;
  await goTo(page, "/alarms");
  await expect(banner(page)).toContainText("Verbindung zu OCT unterbrochen", { timeout: 2500 });
  expect(await page.evaluate(() => navigator.onLine)).toBe(true);
});

test("switching the device on a dead server shows the notice", async ({ page }) => {
  const api = await openHome(page);
  api.dead = true;
  // the request the app sends when a device is shown fails first
  await page.evaluate(() => fetch(`/api/presets/${"AABBCC000000"}`).catch(() => undefined));
  await expect(banner(page)).toBeVisible({ timeout: 2500 });
});

test("the button 'Jetzt verbinden' appears after about 10 s and reconnects", async ({ page }) => {
  const api = await openHome(page);
  api.dead = true;
  await goTo(page, "/alarms");
  await expect(banner(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Jetzt verbinden" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Jetzt verbinden" })).toBeVisible({
    timeout: 13_000,
  });
  api.dead = false;
  await page.getByRole("button", { name: "Jetzt verbinden" }).click();
  await expect(banner(page)).toHaveCount(0, { timeout: 4000 });
});

test("the notice goes away by itself when the server is back, and data reloads", async ({
  page,
}) => {
  const api = await openHome(page);
  api.dead = true;
  await goTo(page, "/multiroom");
  await expect(banner(page)).toBeVisible({ timeout: 2500 });
  const callsBefore = api.calls.length;
  api.dead = false;
  // the probe runs every 3 s
  await expect(banner(page)).toHaveCount(0, { timeout: 6000 });
  expect(api.calls.length).toBeGreaterThan(callsBefore);
});

test("coming back online removes the notice and reloads data", async ({ page, context }) => {
  const api = await openHome(page);
  await context.setOffline(true);
  await expect(banner(page)).toContainText("offline", { timeout: 2500 });
  const callsBefore = api.calls.length;
  await context.setOffline(false);
  await expect(banner(page)).toHaveCount(0, { timeout: 4000 });
  await expect.poll(() => api.calls.length).toBeGreaterThan(callsBefore);
});

test("a broken event stream alone shows the notice, and goes away when it reopens", async ({
  page,
}) => {
  await openHome(page);
  await page.evaluate(() => {
    const w = window as unknown as { __streams: { onerror?: (e: Event) => void }[] };
    for (const s of w.__streams) s.onerror?.(new Event("error"));
  });
  await expect(banner(page)).toContainText("Verbindung zu OCT unterbrochen");
  await page.evaluate(() => {
    const w = window as unknown as {
      __streams: { readyState: number; onopen?: (e: Event) => void }[];
    };
    const s = w.__streams[w.__streams.length - 1]!;
    s.readyState = 1;
    s.onopen?.(new Event("open"));
  });
  await expect(banner(page)).toHaveCount(0);
});

for (const status of [500, 503]) {
  test(`HTTP ${status} means the server is there: no notice`, async ({ page }) => {
    const api = await openHome(page);
    api.status = status;
    await goTo(page, "/alarms");
    // the failed load is shown: the page has processed the response (after one retry)
    await expect(page.getByRole("alert").first()).toBeVisible();
    // past the give-up time and several probe intervals: still no notice
    await page.clock.runFor(15_000);
    await expect(banner(page)).toHaveCount(0);
  });
}

test("a flapping network ends in a consistent state without a probe storm", async ({
  page,
  context,
}) => {
  // Without a network every request fails at once, also one under way; setOffline alone lets the
  // mock still answer those. Offline probes never reach the mock, so the page counts them.
  await page.addInitScript(() => {
    const w = window as unknown as { __probes: number };
    const original = window.fetch;
    w.__probes = 0;
    window.fetch = (input, init) => {
      if (String(input).endsWith("/health")) w.__probes++;
      return new Promise((resolve, reject) => {
        const fail = () => reject(new TypeError("Failed to fetch"));
        if (!navigator.onLine) return fail();
        window.addEventListener("offline", fail, { once: true });
        original(input, init).then(resolve, reject);
      });
    };
  });
  await openHome(page);
  for (let i = 0; i < 4; i++) {
    await context.setOffline(true);
    await context.setOffline(false);
  }
  await context.setOffline(true);
  await expect(banner(page)).toContainText("offline");
  const probes = () => page.evaluate(() => (window as unknown as { __probes: number }).__probes);
  const before = await probes();
  // 7 s in steps, so that each probe ends before the next timer: one probe every 3 s, no more
  for (let i = 0; i < 35; i++) await page.clock.runFor(200);
  const during = (await probes()) - before;
  expect(during).toBeGreaterThanOrEqual(2);
  expect(during).toBeLessThanOrEqual(4);
  await context.setOffline(false);
  await expect(banner(page)).toHaveCount(0, { timeout: 4000 });
});

test("the source dialog does not wait forever for the media servers while offline", async ({
  page,
  context,
}) => {
  await openHome(page);
  await page.getByTestId("preset-empty-1").click();
  // the visible part of the choice is its label; the radio button itself is hidden behind it
  const mediaServers = page.locator('[data-test="dlna-mode"] + label');
  await mediaServers.waitFor();
  await context.setOffline(true);
  await mediaServers.click();
  await expect(page.locator(".dsl-loading")).toHaveCount(0, { timeout: 4000 });
  await expect(page.getByRole("alert").first()).toBeVisible();
});

test("the welcome screen without any device shows the notice too", async ({ page, context }) => {
  await mockApi(page);
  await page.route("**/api/devices", (route) => route.fulfill({ json: { count: 0, devices: [] } }));
  await fakeEventStream(page);
  await page.goto("/welcome");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(banner(page)).toHaveCount(0);
  await context.setOffline(true);
  await expect(banner(page)).toContainText("offline", { timeout: 2500 });
});
