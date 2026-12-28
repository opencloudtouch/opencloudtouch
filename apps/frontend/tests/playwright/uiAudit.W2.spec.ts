/**
 * Layout of the play dialog that jsdom cannot show (UI audit, package W2, and finding F-01 of
 * docs/testing/RELEASE_3.0.0_FINDINGS.md). Mocked API, no server needed.
 *
 * Run: npm run test:pw
 */
import { expect, test, type Locator, type Page } from "@playwright/test";

const LOCALES = ["en", "de", "fr", "it", "es", "nl", "pt-BR", "ja", "pl", "sv"];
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

const problem = (status: number, code: string) => ({
  status,
  contentType: "application/problem+json",
  body: JSON.stringify({ type: "x", title: "x", status, detail: "x", code }),
});

type Answers = Record<string, { json?: unknown; status?: number; body?: string }>;

/** Opens the devices page with a mocked API; `answers` by the end of the path. */
async function open(page: Page, locale: string, answers: Answers = {}) {
  await page.route(/\/(api|health)(\/|$)/, (route) => {
    const path = new URL(route.request().url()).pathname;
    const own = Object.entries(answers).find(([end]) => path.endsWith(end));
    if (own) return route.fulfill(own[1]);
    if (path === "/api/devices") return route.fulfill({ json: { count: 1, devices: [DEVICE] } });
    if (path.endsWith("/now-playing"))
      return route.fulfill({ json: { source: "STANDBY", state: "STOP_STATE" } });
    if (path.endsWith("/volume"))
      return route.fulfill({ json: { actual: 20, target: 20, muted: false } });
    if (path === "/api/zones" || path.startsWith("/api/presets/"))
      return route.fulfill({ json: [] });
    if (path.startsWith("/api/events/"))
      return route.fulfill({ contentType: "text/event-stream", body: "retry: 60000\n\n" });
    return route.fulfill({ status: 404, json: { detail: "not mocked" } });
  });
  await page.addInitScript((lang) => localStorage.setItem("oct-lang", lang), locale);
  await page.goto(`/?device=${DEVICE.device_id}`);
}
const openPlayDialog = (page: Page) => page.locator(".dv-sec-acts .btn").first().click();

/** How far text and icons of a control leave its frame, and its size. */
const measure = (button: Locator) =>
  button.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(el);
    const parts = [
      ...range.getClientRects(),
      ...[...el.children].map((c) => c.getBoundingClientRect()),
    ];
    const over = parts.map((r) => Math.max(box.left - r.left, r.right - box.right));
    return { over: Math.max(...over), width: box.width, height: box.height, right: box.right };
  });

test.describe("F-01: the retry button of a failed start", () => {
  for (const locale of LOCALES)
    test(`keeps its content inside its frame (${locale})`, async ({ page }) => {
      await open(page, locale, { "/play": problem(502, "speaker_not_set_up") });
      await openPlayDialog(page);
      await page.locator('[data-test="manual-stream-mode"]').press("Space");
      await page.locator('[data-test="manual-stream-url"]').fill("http://radio.example/live");
      await page.locator(".rs-manual .btn-primary").click();
      const retry = page.locator(".rs-dock [role=alert] .btn");
      for (const width of [320, 360, 402, 600, 768]) {
        await page.setViewportSize({ width, height: 800 });
        const { over, ...box } = await measure(retry);
        expect(over, `${width}px: content past the frame`).toBeLessThanOrEqual(0);
        expect(Math.min(box.width, box.height), `${width}px: target`).toBeGreaterThanOrEqual(44);
        expect(box.right, `${width}px: inside the screen`).toBeLessThanOrEqual(width);
      }
    });
});
