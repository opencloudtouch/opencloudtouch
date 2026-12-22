/// <reference types="node" />
/**
 * Real hardware: on AUX or Bluetooth the three playback keys stay in place, dashed and
 * aria-disabled, with the reason under them (design SourceKeys, re-test guide T88).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Read-only; skips without
 * CYPRESS_OCT_URL and CYPRESS_HW_DEVICE_ID, and when the speaker is not on AUX or Bluetooth
 * (select the source on the speaker first).
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const device = `${oct}/api/devices/${encodeURIComponent(deviceId)}`;

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct || !deviceId, "needs CYPRESS_OCT_URL and CYPRESS_HW_DEVICE_ID");

test("the playback keys are inert on AUX and Bluetooth", async ({ page, request }) => {
  const playing = await (await request.get(`${device}/now-playing`)).json();
  // Needs AUX or Bluetooth selected on the speaker: skipped otherwise.
  test.skip(!["AUX", "BLUETOOTH"].includes(playing?.source), "select AUX or Bluetooth first");

  await page.goto(`${oct}/?device=${encodeURIComponent(deviceId)}`);
  const keys = page.locator('[data-test="dv-keys"]');
  for (const key of ["PREV_TRACK", "PLAY_PAUSE", "NEXT_TRACK"]) {
    await expect(keys.locator(`[data-test="dv-${key}"]`)).toHaveAttribute("aria-disabled", "true", {
      timeout: 20000,
    });
  }
  await expect(keys.locator('[data-test="dv-inert-hint"]')).toContainText("keine Wirkung");
});
