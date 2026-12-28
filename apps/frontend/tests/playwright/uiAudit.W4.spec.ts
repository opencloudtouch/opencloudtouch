/**
 * Layout, focus and forced colours of zones, stereo pairs and alarms: what jsdom cannot show.
 * Mocked API, no server needed. Run: npm run test:pw
 */
import { expect, test, type Page } from "@playwright/test";

const device = (n: number, more: object = {}) => ({
  id: n,
  device_id: `AABBCC00000${n}`,
  name: `Lautsprecher ${n}`,
  model: "SoundTouch 10",
  ip: `192.0.2.${n}`,
  mac_address: `AABBCC00000${n}`,
  firmware_version: "27.0.6",
  setup_status: "configured",
  last_seen: new Date().toISOString(),
  stereo_capable: true,
  oct_provisioned: true,
  stereo_ineligible_reason: null,
  ...more,
});
const DEVICES = [
  device(1),
  device(2, { oct_provisioned: false, stereo_ineligible_reason: "not_provisioned" }),
  ...[3, 4, 5, 6, 7, 8].map((n) => device(n)),
];
const ALARM = {
  device_ids: [DEVICES[0]!.device_id],
  time: "07:00",
  days: [0, 1],
  preset: 1,
  duration: 30,
  raise_volume: false,
  time_zone: "Europe/Berlin",
  last_run_at: null,
  next_run_at: null,
};

async function mockApi(page: Page) {
  await page.route(/\/(api|health)(\/|$)/, (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (body: unknown) => route.fulfill({ json: body });
    if (path === "/api/devices") return json({ count: DEVICES.length, devices: DEVICES });
    if (path === "/api/alarms")
      return json({
        server_time: "2026-12-10T15:30:00Z",
        time_zone: "UTC",
        alarms: [
          { ...ALARM, id: 1, enabled: true },
          { ...ALARM, id: 2, enabled: false },
        ],
      });
    if (path.endsWith("/now-playing")) return json({ source: "STANDBY", state: "STOP_STATE" });
    if (path.endsWith("/volume")) return json({ actual: 40, target: 40, muted: false });
    if (path.startsWith("/api/events/"))
      return route.fulfill({ contentType: "text/event-stream", body: "retry: 60000\n\n" });
    if (/^\/api\/(zones|stereo-pairs|presets\/.*)$/.test(path)) return json([]);
    return route.fulfill({ status: 404, json: { detail: "not mocked" } });
  });
  await page.addInitScript(() => localStorage.setItem("oct-lang", "de"));
}

for (const width of [320, 1024]) {
  test(`tabbing through the speakers never ends under the selection bar at ${width} px (UA-034)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 640 });
    await mockApi(page);
    await page.goto("/multiroom");
    const boxes = page.locator(".mr-dev-check");
    await boxes.nth(0).check();
    await boxes.nth(1).check();
    await expect(page.locator(".mr-bar--pinned")).toBeVisible();
    await boxes.nth(0).focus();
    for (let i = 0; i < DEVICES.length; i++) {
      await page.keyboard.press("Tab");
      const hidden = await page.evaluate(() => {
        const focused = document.activeElement!;
        const bar = document.querySelector(".mr-bar")!;
        if (bar.contains(focused)) return false;
        return focused.getBoundingClientRect().bottom > bar.getBoundingClientRect().top;
      });
      expect(hidden, `stop ${i + 1}`).toBe(false);
    }
  });
}

test("the selection bar is not pinned where it would cover most of a low window", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 256 });
  await mockApi(page);
  await page.goto("/multiroom");
  await page.locator(".mr-dev-check").nth(0).check();
  await expect(page.locator(".mr-bar")).toBeVisible();
  await expect(page.locator(".mr-bar--pinned")).toHaveCount(0);
});

test("a speaker without setup keeps the width of its name in the stereo dialog", async ({
  page,
}) => {
  await page.setViewportSize({ width: 599, height: 740 });
  await mockApi(page);
  await page.goto("/multiroom");
  await page.locator(".sp-create").click();
  const card = page.locator("dialog .mr-dev", { has: page.locator(".sp-wizard-link") });
  const model = await card.locator(".mr-dev-model").boundingBox();
  expect(model!.height).toBeLessThan(30); // one line
  const inside = await card.evaluate((el) => {
    const outer = el.getBoundingClientRect();
    return [...el.querySelectorAll("*")].every((e) => {
      const r = e.getBoundingClientRect();
      return r.left >= outer.left && r.right <= outer.right + 1;
    });
  });
  expect(inside).toBe(true);
});

test("the notes on the zones page have a readable line length (UA-052)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page);
  await page.goto("/multiroom");
  const list = page.locator(".mr-info-list");
  const ch = await list.evaluate((el) => {
    const probe = el.appendChild(document.createElement("div"));
    probe.style.width = "70ch";
    const width = probe.getBoundingClientRect().width;
    probe.remove();
    return width;
  });
  expect((await list.boundingBox())!.width).toBeLessThanOrEqual(ch + 1);
});

test("switches, weekdays and durations show their state with system colours (UA-010)", async ({
  page,
}) => {
  await mockApi(page);
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  await page.goto("/alarms");
  const background = (selector: string, nth = 0) =>
    page
      .locator(selector)
      .nth(nth)
      .evaluate((el) => getComputedStyle(el).backgroundColor);
  await expect(page.locator(".ui-switch")).toHaveCount(2);
  expect(await background(".ui-switch-track", 0)).not.toBe(await background(".ui-switch-track", 1));

  await page.goto("/alarms/1");
  await page.getByTestId("alarm-row-repeat").click();
  await page.getByTestId("alarm-repeat-custom").check();
  expect(await background('[data-testid="alarm-day-0"]')).not.toBe(
    await background('[data-testid="alarm-day-6"]')
  );
  await page.getByTestId("alarm-row-duration").click();
  expect(await background('[data-testid="alarm-duration-30"]')).not.toBe(
    await background('[data-testid="alarm-duration-60"]')
  );
});
