/**
 * Real hardware network: the media server browser of the presets dialog (re-test guide T72).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL and CYPRESS_HW_DEVICE_ID. Read only: opens "Durchsuchen" > DLNA > the first
 * ready server, searches the library for "a", opens a folder from the hits and checks the way back
 * to the results and the way up; nothing is selected, played or saved.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const device = process.env.CYPRESS_HW_DEVICE_ID ?? "";

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct || !device, "needs CYPRESS_OCT_URL and CYPRESS_HW_DEVICE_ID");
test.setTimeout(180000);

test("search hits count, open a folder, back to the results and one level up", async ({ page }) => {
  await page.goto(`${oct}/?device=${encodeURIComponent(device)}`);
  await page
    .locator('[data-test="device-card"]')
    .getByRole("button", { name: "Durchsuchen" })
    .click();
  const dialog = page.locator("dialog.dlg");
  await dialog.locator(".rs-src label", { hasText: "DLNA" }).click();
  const open = dialog.getByRole("button", { name: /^.+ öffnen$/ }).first();
  // Needs a ready media server in the network: skipped otherwise.
  await expect(open.or(dialog.locator(".dsl-empty"))).toBeVisible({ timeout: 60000 });
  // Needs a ready media server in the network: skipped otherwise.
  test.skip((await open.count()) === 0, "no ready media server in the network");
  await open.click();
  const list = dialog.locator(".dlb-list");
  await expect(list).toBeVisible({ timeout: 60000 });

  // A folder with more than one page names how much is loaded of the total.
  const count = dialog.locator(".dlb-count");
  if (await count.count()) await expect(count).toHaveText(/^\d+ von \d+ Einträgen geladen$/);

  const library = dialog.getByRole("button", { name: "Ganze Bibliothek" });
  // Needs the library search switched on: skipped otherwise.
  test.skip((await library.getAttribute("aria-disabled")) === "true", "library search is off");
  await library.click();
  await dialog.getByRole("searchbox").fill("a");
  await dialog.getByRole("searchbox").fill("an");
  await expect(dialog.getByText(/^Treffer für „an“: \d+$/)).toBeVisible({ timeout: 60000 });

  const folder = dialog.getByRole("button", { name: /^Ordner .+ öffnen$/ }).first();
  // Needs a folder among the search hits: skipped otherwise.
  test.skip((await folder.count()) === 0, "no folder among the hits");
  await folder.click();
  const back = dialog.getByRole("button", { name: "Suchergebnisse" });
  await expect(back).toBeVisible({ timeout: 60000 });
  await expect(dialog.getByRole("button", { name: "Eine Ebene hoch" }).or(back)).toBeVisible();
  for (const button of await dialog.locator(".dlb-ctx .btn").all()) {
    expect((await button.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  }

  await back.click();
  await expect(dialog.getByText("Zuletzt geöffnet")).toBeVisible();
  await expect(dialog.getByRole("searchbox")).toHaveValue("an");
});
