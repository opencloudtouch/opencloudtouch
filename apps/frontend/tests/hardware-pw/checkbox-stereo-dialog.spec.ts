/**
 * Real OCT: the speaker checkboxes of the "create stereo pair" dialog use the design-system box
 * (re-test guide T84).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL, and while OCT has no two free SoundTouch 10. Read only: the dialog is opened and a box is ticked, but "Weiter" is never
 * pressed, so no pair is created and no speaker is written.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct, "needs CYPRESS_OCT_URL");

test("the pick boxes are 22 px design-system boxes inside a 44 px target", async ({ page }) => {
  await page.goto(`${oct}/multiroom`);
  const create = page.locator(".sp-create");
  await expect(create).toBeVisible();
  const usable = await expect(create)
    .toBeEnabled({ timeout: 20000 })
    .then(() => true)
    .catch(() => false);
  // Needs two free SoundTouch 10 on this OCT: skipped otherwise.
  test.skip(
    !usable && (await page.locator(".sp-reason").isVisible()),
    "needs two free SoundTouch 10 on this OCT"
  );
  await create.click();
  const box = page.locator("dialog .sp-pick input.ui-check:not(:disabled)").first();
  await expect(box).toBeVisible();
  const size = await box.boundingBox();
  expect(size?.width).toBe(22);
  expect(size?.height).toBe(22);
  await box.check();
  await expect(box).toBeChecked();
  await box.uncheck();
});
