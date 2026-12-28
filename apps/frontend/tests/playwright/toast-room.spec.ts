/**
 * A toast with "Retry" stays until it is answered (UA-036, re-test guide T54), so it must be
 * closable by keyboard and must not cover a control for good: everything under it can be scrolled
 * clear. Measured in the built app with a mocked API, on phones, upright and in landscape.
 *
 * Run: npm run test:pw
 */
import { expect, test, type Page } from "@playwright/test";

const devices = ["Lautsprecher im Schlafzimmer oben", "Küche"].map((name, i) => ({
  id: i,
  device_id: `AABBCC00000${i}`,
  name,
  model: "SoundTouch 20",
  ip: `192.0.2.1${i}`,
  mac_address: `AABBCC00000${i}`,
  firmware_version: "27.0.6",
  setup_status: "failed",
}));

async function open(page: Page, eventStream = true) {
  await page.route(/\/(api|health)(\/|$)/, (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (body: unknown) => route.fulfill({ json: body });
    if (path === "/api/devices") return json({ count: devices.length, devices });
    if (path.endsWith("/now-playing"))
      return json({ source: "INTERNET_RADIO", state: "PLAY_STATE", station_name: "SWR3" });
    if (path.endsWith("/volume")) return json({ actual: 40, target: 40, muted: false });
    if (path === "/api/zones" || path.endsWith("/recents")) return json([]);
    if (/(sleep|wake)-timer$/.test(path))
      return json({ server_time: new Date().toISOString(), ends_at: null, wakes_at: null });
    if (path.startsWith("/api/presets/")) return json([]);
    if (path.startsWith("/api/events/"))
      return eventStream
        ? route.fulfill({ contentType: "text/event-stream", body: "retry: 60000\n\n" })
        : route.abort();
    return route.fulfill({ status: 503, json: { code: "device_unreachable", detail: "x" } });
  });
  await page.addInitScript(() => localStorage.setItem("oct-lang", "de"));
  await page.goto(`/?device=${devices[0]!.device_id}`);
  await expect(page.locator('[data-test="dv-PLAY_PAUSE"]')).toBeVisible();
}

const main = (page: Page) => page.locator(".app-main");
const toast = (page: Page) => page.locator(".toast-error");
const fail = (page: Page) =>
  page.locator('[data-test="dv-PLAY_PAUSE"]').evaluate((key: HTMLElement) => key.click());

/** Controls of the page that the toast covers at every scroll position. */
const alwaysCovered = (page: Page) =>
  main(page).evaluate((el) => {
    const left = new Set(
      [...el.querySelectorAll<HTMLElement>("button, a[href], input")].filter(
        (c) =>
          c.checkVisibility() &&
          getComputedStyle(c).pointerEvents !== "none" &&
          !c.closest("[inert]")
      )
    );
    for (let top = 0; ; top += 8) {
      el.scrollTop = top;
      const box = document.querySelector(".toast")!.getBoundingClientRect();
      for (const control of left) {
        const r = control.getBoundingClientRect();
        const beside = r.right <= box.left || r.left >= box.right;
        // A touch target of it is free: its whole height, or 44 px of a bigger one
        const free =
          Math.min(r.bottom, innerHeight) - (beside ? r.top : Math.max(r.top, box.bottom));
        if (free >= Math.min(r.height, 44)) left.delete(control);
      }
      if (el.scrollTop < top) break;
    }
    return [...left].map((c) => c.getAttribute("aria-label") ?? c.textContent);
  });

for (const [width, height] of [
  [320, 568],
  [375, 740],
  [768, 1024],
  [1280, 800],
  [568, 320],
  [844, 390],
] as const) {
  test(`a lasting toast leaves every control reachable at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    const key = page.locator('[data-test="dv-PLAY_PAUSE"]');
    const before = (await key.boundingBox())!.y;
    await fail(page);
    await expect(toast(page)).toBeVisible();
    // the room for it comes without moving what is on the screen
    expect(Math.abs((await key.boundingBox())!.y - before)).toBeLessThanOrEqual(1);
    await toast(page).evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    expect(await alwaysCovered(page)).toEqual([]);
  });
}

test("the page is as before when the toast is closed by keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await open(page);
  const height = await main(page).evaluate((el) => el.scrollHeight);
  await main(page).evaluate((el) => (el.scrollTop = 100));
  await fail(page);
  await expect(toast(page)).toBeVisible();
  const close = toast(page).getByRole("button", { name: "Schließen" });
  await page.locator("body").press("Shift+Tab"); // the toast is the last thing in the page
  await expect(close).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(toast(page)).toHaveCount(0);
  await expect.poll(() => main(page).evaluate((el) => el.scrollHeight)).toBe(height);
  expect(await main(page).evaluate((el) => el.scrollTop)).toBe(100);
});

test("Tab never leaves the focused control under a lasting toast", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await open(page);
  await fail(page);
  await expect(toast(page)).toBeVisible();
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    const hidden = await page.evaluate(() => {
      const el = document.activeElement!;
      if (!el.closest(".app-main")) return "";
      const box = document.querySelector(".toast")!.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const covered = r.top >= box.top && r.bottom <= box.bottom && r.left >= box.left;
      return covered ? el.outerHTML.slice(0, 120) : "";
    });
    expect(hidden).toBe("");
  }
});

test("a lasting toast lies below the connection notice and under an open menu", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await open(page, false);
  const notice = page.locator(".conn-banner");
  await expect(notice).toBeVisible();
  await fail(page);
  await expect(toast(page)).toBeVisible();
  const bottom = async () => {
    const box = (await notice.boundingBox())!;
    return box.y + box.height;
  };
  await expect
    .poll(async () => (await toast(page).boundingBox())!.y - (await bottom()))
    .toBeGreaterThanOrEqual(0);

  await page.locator(".lang-selector").click();
  for (const option of await page.locator(".lang-option").all()) {
    const free = await option.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    });
    expect(free).toBe(true);
  }
});

test("a wider window takes the toast back under the header", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await open(page);
  await main(page).evaluate((el) => (el.scrollTop = 400));
  await expect(page.locator(".ds-bar[data-stuck]")).toBeVisible();
  await fail(page);
  await expect(toast(page)).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect
    .poll(async () => {
      const start = (await main(page).boundingBox())!.y;
      return Math.round((await toast(page).boundingBox())!.y - start);
    })
    .toBe(8);
});
