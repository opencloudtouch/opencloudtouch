/**
 * Real OCT: a lost live connection is announced and rebuilt (re-test guide T54).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL. The browser blocks the event stream (the page cannot reach it), expects the
 * notice, then after about 10 s without a connection the "Jetzt verbinden" button; the stream is
 * released and the button brings the page back.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct, "needs CYPRESS_OCT_URL");

test("a blocked event stream shows the notice, then the button, and recovers", async ({ page }) => {
  let blocked = false;
  await page.route("**/api/events/device-stream*", (route) =>
    blocked ? route.abort() : route.continue()
  );
  await page.goto(`${oct}/`);
  await expect(page.getByTestId("connection-banner")).toHaveCount(0);

  blocked = true;
  await page.reload();
  const banner = page.getByTestId("connection-banner");
  await expect(banner).toContainText("Verbindung zu OCT unterbrochen", { timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Jetzt verbinden" })).toHaveCount(0);

  await expect(page.getByRole("button", { name: "Jetzt verbinden" })).toBeVisible({
    timeout: 30_000,
  });

  blocked = false;
  await page.getByRole("button", { name: "Jetzt verbinden" }).click();
  await expect(banner).toHaveCount(0, { timeout: 15_000 });
});

test("a browser without network shows the offline notice and recovers by itself", async ({
  page,
  context,
}) => {
  await page.goto(`${oct}/`);
  const banner = page.getByTestId("connection-banner");
  await expect(banner).toHaveCount(0);

  await context.setOffline(true);
  await expect(banner).toContainText("offline", { timeout: 5000 });

  await context.setOffline(false);
  await expect(banner).toHaveCount(0, { timeout: 10_000 });
});
