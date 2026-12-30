/**
 * Text follows the font size set in the browser (UA-147, re-test guide T208): it grows and shrinks,
 * nothing is cut off or leaves the screen, text fields never go below 16 px (iOS would zoom the page
 * on focus). The setting is emulated by the root font size, which rem starts from in the same way.
 * All pages and languages: profiles text75 to text200 of the UI audit.
 *
 * Run: npm run test:pw
 */
import { expect, test, type Page } from "@playwright/test";

const DEVICE = {
  id: 1,
  device_id: "AABBCC000001",
  name: "Küche",
  model: "SoundTouch 20",
  ip: "192.0.2.11",
  mac_address: "AABBCC000001",
  firmware_version: "27.0.6",
  setup_status: "configured",
};
const PRESETS = [1, 2, 3].map((n) => ({
  id: n,
  device_id: DEVICE.device_id,
  preset_number: n,
  station_uuid: `s${n}`,
  station_name: "WM Morgenradio",
  station_url: "http://192.0.2.1/s",
}));

async function open(page: Page, path: string) {
  await page.route(/\/(api|health)(\/|$)/, (route) => {
    const { pathname } = new URL(route.request().url());
    const json = (body: unknown) => route.fulfill({ json: body });
    if (pathname === "/api/devices") return json({ count: 1, devices: [DEVICE] });
    if (pathname.endsWith("/now-playing"))
      return json({
        source: "INTERNET_RADIO",
        state: "PLAY_STATE",
        station_name: "SWR3",
        track: "Gypsy",
        artist: "Jäger",
      });
    if (pathname.endsWith("/volume")) return json({ actual: 40, target: 40, muted: false });
    if (pathname.startsWith("/api/presets/")) return json(PRESETS);
    if (pathname === "/api/zones" || pathname.endsWith("/recents")) return json([]);
    if (pathname.startsWith("/api/events/"))
      return route.fulfill({ contentType: "text/event-stream", body: "retry: 60000\n\n" });
    return route.fulfill({ status: 404, json: { detail: "not mocked" } });
  });
  await page.addInitScript(() => localStorage.setItem("oct-lang", "de"));
  await page.goto(path);
  await expect(page.locator("h1").first()).toBeVisible();
}
const setFontSize = (page: Page, px: number) =>
  page.evaluate((size) => {
    document.documentElement.style.fontSize = `${(size / 16) * 100}%`;
  }, px);
const fontSize = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));

/** Texts with more height than their box, which clips it; and what is wider than the screen. */
const cutOff = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>("#root *")) {
      const { overflowY, display, fontSize: size } = getComputedStyle(el);
      if (display === "inline" || !el.checkVisibility() || el.offsetHeight <= 1) continue;
      const text = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim());
      if (text && /hidden|clip/.test(overflowY) && el.clientHeight < parseFloat(size) * 1.1)
        found.push(`${el.className}: ${el.clientHeight}px high, text of ${size}`);
      if (el.getBoundingClientRect().right > innerWidth + 1 && !el.closest(".visually-hidden"))
        found.push(`${el.className}: wider than the screen`);
    }
    return found;
  });

for (const [name, path] of [
  ["speaker", `/?device=${DEVICE.device_id}`],
  ["settings", "/settings"],
  ["new alarm", "/alarms/new"],
] as const)
  test(`${name}: text follows the browser's font size and stays whole`, async ({ page }) => {
    await open(page, path);
    for (const width of [320, 768, 1280]) {
      await page.setViewportSize({ width, height: 740 });
      for (const px of [12, 14, 16, 20, 24, 32]) {
        await setFontSize(page, px);
        const at = `${width} px wide, font size ${px} px`;
        expect(await fontSize(page, ".nav-label"), at).toBeCloseTo(
          (width > 600 ? 13 : 12) * (px / 16),
          1
        );
        expect(await cutOff(page), at).toEqual([]);
        const outside = await page.locator(".nav-link").evaluateAll((links) => {
          const header = document.querySelector(".app-header")!.getBoundingClientRect();
          return links.filter((l) => l.getBoundingClientRect().bottom > header.bottom).length;
        });
        expect(outside, `${at}: menu entries that leave the header`).toBe(0);
      }
    }
  });

test("text fields never go below 16 px, and grow", async ({ page }) => {
  await open(page, "/settings");
  const smallest = () =>
    page
      .locator("input:not([type=checkbox], [type=radio], [type=range]), select, textarea")
      .evaluateAll((els) =>
        Math.min(...els.map((el) => parseFloat(getComputedStyle(el).fontSize)))
      );
  for (const [px, field] of [
    [12, 16],
    [16, 16],
    [24, 24],
  ] as const) {
    await setFontSize(page, px);
    expect(await smallest(), `font size ${px} px`).toBe(field);
  }
});

test("the title and the artist keep their full line with large text", async ({ page }) => {
  await open(page, `/?device=${DEVICE.device_id}`);
  await setFontSize(page, 32);
  for (const [selector, lineHeight] of [
    [".np-track", 48],
    [".np-artist", 40],
  ] as const) {
    const box = await page.locator(selector).first().boundingBox();
    expect(box?.height, selector).toBe(lineHeight);
  }
});
