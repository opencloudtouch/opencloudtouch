/**
 * Real hardware network: the media servers of a speaker show as cards with address and a state
 * tag of icon and word (re-test guide T71).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL and CYPRESS_HW_DEVICE_ID. Read only: opens "Durchsuchen" > DLNA of the speaker,
 * waits for the network search to end and checks every card; nothing is set up or removed.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const device = process.env.CYPRESS_HW_DEVICE_ID ?? "";

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct || !device, "needs CYPRESS_OCT_URL and CYPRESS_HW_DEVICE_ID");
test.setTimeout(120000);

test("every media server card shows its address and a tag with icon and word", async ({ page }) => {
  await page.goto(`${oct}/?device=${encodeURIComponent(device)}`);
  await page
    .locator('[data-test="device-card"]')
    .getByRole("button", { name: "Durchsuchen" })
    .click();
  const dialog = page.locator("dialog.dlg");
  await dialog.locator(".rs-src label", { hasText: "DLNA" }).click();
  const cards = dialog.locator(".dsl-row");
  // Needs a media server in the network: skipped otherwise.
  await expect(cards.first().or(dialog.locator(".dsl-empty"))).toBeVisible({ timeout: 60000 });
  // Needs a media server in the network: skipped otherwise.
  test.skip((await cards.count()) === 0, "no media server in the network");
  await expect(dialog.locator(".dsl-loading")).toHaveCount(0, { timeout: 60000 });

  for (const card of await cards.all()) {
    await expect(card.locator(".dsl-name")).not.toBeEmpty();
    const tag = card.locator(".dsl-state");
    await expect(tag).toHaveText(/^(Bereit|Nicht eingerichtet|Nicht verfügbar|Ausstehend)$/);
    // Icon and word, never colour alone: every tag but the quiet "Nicht eingerichtet" has an icon.
    if ((await tag.innerText()) !== "Nicht eingerichtet") {
      await expect(tag.locator("svg")).toHaveCount(1);
    }
    if ((await tag.innerText()) === "Nicht verfügbar") {
      await expect(
        card.getByText("Prüfe, ob der Server eingeschaltet und erreichbar ist.")
      ).toBeVisible();
      await expect(dialog.getByRole("button", { name: "Erneut suchen" })).toBeVisible();
    }
  }
});
