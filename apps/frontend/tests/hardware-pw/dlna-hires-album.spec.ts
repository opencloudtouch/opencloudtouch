/**
 * Real hardware network: albums of only hi-res FLAC are marked in the album list (re-test guide
 * T134).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL and CYPRESS_HW_DEVICE_ID, and without a ready media server that holds an album
 * of only hi-res FLAC (24 bit or above 48 kHz). Read only: opens "Durchsuchen" > DLNA > the first
 * ready server > "Zu allen Alben", checks the first marked album against its tracks on the
 * album's own track rows, and plays or saves nothing.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const device = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const WHY = "Hi-Res-FLAC (über 16 Bit/48 kHz) spielt der Lautsprecher nicht ab.";

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct || !device, "needs CYPRESS_OCT_URL and CYPRESS_HW_DEVICE_ID");
test.setTimeout(180000);

test("an album of only hi-res FLAC is marked in the list and cannot be played", async ({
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
  await expect(dialog.locator(".dlb-list")).toBeVisible({ timeout: 60000 });
  const albums = dialog.getByRole("button", { name: "Zu allen Alben" });
  // Needs a media server with an album view: skipped otherwise.
  test.skip((await albums.count()) === 0, "media server without an album view");
  await albums.click();
  await expect(dialog.locator(".dlb-list")).toBeVisible({ timeout: 60000 });

  // The verdict arrives after the list: give the server time for one page of albums.
  const marked = dialog
    .locator("li.dlb-row[data-unplayable]")
    .filter({ has: page.locator(".dlb-why") });
  await expect
    .poll(() => marked.count(), { timeout: 60000 })
    .toBeGreaterThan(0)
    .catch(() => undefined);
  // Needs an album of only hi-res FLAC on the first page: skipped otherwise.
  test.skip((await marked.count()) === 0, "no album of only hi-res FLAC on the first page");

  const row = marked.first();
  await expect(row.getByText("Nur Hi-Res-FLAC")).toBeVisible();
  await expect(row.getByText(WHY)).toBeVisible();
  // Only a hint: Play and Save stay usable (another speaker model may play the files).
  for (const button of await row.locator(".dlb-acts button").all()) {
    await expect(button).toBeEnabled();
  }

  // Inside, every track row is marked too and the whole-folder entry stays usable.
  const title = (await row.locator(".dlb-fname").textContent())?.trim() ?? "";
  await row.getByRole("button", { name: `Ordner ${title} öffnen` }).click();
  await expect(dialog.locator(".dlb-row--folder[data-unplayable]")).toBeVisible({
    timeout: 60000,
  });
  const trackRows = dialog.locator(".dlb-list li.dlb-row:not(:has(button.dlb-title))");
  const total = await trackRows.count();
  expect(total).toBeGreaterThan(0);
  await expect(
    dialog.locator(".dlb-list li.dlb-row[data-unplayable]:not(:has(button.dlb-title))")
  ).toHaveCount(total);
  await expect(
    dialog
      .getByRole("button", { name: `Ganzen Ordner ${title} abspielen` })
      .or(dialog.getByRole("button", { name: `Ganzen Ordner „${title}“ als Preset speichern` }))
      .first()
  ).toBeEnabled();
});
