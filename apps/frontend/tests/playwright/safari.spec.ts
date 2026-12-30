/**
 * What Safari does differently from Chromium and an ordinary test does not show: it gives a clicked
 * button no focus, names a failed request in other words, and is mostly used by touch. The tests
 * run in both browsers. Mocked API, no server needed.
 *
 * Run: npm run test:pw   (WebKit: PW_BROWSER=webkit npm run test:pw)
 */
import { expect, test, type Page } from "@playwright/test";

const speaker = (id: number, name: string) => ({
  id,
  device_id: `AABBCC00000${id}`,
  name,
  model: "SoundTouch 20",
  ip: `192.0.2.${id + 10}`,
  mac_address: `AABBCC00000${id}`,
  firmware_version: "27.0.6",
  setup_status: "configured",
});
const SPEAKERS = [speaker(0, "Wohnzimmer"), speaker(1, "Küche")];
const SERVER = { server_id: "n", name: "Nas", state: "ready", discovered: true, host: null };

/** Mocks the API and returns the volumes sent to the speaker; `fail`: these paths get no answer. */
async function open(page: Page, path: string, { devices = SPEAKERS, fail = [] as string[] } = {}) {
  const volumes: number[] = [];
  await page.route(/\/(api|health)(\/|$)/, (route) => {
    const request = route.request();
    const url = new URL(request.url()).pathname;
    const json = (body: unknown) => route.fulfill({ json: body });
    if (fail.some((end) => url.endsWith(end))) return route.abort("connectionrefused");
    if (url === "/api/devices") return json({ count: devices.length, devices });
    if (url.endsWith("/now-playing"))
      return json({ source: "INTERNET_RADIO", state: "PLAY_STATE", station_name: "Radio" });
    if (url.endsWith("/volume")) {
      const level = request.method() === "GET" ? 40 : request.postDataJSON().level;
      if (request.method() !== "GET") volumes.push(level);
      return json({ actual: level, target: level, muted: false });
    }
    if (url === "/api/dlna/native")
      return json({ servers: [SERVER], migration_failed: false, migration_reason: null });
    if (url === "/api/settings/manual-ips") return json({ ips: [] });
    if (url === "/api/zones" || url === "/api/dlna/search-settings") return json([]);
    if (url.startsWith("/api/presets/")) return json([]);
    if (url.startsWith("/api/events/"))
      return route.fulfill({ contentType: "text/event-stream", body: "retry: 60000\n\n" });
    return route.fulfill({ status: 404, json: { detail: "not mocked" } });
  });
  await page.addInitScript(() => localStorage.setItem("oct-lang", "en"));
  await page.goto(path);
  return volumes;
}

/**
 * Safari's rule for the mouse and for a tap: a button, link, checkbox or slider takes no focus; what
 * had it loses it, and the nearest other focusable element around the control gets it.
 */
const safariFocus = (page: Page) =>
  page.addInitScript(() => {
    addEventListener("mousedown", (event) => {
      const target = event.target as Element;
      const control = target.closest("button, a[href], summary, input:not([type=text]), label");
      if (!control || event.defaultPrevented) return;
      event.preventDefault();
      const around = control.parentElement?.closest<HTMLElement>("[tabindex]");
      if (around) around.focus({ preventScroll: true });
      else (document.activeElement as HTMLElement | null)?.blur();
    });
  });

const HOME = `/?device=${SPEAKERS[0]!.device_id}`;

test.describe("a clicked button has no focus", () => {
  test.beforeEach(({ page }) => safariFocus(page));

  test("a dialog returns the focus to the button that opened it", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 });
    await open(page, HOME);
    const opener = page.locator(".dv-sec-acts .btn").first();
    await opener.click();
    await expect(page.locator("dialog[open]")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await expect(opener).toBeFocused();
  });

  test("a confirmation returns the focus into the dialog behind it", async ({ page }) => {
    await open(page, HOME);
    await page.locator(".dv-sec-acts .btn").first().click();
    await page.locator('[data-test="dlna-mode"]').press("Space");
    const remove = page.getByRole("button", { name: "Remove Nas" });
    await remove.click();
    await expect(page.getByRole("alertdialog")).toBeVisible();
    await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(remove).toBeFocused();
  });

  test("Cancel closes the address dialog at the first click, also with a wrong entry", async ({
    page,
  }) => {
    await open(page, "/welcome", { devices: [] });
    await page.locator(".es-help summary").click();
    await page.locator('[data-test="manual-add-button"]').click();
    await page.locator('[data-test="ip-textarea"]').fill("living room");
    // pressed and released by hand: the layout must not move in between
    const cancel = (await page.locator('[data-test="cancel-button"]').boundingBox())!;
    await page.mouse.move(cancel.x + cancel.width / 2, cancel.y + 3);
    await page.mouse.down();
    await page.waitForTimeout(100);
    await page.mouse.up();
    await expect(page.locator("dialog[open]")).toHaveCount(0);
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true });

  /** A horizontal finger move as the browser reports it; WebKit has no way to send real ones. */
  const swipe = (page: Page, selector: string, dx: number) =>
    page.locator(selector).evaluate(async (el, distance) => {
      const box = el.getBoundingClientRect();
      const from = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      const send = (type: string, x: number) =>
        el.dispatchEvent(
          new PointerEvent(type, {
            pointerId: 7,
            pointerType: "touch",
            isPrimary: true,
            bubbles: true,
            cancelable: true,
            buttons: type === "pointerup" ? 0 : 1,
            clientX: x,
            clientY: from.y,
          })
        );
      const frame = () => new Promise((done) => requestAnimationFrame(done));
      send("pointerdown", from.x);
      for (let step = 1; step <= 10; step++) {
        send("pointermove", from.x + (distance * step) / 10);
        await frame();
      }
      send("pointerup", from.x + distance);
    }, dx);

  test("a tap on the volume track sets the volume", async ({ page }) => {
    const volumes = await open(page, HOME);
    const track = page.locator(".vs-track");
    await track.scrollIntoViewIfNeeded();
    const box = (await track.boundingBox())!;
    await page.touchscreen.tap(box.x + box.width * 0.8, box.y + box.height / 2);
    await expect.poll(() => volumes.at(-1)).toBeGreaterThan(70);
    expect(volumes.at(-1)).toBeLessThan(90);
  });

  test("a swipe shows the next speaker", async ({ page }) => {
    await open(page, HOME);
    await expect(page.locator('[data-test="device-name"]')).toHaveText("Wohnzimmer");
    await swipe(page, ".ds-card-shell .rp-card-head", -220);
    await expect(page.locator('[data-test="device-name"]').last()).toHaveText("Küche");
  });

  test("the language list and the speaker menu open and close by tap", async ({ page }) => {
    await safariFocus(page);
    await open(page, HOME);
    const language = page.locator(".lang-selector");
    await language.tap();
    await expect(page.getByRole("option", { name: "Deutsch" })).toBeInViewport();
    await language.tap();
    await expect(page.getByRole("listbox")).toHaveCount(0);
    const gear = page.locator('[data-test="gear-button"]');
    await gear.tap();
    await expect(page.locator('[data-test="gear-menu"]')).toBeInViewport({ ratio: 1 });
    await page.locator("h1").first().tap();
    await expect(page.locator('[data-test="gear-menu"]')).toHaveCount(0);
  });

  test("a short and a long list of the play dialog have the same margins", async ({ page }) => {
    await open(page, HOME);
    await page.locator(".dv-sec-acts .btn").first().click();
    await page.locator('[data-test="dlna-mode"]').press("Space");
    await expect(page.locator(".dsl-row")).toHaveCount(1);
    const margins = () =>
      page.locator(".rs-scroll").evaluate((el) => {
        const row = el.querySelector(".dsl-row")!.getBoundingClientRect();
        const area = el.getBoundingClientRect();
        return { left: row.left - area.left, right: area.right - row.right };
      });
    expect(await margins()).toEqual({ left: 20, right: 20 });
    const overflow = await page.locator(".rs-scroll").evaluate((el) => {
      const row = el.querySelector(".dsl-row")!;
      for (let i = 0; i < 12; i++) row.after(row.cloneNode(true));
      return el.scrollHeight - el.clientHeight;
    });
    expect(overflow).toBeGreaterThan(0);
    expect(await margins()).toEqual({ left: 20, right: 20 });
  });

  test("the page can be zoomed with two fingers and fills the screen (UA-006)", async ({
    page,
  }) => {
    await open(page, HOME);
    await expect(page.locator(".vs-track")).toBeVisible();
    const { viewport, blocked, height } = await page.evaluate(() => ({
      viewport: document.querySelector<HTMLMetaElement>("meta[name=viewport]")!.content,
      blocked: [...document.querySelectorAll("*")]
        .filter((el) => {
          const action = getComputedStyle(el).touchAction;
          return action !== "auto" && action !== "manipulation" && !action.includes("pinch-zoom");
        })
        .map((el) => el.className),
      height: document.querySelector(".app")!.getBoundingClientRect().height - innerHeight,
    }));
    expect(viewport).not.toMatch(/user-scalable|maximum-scale/);
    expect(blocked).toEqual([]);
    expect(height).toBe(0);
  });
});

test("a failed request is explained in words, not in those of the browser", async ({ page }) => {
  await open(page, "/settings", {
    fail: ["/api/settings/manual-ips", "/search-settings", "/play"],
  });
  await expect(page.getByRole("button", { name: /try again|retry/i }).first()).toBeVisible();
  await page.goto(HOME);
  await page.locator(".dv-sec-acts .btn").first().click();
  await page.locator('[data-test="manual-stream-mode"]').press("Space");
  await page.locator('[data-test="manual-stream-url"]').fill("http://radio.example/live");
  await page.locator(".rs-manual .btn-primary").click();
  await expect(page.locator(".rs-dock [role=alert]")).toBeVisible();
  expect(await page.locator("body").innerText()).not.toMatch(/load failed|failed to fetch/i);
});

test("a long card title stays in its card without hyphenation", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await open(page, "/about");
  await expect(page.locator("h1")).toBeVisible();
  const over = await page.locator("main").evaluate((main) => {
    main.innerHTML = `<div class="ss" lang="de"><section class="ui-card ss-card">
      <h2 class="ui-h2 ss-card-title" style="font-size: 40px; hyphens: none">
        <span class="ss-card-icon"><svg width="22" height="22"></svg></span>Lautsprecher</h2>
      </section></div>`;
    const range = document.createRange();
    range.selectNodeContents(main.querySelector("h2")!);
    return (
      range.getBoundingClientRect().right - main.querySelector("h2")!.getBoundingClientRect().right
    );
  });
  expect(over).toBeLessThanOrEqual(1);
});
