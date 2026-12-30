/**
 * Real OCT: the wizard frame (progress strip, radio rows for the restore type, Back locked with a
 * reason) as the designer drew it (re-test guide T78).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL and CYPRESS_HW_DEVICE_ID. Read only: the restore type step is looked at and the
 * radio choice is changed, but "Weiter" is never pressed, so no restore starts and the speaker is
 * never written.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct || !deviceId, "needs CYPRESS_OCT_URL and CYPRESS_HW_DEVICE_ID");

test("the restore type is a radio choice under a progress strip, and nothing starts by itself", async ({
  page,
}) => {
  await page.goto(`${oct}/setup-wizard?deviceId=${deviceId}&mode=restore`);

  const progress = page.getByRole("progressbar", { name: "Wiederherstellungs-Assistent" });
  await expect(progress).toHaveAttribute("aria-valuetext", "Schritt 1 von 5: Auswahl");
  const group = page.getByRole("radiogroup");
  const rows = group.locator("label.wz-radio");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("Saubere Wiederherstellung");
  await expect(group.getByRole("radio").nth(0)).toBeChecked();
  for (const i of [0, 1]) {
    const box = await rows.nth(i).boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(56);
  }

  await rows.nth(1).click();
  await expect(group.getByRole("radio").nth(1)).toBeChecked();
  await expect(group.getByRole("radio").nth(0)).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Weiter" })).toBeEnabled();
  // still on step 1: choosing started nothing
  await expect(progress).toHaveAttribute("aria-valuenow", "1");
});
