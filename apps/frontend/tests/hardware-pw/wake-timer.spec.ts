/**
 * Real hardware: a wake timer switches a speaker in standby on and it keeps its standby volume
 * (re-test guide T45).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL, CYPRESS_HW_DEVICE_ID and CYPRESS_HW_WAKE=1. The speaker must be in standby.
 * Sets standby volume 7, sets a wake timer of 60 seconds through the API, checks that the device
 * card shows the wake pill, waits for the speaker to leave standby and expects volume 7 again
 * (the firmware's turn-on volume is set back). The speaker ends in standby at volume 1.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(
  !oct || !deviceId || process.env.CYPRESS_HW_WAKE !== "1",
  "needs CYPRESS_OCT_URL, _HW_DEVICE_ID and _HW_WAKE=1"
);
test.setTimeout(4 * 60000);

let ip = "";
const speaker = async (path: string, body?: string) =>
  (await fetch(`http://${ip}:8090${path}`, body ? { method: "POST", body } : undefined)).text();
const source = async () => /source="([^"]*)"/.exec(await speaker("/now_playing"))?.[1];
const volume = async () => Number(/<actualvolume>(\d+)/.exec(await speaker("/volume"))?.[1]);
const key = async (name: string) => {
  for (const state of ["press", "release"]) {
    await speaker("/key", `<key state="${state}" sender="Gabbo">${name}</key>`);
  }
};

test.beforeAll(async ({ request }) => {
  ip = (await (await request.get(`${oct}/api/devices/${deviceId}`)).json()).ip;
  // Never starts over someone's playback: skipped unless the speaker is in standby.
  test.skip((await source()) !== "STANDBY", "speaker in use");
  await speaker("/volume", "<volume>7</volume>");
});

test.afterAll(async () => {
  await fetch(`${oct}/api/devices/${deviceId}/wake-timer`, { method: "DELETE" }).catch(() => {});
  await speaker("/volume", "<volume>1</volume>");
  if ((await source()) !== "STANDBY") await key("POWER");
});

test("a wake timer switches the speaker on and keeps its standby volume", async ({
  page,
  request,
}) => {
  const set = await request.put(`${oct}/api/devices/${deviceId}/wake-timer`, {
    data: { seconds: 60 },
  });
  expect(set.ok()).toBe(true);

  await page.goto(`${oct}/?device=${deviceId}`);
  const pill = page.getByTestId("tm-wake");
  await expect(pill).toBeEnabled(); // usable although the speaker is in standby
  await expect(pill).toHaveClass(/tm-pill--on/);
  expect(await source()).toBe("STANDBY");

  await expect.poll(source, { timeout: 120000, intervals: [2000] }).not.toBe("STANDBY");
  await expect.poll(volume, { timeout: 15000, intervals: [500] }).toBe(7);
  const left = await (await request.get(`${oct}/api/devices/${deviceId}/wake-timer`)).json();
  expect(left.wakes_at).toBeNull();
});
