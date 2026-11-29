/**
 * In Windows high-contrast (forced colors) the browser drops box-shadows and author colours, so the
 * shuffle/repeat on-state must come from system colours (Highlight) and the dot, not from the ring.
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

async function mockApi(page: Page) {
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (body: unknown) => route.fulfill({ json: body });
    if (path === "/api/devices") return json({ count: 1, devices: [DEVICE] });
    if (path.endsWith("/now-playing"))
      return json({
        source: "STORED_MUSIC",
        state: "PLAY_STATE",
        track: "Song",
        shuffle_setting: "SHUFFLE_ON",
        repeat_setting: "REPEAT_ALL",
      });
    if (path.endsWith("/volume")) return json({ actual: 40, target: 40, muted: false });
    if (path.startsWith("/api/presets/") || path === "/api/zones") return json([]);
    if (path.startsWith("/api/events/"))
      return route.fulfill({ contentType: "text/event-stream", body: "retry: 60000\n\n" });
    return route.fulfill({ status: 404, json: { detail: "not mocked" } });
  });
}

test("shuffle and repeat show their on-state with system colours in forced-colors mode", async ({
  page,
}) => {
  await mockApi(page);
  await page.emulateMedia({ forcedColors: "active" });
  await page.addInitScript(() => localStorage.setItem("oct-lang", "de"));
  await page.goto(`/?device=${DEVICE_ID}`);

  expect(await page.evaluate(() => matchMedia("(forced-colors: active)").matches)).toBe(true);
  const shuffle = page.locator('[data-test="dv-SHUFFLE"]');
  const repeat = page.locator('[data-test="dv-REPEAT"]');
  await expect(shuffle).toHaveAttribute("aria-pressed", "true");
  await expect(repeat).toHaveClass(/tp-key--on/);

  const style = (selector: string) =>
    page.locator(selector).evaluate((el) => {
      const s = getComputedStyle(el);
      return {
        bg: s.backgroundColor,
        shadow: s.boxShadow,
        dot: getComputedStyle(el, "::after").content,
      };
    });
  const highlight = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement("div"));
    probe.style.backgroundColor = "Highlight";
    const value = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return value;
  });
  const off = await style('[data-test="dv-PREV_TRACK"]');
  for (const key of ["dv-SHUFFLE", "dv-REPEAT"]) {
    // The key fades into its on-state: wait for the end of the transition.
    await expect.poll(async () => (await style(`[data-test="${key}"]`)).bg).toBe(highlight);
    const on = await style(`[data-test="${key}"]`);
    expect(on.bg, `${key} differs from an off-key`).not.toBe(off.bg);
    expect(on.shadow, `${key} does not rely on the ring`).toBe("none");
    expect(on.dot, `${key} keeps the dot`).toBe('""');
  }
});
