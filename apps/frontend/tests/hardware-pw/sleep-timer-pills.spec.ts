/**
 * Real hardware: the "Einschlaf-Timer" pill on the device card. A typed custom duration starts it,
 * the open pill reads "Schläft in", the last minute reads "Leiser · 0:.." and "Abbrechen" stops
 * the timer and gives the volume back (design TimerPills, re-test guide T67).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Skips without CYPRESS_OCT_URL
 * and CYPRESS_HW_DEVICE_ID, and when the speaker does not play (start a station at a low volume
 * first). Changes on the speaker: a 2-minute sleep timer that is cancelled in its last minute.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const device = `${oct}/api/devices/${encodeURIComponent(deviceId)}`;

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct || !deviceId, "needs CYPRESS_OCT_URL and CYPRESS_HW_DEVICE_ID");

test.afterEach(async ({ request }) => {
  await request.delete(`${device}/sleep-timer`);
});

test("the sleep timer pill counts down, fades and cancels", async ({ page, request }) => {
  test.setTimeout(4 * 60000);
  const playing = await (await request.get(`${device}/now-playing`)).json();
  test.skip(playing?.state !== "PLAY_STATE", "start a station on the speaker first");
  const before = (await (await request.get(`${device}/volume`)).json())?.actual;

  await page.goto(`${oct}/?device=${encodeURIComponent(deviceId)}`);
  await page.getByRole("button", { name: "Einschlaf-Timer" }).click({ timeout: 20000 });
  await page.getByRole("button", { name: "Eigene Dauer" }).click();
  await page.getByRole("spinbutton", { name: "Eigene Dauer: 1 bis 240 Minuten" }).fill("2");
  await page.getByTestId("tm-start").click();

  const pill = page.getByTestId("tm-sleep");
  await expect(pill).toHaveText(/^\s*[12]:\d\d\s*$/, { timeout: 10000 });
  await pill.click();
  await expect(page.getByRole("timer")).toContainText("Schläft in");
  await page.getByTestId("tm-close").click();

  await expect(pill).toContainText("Leiser · 0:", { timeout: 90000 });
  await expect(page.getByText("Die Lautstärke sinkt.", { exact: false })).toBeVisible();
  await pill.click();
  await page.getByRole("button", { name: "Abbrechen" }).click();
  await expect(pill).toHaveText("Einschlaf-Timer");
  if (typeof before === "number") {
    await expect
      .poll(async () => (await (await request.get(`${device}/volume`)).json())?.actual, {
        timeout: 15000,
      })
      .toBe(before);
  }
});
