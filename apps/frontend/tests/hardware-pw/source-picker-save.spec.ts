/**
 * Real hardware: the source picker of the play and preset dialog (re-test guide T109–T113).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL, CYPRESS_HW_DEVICE_ID and CYPRESS_HW_TUNEIN_STATION (search term = result name).
 * Read only: opens "Durchsuchen", checks the source selector (one radio group, 44 px, arrow keys),
 * the row actions "Abspielen" and "Speichern" of a TuneIn result, opens the slot sheet and closes
 * it again; opens a preset dialog and checks the one-tap save names the slot; opens the first
 * ready media server and checks the DLNA row layout. Nothing is played or saved.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const device = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const station = process.env.CYPRESS_HW_TUNEIN_STATION ?? "";

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct || !device || !station, "needs CYPRESS_OCT_URL, _HW_DEVICE_ID, _HW_TUNEIN_STATION");
test.setTimeout(180000);

const home = () => `${oct}/?device=${encodeURIComponent(device)}`;

test("play mode: one source group, play and save on every row, the slot sheet closes alone", async ({
  page,
}) => {
  await page.goto(home());
  await page
    .locator('[data-test="device-card"]')
    .getByRole("button", { name: "Durchsuchen" })
    .click();
  const dialog = page.locator("dialog.dlg");
  const group = dialog.getByRole("group", { name: "Quelle" });
  const radios = group.getByRole("radio");
  await expect(radios).toHaveCount(4);
  for (const name of ["TuneIn", "Radio-Browser", "Stream", "DLNA"]) {
    const label = group.locator("label", { hasText: name });
    expect((await label.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  }

  await group.locator("label", { hasText: "TuneIn" }).click();
  await expect(group.getByRole("radio", { name: "TuneIn" })).toBeChecked();
  // Arrow keys move the choice inside the one group.
  await group.getByRole("radio", { name: "TuneIn" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(group.getByRole("radio", { name: "Radio-Browser" })).toBeChecked();
  await page.keyboard.press("ArrowLeft");
  await expect(group.getByRole("radio", { name: "TuneIn" })).toBeChecked();

  await dialog.locator('input[type="search"]').fill(station);
  const play = dialog.getByRole("button", { name: `${station} abspielen`, exact: true }).first();
  await expect(play).toBeVisible({ timeout: 60000 });
  const save = dialog
    .getByRole("button", { name: `„${station}“ als Preset speichern`, exact: true })
    .first();
  await expect(save).toBeVisible();
  await expect(save).toHaveClass(/btn-secondary/);
  await expect(play).toHaveClass(/btn-secondary/);

  await save.click();
  const sheet = page.getByRole("dialog", { name: "Preset wählen" });
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(dialog).toBeVisible();
});

test("preset mode: the row saves into the slot of the dialog in one tap", async ({ page }) => {
  await page.goto(home());
  const slotButton = page
    .locator('[data-testid^="preset-change-"], [data-testid^="preset-empty-"]')
    .first();
  await expect(slotButton).toBeVisible({ timeout: 20000 });
  const number = (await slotButton.getAttribute("data-testid"))?.match(/(\d+)$/)?.[1] ?? "";
  await slotButton.click();
  const dialog = page.locator("dialog.dlg");
  await dialog.locator(".rs-src label", { hasText: "TuneIn" }).click();
  await dialog.locator('input[type="search"]').fill(station);
  const save = dialog
    .getByRole("button", { name: `„${station}“ in Preset ${number} speichern`, exact: true })
    .first();
  await expect(save).toBeVisible({ timeout: 60000 });
  await expect(save).toContainText("Speichern");
  // No play button in the preset mode.
  await expect(dialog.getByRole("button", { name: `${station} abspielen` })).toHaveCount(0);
});

test("DLNA rows: the kind icon or cover spans both lines of the text column", async ({ page }) => {
  await page.goto(home());
  await page
    .locator('[data-test="device-card"]')
    .getByRole("button", { name: "Durchsuchen" })
    .click();
  const dialog = page.locator("dialog.dlg");
  await dialog.locator(".rs-src label", { hasText: "DLNA" }).click();
  const open = dialog.getByRole("button", { name: /^.+ öffnen$/ }).first();
  await expect(open.or(dialog.locator(".dsl-empty"))).toBeVisible({ timeout: 60000 });
  test.skip((await open.count()) === 0, "no ready media server in the network");
  await open.click();
  await expect(dialog.locator(".dlb-list")).toBeVisible({ timeout: 60000 });

  const rows = dialog.locator(".dlb-row");
  const n = Math.min(await rows.count(), 5);
  for (let i = 0; i < n; i++) {
    const row = rows.nth(i);
    // A cover replaces the kind icon where the server has one.
    const kind = await row.locator(".dlb-kind, .dlb-cover").first().boundingBox();
    const text = await row.locator(".dlb-text, span.dlb-title").first().boundingBox();
    expect(kind, "kind icon").not.toBeNull();
    expect(text, "text column").not.toBeNull();
    // Icon in front of the text, as high as its lines.
    expect(kind!.x + kind!.width).toBeLessThanOrEqual(text!.x + 1);
    expect(kind!.height).toBeGreaterThanOrEqual(text!.height - 2);
  }
  for (const button of await dialog.locator(".dlb-acts .btn").all()) {
    expect((await button.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
});
