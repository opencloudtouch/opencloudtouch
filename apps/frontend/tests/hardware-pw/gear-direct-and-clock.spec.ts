/**
 * Real hardware: the gear menu leads straight into each target (no "what would you like to do"
 * choice screen any more), the gear badge keeps its small, inset glyph, and the settings page shows
 * the speaker's own clock read only, with no way to set it (re-test guide T121, T123, T133).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Skips without CYPRESS_OCT_URL
 * and CYPRESS_HW_DEVICE_ID. Changes nothing on the speaker: the setup and restore wizards are only
 * opened, never started.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const device = `${oct}/api/devices/${encodeURIComponent(deviceId)}`;
const devicePage = `${oct}/?device=${encodeURIComponent(deviceId)}`;

interface Settings {
  reachable: boolean;
  support: { clock_time: boolean };
  values: { clock_time: string | null };
}

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct || !deviceId, "needs CYPRESS_OCT_URL and CYPRESS_HW_DEVICE_ID");

async function openGear(page: import("@playwright/test").Page) {
  await page.goto(devicePage);
  const gear = page.locator('[data-test="gear-button"]').first();
  await gear.click({ timeout: 20000 });
  await expect(page.getByRole("menu")).toBeVisible();
  return gear;
}

test("setup and restore open directly from the gear, without a choice screen", async ({ page }) => {
  test.setTimeout(2 * 60000);
  await openGear(page);
  await page.locator('[data-test="gear-menu-setup"]').click();
  await expect(page).toHaveURL(/\/setup-wizard\?.*mode=setup/);
  await expect(page.locator(".usb-platform-select")).toBeVisible({ timeout: 20000 });
  await expect(page.getByText("Was möchten Sie tun?")).toHaveCount(0);
  await page.locator('[data-test="back-to-device"]').click();
  await expect(page).toHaveURL(new RegExp(`[?&]device=${encodeURIComponent(deviceId)}`));

  await openGear(page);
  await page.locator('[data-test="gear-menu-restore"]').click();
  await expect(page).toHaveURL(/\/setup-wizard\?.*mode=restore/);
  await expect(page.getByText(/Saubere Wiederherstellung/).first()).toBeVisible({
    timeout: 20000,
  });
  // Back on the first restore step leaves the wizard to the speaker (nothing was started)
  await page.locator(".wizard-btn-previous").click();
  await expect(page).toHaveURL(new RegExp(`[?&]device=${encodeURIComponent(deviceId)}`));
});

test("the gear badge is a 16 px disc with a 10 px glyph inset by 3 px", async ({ page }) => {
  await page.goto(devicePage);
  const badges = page.locator(".gm-badge");
  await page.locator('[data-test="gear-button"]').first().waitFor({ timeout: 20000 });
  for (const badge of await badges.all()) {
    const disc = (await badge.boundingBox())!;
    const glyph = (await badge.locator("svg").boundingBox())!;
    expect(Math.round(disc.width)).toBe(16);
    expect(Math.round(glyph.width)).toBe(10);
    expect(Math.round(glyph.x - disc.x)).toBeGreaterThanOrEqual(3);
    expect(Math.round(disc.x + disc.width - (glyph.x + glyph.width))).toBeGreaterThanOrEqual(3);
  }
});

test("the speaker clock is shown read only, with no controls to set it", async ({
  page,
  request,
}) => {
  test.setTimeout(2 * 60000);
  const settings = (await (await request.get(`${device}/settings`)).json()) as Settings;
  // Needs a speaker that answers: skipped otherwise.
  test.skip(!settings.reachable, "the speaker does not answer");
  // Needs a speaker with a clock: skipped otherwise.
  test.skip(!settings.support.clock_time, "this speaker has no clock");
  expect(settings.values.clock_time).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);

  await page.goto(`${oct}/devices/${encodeURIComponent(deviceId)}/settings`);
  const label = page.getByText("Uhrzeit am Lautsprecher", { exact: true });
  await expect(label).toBeVisible({ timeout: 20000 });
  const row = page.locator(".ui-setting").filter({ has: label });
  await expect(row.locator(".ss-value")).toHaveText(/^\d{2}:\d{2}/);
  await expect(row.getByText("Stellt der Lautsprecher selbst über das Internet.")).toBeVisible();
  await expect(row.getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Mit OCT abgleichen" })).toHaveCount(0);
  await expect(page.getByLabel("Datum")).toHaveCount(0);
});
