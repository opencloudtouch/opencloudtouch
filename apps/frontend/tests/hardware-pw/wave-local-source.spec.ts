/**
 * Real hardware: while the Wave console plays a CD (or DAB+, AM/FM, its own AUX), the device page
 * says that the speaker plays its own source (plan W6, re-test guide T65).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Reads only: skips without
 * CYPRESS_OCT_URL and CYPRESS_HW_WAVE_DEVICE_ID, and when the Wave does not report LOCAL
 * (the maintainer starts the CD on the console first).
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_WAVE_DEVICE_ID ?? "";

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct || !deviceId, "needs CYPRESS_OCT_URL and CYPRESS_HW_WAVE_DEVICE_ID");

test("the device page names the console's own source", async ({ page, request }) => {
  const playing = await (
    await request.get(`${oct}/api/devices/${encodeURIComponent(deviceId)}/now-playing`)
  ).json();
  // Needs a CD playing on the Wave console: skipped otherwise.
  test.skip(playing?.source !== "LOCAL", "start a CD on the Wave console first");

  await page.goto(`${oct}/?device=${encodeURIComponent(deviceId)}`);
  await expect(page.getByText("Spielt eigene Quelle (CD, Radio oder AUX)").first()).toBeVisible({
    timeout: 20000,
  });
  await expect(page.getByText("Kein Sender")).toHaveCount(0);
});
