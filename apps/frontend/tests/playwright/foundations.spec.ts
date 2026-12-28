/**
 * Behaviour of the shared components that jsdom cannot show: the browser's own Escape and focus
 * handling, touch scrolling and layout. Mocked API, no server needed.
 *
 * Run: npm run test:pw
 */
import { expect, test, type Page } from "@playwright/test";

const DEVICE = {
  id: 1,
  device_id: "AABBCC000000",
  name: "Wohnzimmer",
  model: "SoundTouch 20",
  ip: "192.0.2.10",
  mac_address: "AABBCC000000",
  firmware_version: "27.0.6",
  setup_status: "configured",
};

/** Mocks the API and returns the volumes that were sent to the speaker. */
async function mockApi(page: Page) {
  const volumes: number[] = [];
  await page.route(/\/(api|health)(\/|$)/, (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const json = (body: unknown) => route.fulfill({ json: body });
    if (path === "/api/devices") return json({ count: 1, devices: [DEVICE] });
    if (path.endsWith("/now-playing"))
      return json({ source: "INTERNET_RADIO", state: "PLAY_STATE", station_name: "Radio" });
    if (path.endsWith("/volume")) {
      const level = request.method() === "GET" ? 40 : request.postDataJSON().level;
      if (request.method() !== "GET") volumes.push(level);
      return json({ actual: level, target: level, muted: false });
    }
    if (path === "/api/zones") return json([]);
    if (path.startsWith("/api/presets/")) return json([]);
    if (path.startsWith("/api/events/"))
      return route.fulfill({ contentType: "text/event-stream", body: "retry: 60000\n\n" });
    return route.fulfill({ status: 404, json: { detail: "not mocked" } });
  });
  await page.addInitScript(() => localStorage.setItem("oct-lang", "en"));
  return volumes;
}

test("one Escape closes only the confirmation, not the dialog behind it (UA-050)", async ({
  page,
}) => {
  await mockApi(page);
  await page.route("**/api/presets/set", (route) =>
    route.fulfill({ status: 500, json: { detail: "boom" } })
  );
  await page.goto(`/?device=${DEVICE.device_id}`);
  await page.getByTestId("preset-empty-1").click();
  await page.locator('[data-test="manual-stream-mode"]').press("Space");
  await page.locator('[data-test="manual-stream-url"]').fill("http://radio.example/stream");
  await page.locator('[data-test="manual-station-name"]').fill("Radio");
  await page.locator(".rs-submit").click();
  const confirmation = page.getByRole("alertdialog");
  await expect(confirmation).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(confirmation).toHaveCount(0);
  await expect(page.getByRole("dialog")).toBeVisible();
  // the focus stays in the dialog that is left
  expect(await page.evaluate(() => !!document.activeElement?.closest("dialog"))).toBe(true);

  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("Tab leaves the language list and closes it (UA-047)", async ({ page }) => {
  await mockApi(page);
  await page.goto("/about");
  const button = page.locator(".lang-selector");
  await button.focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("option", { name: "English" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(button).not.toBeFocused();
  expect(await page.evaluate(() => document.activeElement?.closest("main") !== null)).toBe(true);
});

test("Space opens the name for editing without erasing it (UA-046)", async ({ page }) => {
  await mockApi(page);
  await page.goto(`/?device=${DEVICE.device_id}`);
  await page.locator('[data-test="device-name"]').focus();
  await page.keyboard.press("Space");
  const input = page.locator('[data-test="device-name-input"]');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("Wohnzimmer");
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-test="device-name"]')).toBeFocused();
});

test("the volume slider is one native slider with steps of 1 and 10 (UA-041)", async ({ page }) => {
  const volumes = await mockApi(page);
  await page.goto(`/?device=${DEVICE.device_id}`);
  const slider = page.getByRole("slider");
  await expect(slider).toHaveValue("40");
  await slider.focus();
  await page.keyboard.press("ArrowRight");
  await expect(slider).toHaveValue("41");
  await page.keyboard.press("PageUp");
  await expect(slider).toHaveValue("51");
  await expect.poll(() => volumes.at(-1)).toBe(51);
});

test("the light text of a page keeps within 75 characters per line on a desktop (UA-052)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await mockApi(page);
  await page.goto("/about");
  const width = await page.evaluate(() => {
    const host = document.querySelector("main")!.appendChild(document.createElement("div"));
    host.innerHTML = `<div class="wz-status"><div class="wz-status-body"><span class="wz-status-text">
      ${"word ".repeat(200)}</span></div></div>`;
    const text = host.querySelector(".wz-status-text")!;
    const probe = text.appendChild(document.createElement("i"));
    probe.style.cssText = "display:inline-block;width:75ch";
    return text.getBoundingClientRect().width / probe.getBoundingClientRect().width;
  });
  expect(width).toBeLessThanOrEqual(1);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });

  test("the wizard card is 288 px wide and nothing scrolls sideways (UA-043)", async ({ page }) => {
    await mockApi(page);
    await page.goto(`/setup-wizard?deviceId=${DEVICE.device_id}&step=5`);
    const card = page.locator(".wizard-step");
    await expect(card).toBeVisible();
    expect((await card.boundingBox())!.width).toBeCloseTo(288, 1);
    // the step slides in from the side
    await expect
      .poll(() => page.locator(".app-main").evaluate((main) => main.scrollWidth - main.clientWidth))
      .toBe(0);
  });

  test("scrolling that starts on the volume slider scrolls the page and changes nothing (UA-008)", async ({
    page,
  }) => {
    const volumes = await mockApi(page);
    await page.goto(`/?device=${DEVICE.device_id}`);
    const track = page.locator(".vs-track");
    await track.scrollIntoViewIfNeeded();
    const box = (await track.boundingBox())!;
    const main = page.locator(".app-main");
    const before = await main.evaluate((el) => el.scrollTop);
    const cdp = await page.context().newCDPSession(page);
    const x = Math.round(box.x + box.width * 0.8);
    const y = Math.round(box.y + box.height / 2);
    const touch = (type: string, points: object[]) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points } as never);
    const direction = y > 320 ? -1 : 1;
    await touch("touchStart", [{ x, y }]);
    for (let step = 1; step <= 12; step++) {
      await touch("touchMove", [{ x, y: y + direction * step * 10 }]);
    }
    await touch("touchEnd", []);
    await expect.poll(() => main.evaluate((el) => el.scrollTop)).not.toBe(before);
    expect(volumes).toEqual([]);
    await expect(page.locator(".vs-value")).toHaveText("40");

    await page.touchscreen.tap(x, (await track.boundingBox())!.y + 22);
    await expect.poll(() => volumes.length).toBeGreaterThan(0);
    expect(volumes.at(-1)).toBeGreaterThan(70);
  });
});
