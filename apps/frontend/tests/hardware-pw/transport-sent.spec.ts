/**
 * Real hardware: a transport key reads "Befehl gesendet." under the keys once the speaker accepted
 * it, and the play key changes only when the speaker reports the new state (design SourceKeys,
 * re-test guide T70).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Skips without CYPRESS_OCT_URL
 * and CYPRESS_HW_DEVICE_ID, and when the speaker does not play (start a station first). Changes on
 * the speaker: pauses and resumes the playback once.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const device = `${oct}/api/devices/${encodeURIComponent(deviceId)}`;

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct || !deviceId, "needs CYPRESS_OCT_URL and CYPRESS_HW_DEVICE_ID");

test("pause and play say 'Befehl gesendet.', the key follows the speaker", async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const playing = await (await request.get(`${device}/now-playing`)).json();
  test.skip(playing?.state !== "PLAY_STATE", "start a station on the speaker first");

  await page.goto(`${oct}/?device=${encodeURIComponent(deviceId)}`);
  const keys = page.locator('[data-test="dv-keys"]');
  await keys.getByRole("button", { name: "Pause" }).click({ timeout: 20000 });
  await expect(keys.getByRole("status")).toHaveText("Befehl gesendet.");
  await expect(keys.getByRole("button", { name: "Abspielen" })).toBeVisible({ timeout: 20000 });

  await keys.getByRole("button", { name: "Abspielen" }).click();
  await expect(keys.getByRole("status")).toHaveText("Befehl gesendet.");
  await expect(keys.getByRole("button", { name: "Pause" })).toBeVisible({ timeout: 30000 });
});
