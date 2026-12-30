/**
 * The arrows beside the device card stay in one place on the screen, whatever the card of the
 * speaker shows, so one can click through the speakers without moving the pointer. Mocked API.
 *
 * Run: npm run test:pw
 */
import { expect, test, type Page } from "@playwright/test";

const NAMES = ["Radio", "Standby", "Master", "Slave", "Bluetooth"];
const id = (index: number) => `AABBCC00000${index}`;
const devices = NAMES.map((name, i) => ({
  id: i,
  device_id: id(i),
  name,
  model: "SoundTouch 20",
  ip: `192.0.2.1${i}`,
  mac_address: id(i),
  firmware_version: "27.0.6",
  setup_status: "configured",
}));
const zone = {
  zone_id: id(2),
  master_id: id(2),
  master_ip: devices[2]!.ip,
  is_master: true,
  members: [2, 3].map((i) => ({
    device_id: id(i),
    ip_address: devices[i]!.ip,
    role: i === 2 ? "master" : "slave",
    name: NAMES[i],
    model: "SoundTouch 20",
  })),
};
const recents = Array.from({ length: 10 }, (_, i) => ({
  id: i + 1,
  name: `Sender ${i + 1}`,
  source: "STORED_MUSIC",
  playable: true,
  played_at: "2026-12-20T10:00:00Z",
}));

async function open(page: Page) {
  await page.route(/\/(api|health)(\/|$)/, (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (body: unknown) => route.fulfill({ json: body });
    const index = NAMES.findIndex((_, i) => path.includes(id(i)));
    if (path === "/api/devices") return json({ count: devices.length, devices });
    if (path === "/api/zones") return json([zone]);
    if (path.endsWith("/now-playing"))
      return json(
        [
          { source: "INTERNET_RADIO", state: "PLAY_STATE", station_name: "Ein Sender" },
          { source: "STANDBY", state: "STOP_STATE" },
          { source: "INTERNET_RADIO", state: "PLAY_STATE", station_name: "Ein Sender" },
          { source: "INTERNET_RADIO", state: "PLAY_STATE", station_name: "Ein Sender" },
          { source: "BLUETOOTH", state: "PLAY_STATE", station_name: "Telefon" },
        ][index]
      );
    if (path.endsWith("/volume")) return json({ actual: 40, target: 40, muted: false });
    if (/(sleep|wake)-timer$/.test(path))
      return json({ server_time: new Date().toISOString(), ends_at: null, wakes_at: null });
    if (path.endsWith("/recents")) return json(index % 2 ? [] : recents);
    if (path.startsWith("/api/presets/"))
      return json([{ preset_number: 1, station_name: "Eins", station_uuid: "u", source: "x" }]);
    if (path.startsWith("/api/events/"))
      return route.fulfill({ contentType: "text/event-stream", body: "retry: 60000\n\n" });
    return route.fulfill({ status: 404, json: { detail: "not mocked" } });
  });
  await page.addInitScript(() => localStorage.setItem("oct-lang", "de"));
  await page.goto(`/?device=${id(0)}`);
  await expect(page.locator(".rc-row").first()).toBeVisible();
}

const measure = (page: Page) =>
  page.evaluate(() => {
    const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
    const [prev, next, card, main] = [
      ".ds-arrow--prev",
      ".ds-arrow--next",
      ".ds-viewport",
      ".app-main",
    ].map(box) as [DOMRect, DOMRect, DOMRect, DOMRect];
    return {
      prev: Math.round(prev.top),
      next: Math.round(next.top),
      offMiddle: Math.abs(prev.top + prev.height / 2 - (main.top + main.height / 2)),
      beside: prev.right <= card.left && next.left >= card.right,
      cardHeight: Math.round(card.height),
    };
  });

for (const [width, height] of [
  [1434, 1034],
  [1024, 768],
  [769, 600],
] as const)
  test(`the arrows stay in the middle of the page for every speaker (${width} x ${height})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    const seen: Awaited<ReturnType<typeof measure>>[] = [];
    for (const [i, name] of NAMES.entries()) {
      if (i) await page.locator(`[data-test="device-next"]`).click();
      await expect(page.locator(".ds-card")).toHaveCount(1);
      await expect(page.locator(".ds-card")).toContainText(name);
      await page.waitForLoadState("networkidle").catch(() => undefined);
      seen.push(await measure(page));
    }
    // The cards really differ in height, otherwise the test proves nothing
    expect(new Set(seen.map((s) => s.cardHeight)).size).toBeGreaterThan(1);
    expect(new Set(seen.flatMap((s) => [s.prev, s.next])).size).toBe(1);
    for (const s of seen) {
      expect(s.offMiddle).toBeLessThanOrEqual(1);
      expect(s.beside).toBe(true);
    }

    // Also with the page scrolled
    await page.locator(".app-main").evaluate((main) => main.scrollBy(0, 150));
    expect((await measure(page)).prev).toBe(seen[0]!.prev);
  });
