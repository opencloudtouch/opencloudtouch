/// <reference types="node" />
/**
 * Real hardware: after "Wiederherstellen" the backups page shows the restart wait in steps and
 * says "<Name> ist wieder da" only after the speaker was gone and answers again (re-test guide T89).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in because it WRITES the
 * speaker and restarts it: skips without CYPRESS_OCT_URL, CYPRESS_HW_DEVICE_ID and
 * CYPRESS_HW_RESTORE=1, and when the speaker has no backup (create one first). Restores the newest
 * backup of the approved test speaker only.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(
  !oct || !deviceId || process.env.CYPRESS_HW_RESTORE !== "1",
  "needs CYPRESS_OCT_URL, CYPRESS_HW_DEVICE_ID and CYPRESS_HW_RESTORE=1 (restarts the speaker)"
);
test.setTimeout(6 * 60000);

test("the restore wait shows its steps and reports the speaker only after the restart", async ({
  page,
}) => {
  await page.goto(`${oct}/recovery/backups`);
  const card = page.locator(`section[aria-labelledby="bk-${deviceId}"]`);
  const rows = card.getByTestId("backup-row");
  await expect(card).toBeVisible({ timeout: 20000 });
  // Needs a server backup of this speaker: skipped otherwise.
  test.skip((await rows.count()) === 0, "no backup of this speaker yet");

  await rows.first().getByTestId("backup-restore").click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Wiederherstellen" }).click();

  const waiting = card.getByTestId("backup-restart");
  await expect(waiting).toContainText("Sicherung wurde zurückgeschrieben", { timeout: 120000 });
  // Not reported before the observed restart
  await expect(card.getByTestId("backup-status")).toHaveCount(0);
  await expect(card.getByTestId("backup-status")).toContainText("ist wieder da", {
    timeout: 5 * 60000,
  });
});
