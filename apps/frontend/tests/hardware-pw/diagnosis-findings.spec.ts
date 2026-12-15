/**
 * Real OCT: the device check names each finding's rating with a word, keeps fine findings to one
 * line and states that it only reads (re-test guide T75).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL and CYPRESS_HW_DEVICE_ID. Read only: the check reads the speaker and changes
 * nothing; "Sprache einstellen" is never pressed.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct || !deviceId, "needs CYPRESS_OCT_URL and CYPRESS_HW_DEVICE_ID");

test("the check lists findings with a rating word, effect and next step", async ({ page }) => {
  await page.goto(`${oct}/diagnostics`);
  const check = page.locator(`[data-test="device-diagnosis"][data-device-id="${deviceId}"]`);
  await expect(check.getByTestId("diagnosis-read-only")).toContainText("ändert nichts");
  await check.getByRole("button", { name: "Gerät prüfen" }).click();

  const items = check.getByRole("listitem");
  await expect(items.first()).toBeVisible({ timeout: 30_000 });
  await expect(check.getByTestId("diagnosis-checked")).toContainText("Geprüft");
  await expect(check.getByTestId("diagnosis-checked")).toContainText("keine IP-Adressen");

  // sorted: no fine finding before one that needs attention
  const status = await items.evaluateAll((li) => li.map((e) => e.getAttribute("data-status")));
  const order = ["problem", "warning", "unknown", "ok"];
  const ranks = status.map((s) => order.indexOf(s ?? ""));
  expect(ranks).toEqual([...ranks].sort((a, b) => a - b));

  // the old words are gone; a finding that needs attention names effect and next step
  await expect(check.getByText("Warnung", { exact: true })).toHaveCount(0);
  for (const attention of await check
    .locator('[data-status="problem"], [data-status="warning"]')
    .all()) {
    await expect(attention).toContainText("Auswirkung");
    await expect(attention).toContainText("Nächster Schritt");
  }
  for (const fine of await check.locator('[data-status="ok"]').all()) {
    await expect(fine).not.toContainText("Nächster Schritt");
  }
});
