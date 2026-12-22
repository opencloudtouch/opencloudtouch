/**
 * Real hardware: the "Sleep-Timer" pill on the device card. The panel offers 30/60/90 minutes
 * (a chip only selects, the clock time shows the end), − brings it down to 2 minutes and Start
 * sets it; the open pill reads "Schläft in", the last minute reads "Leiser · 0:.." with a hint that
 * names the yellow timer, and "Abbrechen" stops the timer and gives the volume back
 * (re-test guide T67, T114, T116).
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
  // Needs a station playing on the speaker: skipped otherwise.
  test.skip(playing?.state !== "PLAY_STATE", "start a station on the speaker first");
  const before = (await (await request.get(`${device}/volume`)).json())?.actual;

  await page.goto(`${oct}/?device=${encodeURIComponent(deviceId)}`);
  await page.getByRole("button", { name: "Sleep-Timer" }).click({ timeout: 20000 });
  // a chip only selects: 30 minutes are chosen, nothing is set yet
  await expect(page.getByRole("button", { name: "30 Min." })).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  await expect(page.getByTestId("tm-value")).toContainText("Schaltet um");
  await page.getByRole("button", { name: "60 Min." }).click();
  await expect(page.getByTestId("tm-value")).toContainText("in 1 Std.");
  expect((await (await request.get(`${device}/sleep-timer`)).json())?.ends_at).toBeNull();
  for (let i = 0; i < 58; i++) await page.getByTestId("tm-minus").click();
  await expect(page.getByTestId("tm-value")).toContainText("in 2 Min.");
  await page.getByTestId("tm-start").click();

  const pill = page.getByTestId("tm-sleep");
  await expect(pill).toHaveText(/^\s*[12]:\d\d\s*$/, { timeout: 10000 });
  await pill.click();
  await expect(page.getByRole("timer")).toContainText("Schläft in");
  await pill.click(); // a second tap closes the panel
  await expect(page.getByTestId("tm-panel")).toHaveCount(0);

  await expect(pill).toContainText("Leiser · 0:", { timeout: 90000 });
  await expect(page.getByTestId("sleep-timer-hint")).toContainText(
    "Gelben Timer „Leiser“ antippen, dann „Abbrechen“"
  );
  await pill.click();
  await page.getByRole("button", { name: "Abbrechen" }).click();
  await expect(pill).toHaveText("Sleep-Timer");
  if (typeof before === "number") {
    await expect
      .poll(async () => (await (await request.get(`${device}/volume`)).json())?.actual, {
        timeout: 15000,
      })
      .toBe(before);
  }
});
