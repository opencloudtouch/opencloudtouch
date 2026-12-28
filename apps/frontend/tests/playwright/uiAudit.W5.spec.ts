/**
 * Layout of settings, welcome, About, diagnostics and the recovery pages that jsdom cannot show
 * (UI audit, package W5). Mocked API, no server needed.
 *
 * Run: npm run test:pw
 */
import { expect, test, type Page } from "@playwright/test";

const LONG_NAME = "Lautsprecher im Schlafzimmer der Großeltern oben links";
const SPEAKER = {
  id: 1,
  device_id: "AABBCC000000",
  name: LONG_NAME,
  model: "SoundTouch 20",
  ip: "192.0.2.10",
  mac_address: "AABBCC000000",
  firmware_version: "27.0.6",
  setup_status: "configured",
};
const SERVER = {
  server_id: "nas",
  name: "Synology DiskStation Medienserver im Keller",
  host: "192.0.2.20",
  state: "ok",
  enabled: true,
  hidden: false,
  user_choice: null,
  probed_at: "2026-12-01T10:00:00Z",
  failed_at: null,
  error_code: null,
  timeout_seconds: 3,
};
const DIAGNOSTICS = {
  server: {
    version: "3.0.0",
    python_version: "3.11.9",
    platform: "Linux",
    discovery_enabled: true,
    mock_mode: false,
    log_level: "INFO",
    manual_device_ips: 0,
    timestamp: "2026-12-01T10:00:00Z",
  },
  devices: [{ ...SPEAKER, last_seen: "2026-12-01T10:00:00Z", ssh_permanent: true }],
  db_stats: { devices: 1, presets: 6 },
};
const BACKUPS = [1, 2].map((n) => ({
  id: `b${n}`,
  created_at: `2026-12-0${n}T12:00:00Z`,
  size: 46592,
  sha256: "a".repeat(64),
  file_count: 33,
}));

async function open(page: Page, path: string, { speakers = [SPEAKER], locale = "de" } = {}) {
  await page.route(/\/(api|health)(\/|$|\?)/, (route) => {
    const url = new URL(route.request().url()).pathname;
    const json = (body: unknown) => route.fulfill({ json: body });
    if (url === "/api/devices") return json({ count: speakers.length, devices: speakers });
    if (url === "/api/dlna/search-settings") return json([SERVER]);
    if (url === "/api/logs/level") return json({ level: "INFO" });
    if (url === "/api/settings/manual-ips") return json({ ips: [] });
    if (url === "/api/diagnostics") return json(DIAGNOSTICS);
    if (url.endsWith("/backups")) return json(BACKUPS);
    if (url.startsWith("/api/events/"))
      return route.fulfill({ contentType: "text/event-stream", body: "retry: 60000\n\n" });
    return route.fulfill({ status: 404, json: { detail: "not mocked" } });
  });
  await page.addInitScript((lang) => localStorage.setItem("oct-lang", lang), locale);
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

const sidewaysScroll = (page: Page) =>
  page.locator(".app-main").evaluate((main) => main.scrollWidth - main.clientWidth);

test("links under the diagnostics and recovery titles look and measure like links (UA-049)", async ({
  page,
}) => {
  for (const path of ["/diagnostics", "/recovery/emergency", "/recovery/backups"]) {
    await open(page, path);
    const links = page.locator('main a[href^="/recovery/"]');
    await expect(links.first()).toBeVisible();
    for (const link of await links.all()) {
      await expect(link).toHaveCSS("text-decoration-line", "underline");
      expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
  }
});

test("running text stays within 75 characters per line on a desktop (UA-052)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const path of ["/recovery/emergency", "/recovery/backups", "/settings", "/licenses"]) {
    await open(page, path);
    const tooWide = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("main p, main li, main .wz-status-text")]
        .filter((el) => el.childElementCount === 0 && el.textContent!.length > 75)
        .filter((el) => {
          const probe = el.appendChild(document.createElement("i"));
          probe.style.cssText = "position:absolute;width:75ch";
          const limit = probe.getBoundingClientRect().width;
          probe.remove();
          return el.getBoundingClientRect().width > limit;
        })
        .map((el) => el.textContent)
    );
    expect(tooWide, path).toEqual([]);
  }
});

for (const locale of ["de", "pt-BR", "fr"]) {
  test(`a switch row keeps its text readable at 320 px in ${locale}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    await open(page, "/settings", { locale });
    const label = page.locator(".ms-row .ui-setting-text").first();
    await expect(label).toBeVisible();
    // it was squeezed to 56 px next to the switch
    expect((await label.boundingBox())!.width).toBeGreaterThan(200);
    expect(await sidewaysScroll(page)).toBe(0);
  });
}

test("a library name is not split next to its version (1024 px, two columns)", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await open(page, "/licenses");
  const name = page
    .getByRole("link", { name: /^libsoundtouch/ })
    .locator("span")
    .first();
  const lines = await name.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
  });
  expect(lines).toBe(1);
});

test("the buttons of a backup stay on a narrow phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await open(page, "/recovery/backups");
  const buttons = page.locator(".bk-actions .btn");
  await expect(buttons).toHaveCount(4);
  for (const button of await buttons.all()) {
    const box = (await button.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(320);
  }
  expect(await sidewaysScroll(page)).toBe(0);
});

test("the address dialog scrolls as a whole on a low screen", async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 320 });
  await open(page, "/welcome", { speakers: [] });
  await page.locator('[data-test="add-ip-button"]').click();
  const panel = page.locator(".dlg-panel");
  await expect(panel).toBeVisible();
  // the text is not a strip between head and buttons
  const body = page.locator(".dlg-body");
  expect(await body.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  await page.locator('[data-test="save-button"]').scrollIntoViewIfNeeded();
  await expect(page.locator('[data-test="save-button"]')).toBeInViewport({ ratio: 1 });
});

test("the title is visible on a phone while the log level loads (UA-186)", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.route("**/api/logs/level", () => {});
  await open(page, "/settings");
  await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
});

test("states stay visible in forced colours", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await open(page, "/settings");
  await expect(page.locator(".ms-row .ui-switch-track").first()).toHaveCSS("border-style", "solid");
  await open(page, "/diagnostics");
  const color = (css: string) =>
    page.evaluate((value) => {
      const probe = document.body.appendChild(document.createElement("i"));
      probe.style.color = value;
      const result = getComputedStyle(probe).color;
      probe.remove();
      return result;
    }, css);
  await expect(page.locator(".dg-links a").first()).toHaveCSS("color", await color("LinkText"));
});

test("the wheel never scrolls a page away into empty space", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 600 });
  for (const path of ["/licenses", "/settings", "/diagnostics", "/about"]) {
    await open(page, path);
    await expect(page.locator("main .visually-hidden").first()).toBeAttached();
    await page.mouse.move(180, 400);
    for (let i = 0; i < 10; i++) await page.mouse.wheel(0, 1500);
    await expect
      .poll(() => page.locator(".app-main").evaluate((el) => el.scrollTop), path)
      .toBeGreaterThan(0);
    const html = await page.evaluate(() => {
      const root = document.documentElement;
      return { scrolled: root.scrollTop, beyond: root.scrollHeight - root.clientHeight };
    });
    expect(html, path).toEqual({ scrolled: 0, beyond: 0 });
    await expect(page.locator(".app-header")).toBeInViewport({ ratio: 1 });
  }
});

test("a long Retry goes below the message of a toast at 320 px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await open(page, "/about", { locale: "nl" });
  await page.evaluate(() => {
    const host = document.body.appendChild(document.createElement("div"));
    host.innerHTML = `<div class="toast toast-error toast--act">
      <div class="toast-icon"><svg width="22" height="22"></svg></div>
      <div class="toast-content"><p class="toast-message">De speaker antwoordt niet. Controleer of hij aan staat.</p></div>
      <button class="toast-action">Opnieuw proberen</button>
      <button class="toast-close"><svg width="18" height="18"></svg></button></div>`;
  });
  const text = (await page.locator(".toast-message").boundingBox())!;
  expect(text.width).toBeGreaterThanOrEqual(190); // it was 23 px
  const toast = (await page.locator(".toast").boundingBox())!;
  for (const button of await page.locator(".toast button").all()) {
    const box = (await button.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(toast.x + toast.width);
    expect(box.y + box.height).toBeLessThanOrEqual(toast.y + toast.height + 1);
  }
});
