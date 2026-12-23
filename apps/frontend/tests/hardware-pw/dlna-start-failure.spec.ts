/**
 * Real hardware network: a DLNA album the speaker cannot start fails within seconds with the
 * media server message (re-test guide T135/T136).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL, CYPRESS_HW_DEVICE_ID and HW_DLNA_BROKEN_ALBUM (the exact title of an album in
 * "Zu allen Alben" the speaker cannot start, e.g. "Bad" on the test Gerbera). Gerbera 3.3.0 sends
 * its invalid XML only to the speaker's client profile, so OCT reads valid XML and names no
 * cause: the general message is expected, not "ungültiges XML".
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

test("an album the speaker cannot start fails fast with the media server message", async ({
  page,
}) => {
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
  // exact title: a substring match picks other albums first ("Bad" in "Klaus Badelt")
  const row = dialog
    .locator("li.dlb-row")
    .filter({ has: page.getByRole("button", { name: `Ordner ${album} öffnen`, exact: true }) })
    .first();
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
  await expect(alert).toContainText("nicht vom Medienserver laden", { timeout: 20000 });
  // 5 s give-up plus the cause check; the old 20 s wait must be gone.
  expect(Date.now() - started).toBeLessThan(15000);
  await expect(row).toHaveAttribute("data-play", "failed");
});
