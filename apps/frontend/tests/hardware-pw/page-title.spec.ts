/**
 * Real OCT: every page names itself in the browser tab (re-test guide T59, WCAG 2.4.2).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL. Read-only: it only opens pages and changes nothing on OCT or the speaker.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct, "needs CYPRESS_OCT_URL");

const PAGES: [string, string][] = [
  ["/", "Geräte – OpenCloudTouch"],
  ["/multiroom", "Multi-Room Zonen – OpenCloudTouch"],
  ["/alarms", "Wecker – OpenCloudTouch"],
  ["/settings", "Einstellungen – OpenCloudTouch"],
  ["/diagnostics", "Diagnose – OpenCloudTouch"],
  ["/recovery/emergency", "Notfall-Wiederherstellung – OpenCloudTouch"],
  ["/recovery/backups", "Sicherungen auf dem OCT-Server – OpenCloudTouch"],
  ["/about", "Info – OpenCloudTouch"],
  ["/licenses", "Open-Source Lizenzen – OpenCloudTouch"],
  ["/does-not-exist", "Seite nicht gefunden – OpenCloudTouch"],
];

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("oct-lang", "de"));
});

for (const [path, title] of PAGES) {
  test(`${path} has the title "${title}"`, async ({ page }) => {
    await page.goto(`${oct}${path}`);
    await expect(page).toHaveTitle(title, { timeout: 15_000 });
  });
}

test("the title follows navigation inside the app", async ({ page }) => {
  await page.goto(`${oct}/`);
  await expect(page).toHaveTitle("Geräte – OpenCloudTouch", { timeout: 15_000 });
  await page.getByRole("link", { name: "Wecker" }).first().click();
  await expect(page).toHaveTitle("Wecker – OpenCloudTouch");
});
