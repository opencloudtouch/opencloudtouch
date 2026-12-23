/**
 * Real hardware network: a DLNA album whose server answer the speaker cannot parse fails within
 * seconds and OCT names the invalid server data as the cause (re-test guide T136).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL, CYPRESS_HW_DEVICE_ID and HW_DLNA_BROKEN_ALBUM (the title of an album in
 * "Zu allen Alben" whose server sends invalid XML to every client, OCT included; Gerbera 3.3.0
 * sends "&quote;" only to clients of its "Standard UPnP" profile, so OCT cannot see that case).
 * Plays that album on the speaker; nothing is saved.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const device = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const album = process.env.HW_DLNA_BROKEN_ALBUM ?? "";

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(
  !oct || !device || !album,
  "needs CYPRESS_OCT_URL, CYPRESS_HW_DEVICE_ID and HW_DLNA_BROKEN_ALBUM"
);
test.setTimeout(180000);

test("a broken server answer fails fast and is named as the cause", async ({ page }) => {
  await page.goto(`${oct}/?device=${encodeURIComponent(device)}`);
  await page
    .locator('[data-test="device-card"]')
    .getByRole("button", { name: "Durchsuchen" })
    .click();
  const dialog = page.locator("dialog.dlg");
  await dialog.locator(".rs-src label", { hasText: "DLNA" }).click();
  const open = dialog.getByRole("button", { name: /^.+ öffnen$/ }).first();
  await expect(open.or(dialog.locator(".dsl-empty"))).toBeVisible({ timeout: 60000 });
  // Needs a ready media server in the network: skipped otherwise.
  test.skip((await open.count()) === 0, "no ready media server in the network");
  await open.click();
  await dialog.getByRole("button", { name: "Zu allen Alben" }).click();
  const row = dialog.locator("li.dlb-row", { hasText: album }).first();
  // The folder switch clears a filter typed while it is still opening: type it again until it holds.
  await expect(async () => {
    await dialog.getByPlaceholder("Diesen Ordner filtern").fill(album);
    await expect(row).toBeVisible({ timeout: 20000 });
  }).toPass({ timeout: 90000 });
  const started = Date.now();
  await row
    .getByRole("button", { name: /abspielen/i })
    .first()
    .click();

  const alert = dialog.getByRole("alert");
  await expect(alert).toContainText("ungültiges XML", { timeout: 20000 });
  // 5 s give-up plus the cause check; the old 20 s wait must be gone.
  expect(Date.now() - started).toBeLessThan(15000);
  await expect(row).toHaveAttribute("data-play", "failed");
});
