/**
 * Real hardware: an alarm set on the "Wecker" page wakes the speaker on its preset (Milestone 13,
 * task 78/79; re-test guides T43 and T107).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL, CYPRESS_HW_DEVICE_ID, CYPRESS_HW_PRESET (a radio slot) and CYPRESS_HW_ALARM=1.
 * The browser runs in another time zone than the test OCT (a container is usually in UTC): an alarm
 * that ignored its zone would not ring within the test. Sets a
 * one-time alarm two minutes ahead (unlimited duration, no slow volume raise), waits for the speaker to play
 * the preset, checks the page reports "played" and the alarm switched itself off, then deletes it.
 * The alarm sets no volume of its own: the speaker keeps the volume it had in standby (1). The
 * speaker ends in standby at volume 1. With HW_LISTEN=1 and HW_MIC (see listen.ts) it also checks,
 * after the volume assertion, that the ringing speaker is audible over the room noise.
 */
import { expect, test } from "@playwright/test";
import { audibleVolume, listening, room } from "./listen";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const slot = Number(process.env.CYPRESS_HW_PRESET);

const timezoneId = "Asia/Tokyo";
test.use({ locale: "de-DE", timezoneId });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(
  !oct || !deviceId || !(slot >= 1 && slot <= 6) || process.env.CYPRESS_HW_ALARM !== "1",
  "needs CYPRESS_OCT_URL, _HW_DEVICE_ID, _HW_PRESET and _HW_ALARM=1"
);
test.setTimeout(6 * 60000);

let ip = "";
const speaker = async (path: string, body?: string) =>
  (await fetch(`http://${ip}:8090${path}`, body ? { method: "POST", body } : undefined)).text();
const source = async () => /source="([^"]*)"/.exec(await speaker("/now_playing"))?.[1];
const volume = async () => Number(/<actualvolume>(\d+)/.exec(await speaker("/volume"))?.[1]);

test.beforeAll(async ({ request }) => {
  ip = (await (await request.get(`${oct}/api/devices/${deviceId}`)).json()).ip;
  // Never starts over someone's playback: skipped unless the speaker is in standby.
  test.skip((await source()) !== "STANDBY", "speaker in use");
  await speaker("/volume", "<volume>1</volume>");
});

test.afterAll(async ({ request }) => {
  for (const alarm of (await (await request.get(`${oct}/api/alarms`)).json()).alarms) {
    if (alarm.device_ids.includes(deviceId)) await request.delete(`${oct}/api/alarms/${alarm.id}`);
  }
  await speaker("/volume", "<volume>1</volume>");
  if ((await source()) !== "STANDBY") {
    for (const state of ["press", "release"]) {
      await speaker("/key", `<key state="${state}" sender="Gabbo">POWER</key>`);
    }
  }
});

test("a one-time alarm wakes the speaker on its preset and keeps its standby volume", async ({
  page,
}) => {
  const noise = listening ? await room() : 0; // the room while the speaker is in standby
  // Two minutes ahead, so the alarm cannot fall into the minute it is saved in
  const time = new Date(Date.now() + 120000).toLocaleTimeString("de-DE", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezoneId,
  });

  await page.goto(`${oct}/alarms?device=${deviceId}`);
  await page.getByTestId("alarm-add").click();
  await expect(page).toHaveURL(/\/alarms\/new/);
  const form = page.getByTestId("alarm-form");
  // ?device= preselects the speaker of the page
  await form.getByTestId("alarm-row-speakers").click();
  await expect(form.getByTestId(`alarm-device-${deviceId}`)).toBeChecked();
  const [hour = "00", minute = "00"] = time.split(":");
  await form.getByTestId("alarm-time-hour").selectOption(hour);
  await form.getByTestId("alarm-time-minute").selectOption(minute);
  await form.getByTestId("alarm-row-repeat").click();
  await form.getByTestId("alarm-repeat-once").check();
  await form.getByTestId("alarm-row-preset").click();
  await form.getByTestId(`alarm-preset-${slot}`).check();
  await form.getByTestId("alarm-row-duration").click();
  await form.getByTestId("alarm-duration-none").click();
  await form.getByTestId("alarm-save").click();
  await expect(page.getByTestId("alarm-form")).toHaveCount(0);
  const item = page.getByTestId("alarm-item").filter({ hasText: time });
  await expect(item).toHaveCount(1);
  expect(await source()).toBe("STANDBY");

  await expect.poll(source, { timeout: 200000, intervals: [2000] }).not.toBe("STANDBY");
  await expect.poll(() => speaker("/now_playing"), { timeout: 30000 }).toContain("PLAY_STATE");
  await expect.poll(volume, { timeout: 10000 }).toBe(1);
  expect(await speaker("/now_playing")).not.toContain("INVALID_SOURCE");
  // Listening: it rang at volume 1 as asserted; only now it goes up until it is audible (afterAll: 1)
  if (listening) {
    await audibleVolume(noise, (v) => speaker("/volume", `<volume>${v}</volume>`));
  }

  await expect
    .poll(
      async () => {
        await page.reload();
        return page
          .getByTestId("alarm-item")
          .filter({ hasText: time })
          .getByTestId("alarm-result")
          .getAttribute("data-result");
      },
      { timeout: 60000, intervals: [3000] }
    )
    .toBe("played");
  await expect(
    page.getByTestId("alarm-item").filter({ hasText: time }).getByTestId("alarm-enabled")
  ).not.toBeChecked();
});
