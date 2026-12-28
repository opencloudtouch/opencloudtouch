/**
 * Real speaker: the restore wizard's backup choice shows what the USB stick holds as radio rows
 * with date and time, the newest preselected (re-test guide T79).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL, CYPRESS_HW_DEVICE_ID and CYPRESS_HW_RESTORE=1, and when the stick holds no
 * backup. The scan only reads the stick (the speaker is asked over SSH, nothing is written);
 * "Wiederherstellen" is never pressed, so no restore starts.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const enabled = process.env.CYPRESS_HW_RESTORE === "1";

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(
  !oct || !deviceId || !enabled,
  "needs CYPRESS_OCT_URL, CYPRESS_HW_DEVICE_ID and CYPRESS_HW_RESTORE=1"
);

test("the backups on the stick are rows with date and time, the newest is preselected", async ({
  page,
}) => {
  await page.goto(`${oct}/setup-wizard?deviceId=${deviceId}&mode=restore`);
  await page.locator("label.wz-radio", { hasText: "Aus Backup wiederherstellen" }).click();
  await page.getByRole("button", { name: "Weiter" }).click();

  const result = page.locator(".backup-scan__result");
  await expect(result.or(page.getByText(/Kein USB-Stick erkannt/))).toBeVisible({ timeout: 60000 });
  // Needs a USB stick with a backup in the speaker: skipped otherwise.
  test.skip(!(await result.isVisible()), "no USB stick with a backup in the speaker");

  const group = page.getByRole("radiogroup", { name: "Sicherung zum Wiederherstellen" });
  if (await group.isVisible()) {
    const rows = group.getByRole("radio");
    // the newest usable one is chosen and tagged
    const checked = group.getByRole("radio", { checked: true });
    await expect(checked).toHaveCount(1);
    await expect(group.locator("label.wz-radio").first()).toContainText("Neueste");
    for (const row of await group.locator("label.wz-radio").all()) {
      expect((await row.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(56);
    }
    expect(await rows.count()).toBeGreaterThan(1);
  } else {
    await expect(result).toContainText("Diese Sicherung wird verwendet");
  }
  // nothing started: still on the choice
  await expect(page.getByRole("button", { name: "Wiederherstellen" })).toBeVisible();
});
