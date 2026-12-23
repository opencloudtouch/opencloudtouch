/**
 * Real hardware: the gear on the device card and the speaker settings page. The gear menu opens,
 * closes on Escape and leads to its own settings page; the page shows only what the speaker
 * supports, a switch is written to the speaker and read back, and the back link returns to the
 * speaker (re-test guide T100, T101). A speaker that answers OCT's other calls is never shown as
 * "antwortet nicht" on the settings page (T126).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Skips without CYPRESS_OCT_URL
 * and CYPRESS_HW_DEVICE_ID. Changes on the speaker: "Automatisch ausschalten" is toggled and set
 * back to its old value; the clock display likewise where the speaker has one. Bluetooth pairing,
 * clearing the paired list and the restart are not run here.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const device = `${oct}/api/devices/${encodeURIComponent(deviceId)}`;

interface Settings {
  reachable: boolean;
  support: { auto_standby: boolean; clock_display: boolean };
  values: { auto_standby: boolean | null; clock_display: boolean | null };
}

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct || !deviceId, "needs CYPRESS_OCT_URL and CYPRESS_HW_DEVICE_ID");

test("the gear menu leads to the settings page, a switch is written and read back", async ({
  page,
  request,
}) => {
  test.setTimeout(2 * 60000);
  // a fresh probe, so the page reflects this speaker's current firmware
  const probe = await request.post(`${device}/settings/refresh`);
  expect(probe.ok()).toBeTruthy();
  const before = (await probe.json()) as Settings;
  // Needs a speaker that answers: skipped otherwise.
  test.skip(!before.reachable, "the speaker does not answer");

  await page.goto(`${oct}/?device=${encodeURIComponent(deviceId)}`);
  const gear = page.locator('[data-test="gear-button"]').first();
  await gear.click({ timeout: 20000 });
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(gear).toBeFocused();

  await gear.click();
  await page.getByRole("menuitem", { name: "Lautsprecher-Einstellungen" }).click();
  await expect(page).toHaveURL(/\/devices\/[^/]+\/settings$/);
  await expect(page.getByRole("heading", { name: "Lautsprecher-Einstellungen" })).toBeVisible();
  // no dialog on top of the page
  await expect(page.getByRole("dialog")).toHaveCount(0);

  const standby = page.getByRole("switch", { name: "Automatisch ausschalten" });
  await expect(standby).toHaveCount(before.support.auto_standby ? 1 : 0, { timeout: 20000 });
  await expect(page.getByRole("switch", { name: "Uhrzeit anzeigen" })).toHaveCount(
    before.support.clock_display ? 1 : 0
  );

  if (before.support.auto_standby && before.values.auto_standby !== null) {
    const old = before.values.auto_standby;
    await standby.click();
    await expect(standby).toHaveAttribute("aria-checked", String(!old), { timeout: 15000 });
    await expect(page.getByText("Gespeichert").first()).toBeVisible();
    const after = (await (await request.get(`${device}/settings`)).json()) as Settings;
    expect(after.values.auto_standby).toBe(!old);
    await standby.click();
    await expect(standby).toHaveAttribute("aria-checked", String(old), { timeout: 15000 });
  }

  if (before.support.clock_display && before.values.clock_display !== null) {
    const clock = page.getByRole("switch", { name: "Uhrzeit anzeigen" });
    const old = before.values.clock_display;
    await clock.click();
    await expect(clock).toHaveAttribute("aria-checked", String(!old), { timeout: 15000 });
    await clock.click();
    await expect(clock).toHaveAttribute("aria-checked", String(old), { timeout: 15000 });
  }

  // the way back leads to the device list with this speaker selected
  await page.locator('[data-test="back-to-device"]').click();
  await expect(page).toHaveURL(new RegExp(`[?&]device=${encodeURIComponent(deviceId)}`));
});

test("a speaker that answers OCT is not shown as unreachable on its settings page", async ({
  page,
  request,
}) => {
  test.setTimeout(2 * 60000);
  // the speaker answers OCT's other features
  const playing = await request.get(`${device}/now-playing`);
  // Needs a speaker that answers at all: skipped otherwise.
  test.skip(!playing.ok(), "the speaker does not answer at all");

  // a fresh probe asks the speaker's endpoints one or two at a time
  const probe = await request.post(`${device}/settings/refresh`, { timeout: 90000 });
  expect(probe.status()).toBe(200);
  const settings = (await probe.json()) as Settings;
  expect(settings.reachable).toBe(true);

  await page.goto(`${oct}/devices/${encodeURIComponent(deviceId)}/settings`);
  await expect(page.getByRole("heading", { name: "Lautsprecher-Einstellungen" })).toBeVisible();
  await expect(page.locator('[data-test="speaker-settings"]')).toBeVisible({ timeout: 30000 });
  await expect(page.getByText(/antwortet nicht/)).toHaveCount(0);
});
