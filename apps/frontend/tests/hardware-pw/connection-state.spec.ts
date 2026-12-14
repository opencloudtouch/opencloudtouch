/// <reference types="node" />
/**
 * Real hardware: an open device page shows the speaker offline when OCT loses it and online
 * again when it is back, without a reload (Milestone 2 task 9, re-test guide T08, T14).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw); skips without CYPRESS_OCT_URL,
 * CYPRESS_HW_DEVICE_ID and CYPRESS_HW_REBOOT=1 (it reboots the speaker once, through OCT's
 * device reboot route = the firmware's sys reboot). Skips when the speaker plays. Ends with
 * volume 1 in standby.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const reboot = process.env.CYPRESS_HW_REBOOT === "1";
const BOOT_MS = 240000;
const device = `${oct}/api/devices/${encodeURIComponent(deviceId)}`;

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct || !deviceId || !reboot, "needs CYPRESS_OCT_URL, _HW_DEVICE_ID, _HW_REBOOT=1");
test.setTimeout(BOOT_MS + 120000);

test("offline and back online without a reload", async ({ page, request }) => {
  const playing = await (await request.get(`${device}/now-playing`)).json();
  // Never starts over someone's playback: skipped while the speaker plays.
  test.skip(playing?.state === "PLAY_STATE", "speaker plays: not rebooting it");

  await page.goto(`/?device=${encodeURIComponent(deviceId)}`);
  await expect(page.getByTestId("preset-list")).toBeVisible({ timeout: 20000 });
  await expect(page.getByTestId("device-offline-banner")).toHaveCount(0);
  let reloaded = false;
  page.on("load", () => (reloaded = true));

  expect((await request.post(`${device}/reboot`)).ok()).toBeTruthy();

  // The speaker's WebSocket drops a few seconds after sys reboot
  await expect(page.getByTestId("device-offline-banner")).toBeVisible({ timeout: 60000 });
  // Back after boot: the banner goes away on its own and the card shows the speaker again
  await expect(page.getByTestId("device-offline-banner")).toHaveCount(0, { timeout: BOOT_MS });
  await expect(page.getByTestId("preset-list")).toBeVisible();
  expect(reloaded, "the page was not reloaded").toBe(false);

  // The firmware raises the volume on boot (re-test guide 1.1)
  await request.put(`${device}/volume`, { data: { level: 1 } });
  const volume = await (await request.get(`${device}/volume`)).json();
  expect(volume.actual).toBe(1);
});
