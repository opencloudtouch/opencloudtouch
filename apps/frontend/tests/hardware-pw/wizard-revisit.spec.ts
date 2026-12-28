/**
 * Real speaker: a finished wizard step shows its result when the user goes back, the repeat is a
 * second-choice button in a quiet panel, and Back is locked with a reason while the action runs
 * (re-test guide T80).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL, CYPRESS_HW_DEVICE_ID, CYPRESS_HW_WIZARD=1 and OCT_HW_SPEAKER_IP. It writes: the
 * backup step copies the speaker's files onto the USB stick in it (over SSH). Nothing else is
 * changed; the wizard is left before the configuration step. Needs the maintainer's named device
 * approval.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const enabled = process.env.CYPRESS_HW_WIZARD === "1" && !!process.env.OCT_HW_SPEAKER_IP;

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(
  !oct || !deviceId || !enabled,
  "needs CYPRESS_OCT_URL, CYPRESS_HW_DEVICE_ID, CYPRESS_HW_WIZARD=1 and OCT_HW_SPEAKER_IP"
);
test.setTimeout(10 * 60000);

test("the backup step keeps its result on Back and offers a repeat as second choice", async ({
  page,
}) => {
  await page.goto(`${oct}/setup-wizard?deviceId=${deviceId}&step=4`);
  await expect(page.getByRole("heading", { name: "Backup erstellen", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Backup erstellen" }).click();
  // while it runs: one spinner line, Back and Next locked, and the reason beside them
  const back = page.getByRole("button", { name: "Zurück" });
  await expect(back).toBeDisabled();
  await expect(page.getByText("Zurück ist möglich, sobald der Schritt fertig ist.")).toBeVisible();

  await expect(page.getByText("Backup erstellt", { exact: true })).toBeVisible({
    timeout: 5 * 60000,
  });
  const again = page.getByRole("button", { name: "Weiteres Backup erstellen" });
  await expect(again).toBeVisible();
  await expect(page.locator(".wz-repeat").filter({ has: again })).toBeVisible();
  await expect(back).toBeEnabled();

  // Back and forward again: the result is still there and nothing runs again
  await back.click();
  // The SSH step asks again because the test entered the wizard behind it
  await page.getByRole("button", { name: "Jetzt prüfen" }).click();
  await expect(page.getByText("SSH verfügbar", { exact: true })).toBeVisible({ timeout: 60000 });
  await page.getByRole("button", { name: "Nicht dauerhaft halten" }).click();
  await page.getByRole("button", { name: "Weiter", exact: true }).click();
  await expect(page.getByText("Backup erstellt", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Weiteres Backup erstellen" })).toBeVisible();
});
