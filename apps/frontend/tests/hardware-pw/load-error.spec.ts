/**
 * Real OCT: a failed load shows one sentence with an icon and "Erneut versuchen", never an empty
 * list or raw error text (re-test guide T73).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL. Read only: the browser fails the requests of each list until Retry, nothing on OCT or
 * a speaker is written; the retry reads the real data.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct, "needs CYPRESS_OCT_URL");

const PAGES = [
  { path: "/alarms", api: "**/api/alarms", sentence: "Die Wecker konnten nicht geladen werden." },
  {
    path: "/diagnostics",
    api: "**/api/diagnostics",
    sentence: "Die Diagnose konnte nicht geladen werden.",
  },
];

for (const { path, api, sentence } of PAGES) {
  test(`${path}: a failed load names what failed and Retry reloads`, async ({ page }) => {
    let failing = true;
    await page.route(api, (route) => {
      if (!failing) return route.continue();
      return route.fulfill({ status: 500, body: "internal secret detail" });
    });
    await page.goto(`${oct}${path}`);
    const alert = page.getByRole("alert").filter({ hasText: sentence });
    await expect(alert).toBeVisible();
    await expect(page.getByText("internal secret detail")).toHaveCount(0);
    failing = false;
    await alert.getByRole("button", { name: "Erneut versuchen" }).click();
    await expect(alert).toHaveCount(0);
  });
}
