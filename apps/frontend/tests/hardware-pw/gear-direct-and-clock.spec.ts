/**
 * Real hardware: the gear menu leads straight into each target (no "what would you like to do"
 * choice screen any more), the gear badge keeps its small, inset glyph, and the speaker clock can be
 * set by hand and is read back (re-test guide T121, T122, T123).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Skips without CYPRESS_OCT_URL
 * and CYPRESS_HW_DEVICE_ID. Changes on the speaker: its clock is set by hand to a fixed time and
 * then synchronised with OCT again. The setup and restore wizards are only opened, never started.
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

test("the speaker clock is set by hand, read back, and synchronised again", async ({
  page,
  request,
}) => {
  test.setTimeout(2 * 60000);
  const before = (await (await request.get(`${device}/settings`)).json()) as Settings;
  test.skip(!before.reachable, "the speaker does not answer");
  test.skip(!before.support.clock_time, "this speaker has no clock");

  await page.goto(`${oct}/devices/${encodeURIComponent(deviceId)}/settings`);
  await page.getByLabel("Datum").fill("2026-12-24", { timeout: 20000 });
  await page.getByLabel("Stunde").selectOption("18");
  await page.getByLabel("Minute").selectOption("30");
  await page.getByRole("button", { name: "Stellen", exact: true }).click();
  await expect(page.getByText("Gespeichert").first()).toBeVisible({ timeout: 15000 });
  const manual = (await (await request.get(`${device}/settings`)).json()) as Settings;
  expect(manual.values.clock_time).toMatch(/^2026-12-24T18:3/);

  // back to the real time
  await page.getByRole("button", { name: "Mit OCT abgleichen" }).click();
  await expect(page.getByText("Gespeichert").first()).toBeVisible({ timeout: 15000 });
  const synced = (await (await request.get(`${device}/settings`)).json()) as Settings;
  expect(synced.values.clock_time).not.toMatch(/^2026-12-24T18:3/);
});
