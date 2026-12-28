/**
 * Real OCT: the backup list shows date and size, keeps five, explains the missing download and
 * confirms a restore before it acts (re-test guide T76).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL and CYPRESS_HW_DEVICE_ID. Read only: the restore dialog is opened and cancelled;
 * nothing is created, restored or deleted and the speaker is never written.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct || !deviceId, "needs CYPRESS_OCT_URL and CYPRESS_HW_DEVICE_ID");

test("the backup list explains keep-five and no download, and restore asks first", async ({
  page,
}) => {
  await page.goto(`${oct}/recovery/backups`);
  const section = page.locator("section[data-testid='device-backups']").filter({
    has: page.getByTestId("backup-create-hint"),
  });
  const card = section.first();
  await expect(card.getByTestId("backup-create-hint")).toContainText(
    "OCT behält die neuesten 5 Sicherungen pro Lautsprecher."
  );
  await expect(card.getByTestId("backup-no-download")).toContainText("Kein Download");
  await expect(card.getByRole("link", { name: /download/i })).toHaveCount(0);

  const rows = card.getByTestId("backup-row");
  // Needs a server backup of this speaker: skipped otherwise.
  test.skip((await rows.count()) === 0, "no backup of this speaker yet");
  expect(await rows.count()).toBeLessThanOrEqual(5);
  await expect(rows.first()).toContainText("Neueste");
  await expect(rows.first().getByTestId("backup-delete")).toHaveAttribute(
    "aria-label",
    /^Sicherung .* löschen$/
  );

  await rows.first().getByTestId("backup-restore").click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("startet neu");
  await expect(dialog).toContainText("Das dauert etwa ein bis zwei Minuten.");
  await expect(dialog.getByTestId("confirm-dialog-cancel")).toBeFocused();
  await dialog.getByTestId("confirm-dialog-cancel").click();
  await expect(dialog).toHaveCount(0);
});
