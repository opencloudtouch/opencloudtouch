/**
 * Real OCT: the speaker checkboxes of the multiroom page use the design-system box
 * (re-test guide T85).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL. Read only: a box is ticked and unticked, no zone is created and no speaker is
 * written.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct, "needs CYPRESS_OCT_URL");

test("the device boxes are 22 px design-system boxes", async ({ page }) => {
  await page.goto(`${oct}/multiroom`);
  const box = page.locator("input.ui-check.mr-dev-check:not(:disabled)").first();
  await expect(box).toBeVisible();
  const size = await box.boundingBox();
  expect(size?.width).toBe(22);
  expect(size?.height).toBe(22);
  await box.check();
  await expect(box).toBeChecked();
  await box.uncheck();
  await expect(box).not.toBeChecked();
});
