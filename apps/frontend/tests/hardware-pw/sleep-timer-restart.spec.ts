/**
 * Real hardware: a running sleep timer survives a restart of the TEST OCT (Milestone 13, task 80;
 * re-test guide T42).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL, CYPRESS_HW_DEVICE_ID, CYPRESS_HW_PRESET (a radio slot), CYPRESS_HW_SLEEP=1 and
 * CYPRESS_HW_RESTART_CMD (a shell command that restarts the TEST OCT). Plays the preset at volume
 * 1, sets a 2-minute timer, restarts OCT and expects the same end time afterwards, then the
 * standby at the end with the volume set back to 1.
 */
import { execSync } from "node:child_process";
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const slot = Number(process.env.CYPRESS_HW_PRESET);
const restartCmd = process.env.CYPRESS_HW_RESTART_CMD ?? "";

// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(
  !oct ||
    !deviceId ||
    !(slot >= 1 && slot <= 6) ||
    process.env.CYPRESS_HW_SLEEP !== "1" ||
    !restartCmd,
  "needs CYPRESS_OCT_URL, _HW_DEVICE_ID, _HW_PRESET, _HW_SLEEP=1 and _HW_RESTART_CMD"
);
test.setTimeout(5 * 60000);

let ip = "";
const speaker = async (path: string, body?: string) =>
  (await fetch(`http://${ip}:8090${path}`, body ? { method: "POST", body } : undefined)).text();
const source = async () => /source="([^"]*)"/.exec(await speaker("/now_playing"))?.[1];
const volume = async () => Number(/<actualvolume>(\d+)/.exec(await speaker("/volume"))?.[1]);
const volume1 = () => speaker("/volume", "<volume>1</volume>");
const key = async (name: string) => {
  for (const state of ["press", "release"]) {
    await speaker("/key", `<key state="${state}" sender="Gabbo">${name}</key>`);
  }
};
const timer = async () => {
  try {
    return (await (await fetch(`${oct}/api/devices/${deviceId}/sleep-timer`)).json()).ends_at;
  } catch {
    return "unreadable"; // OCT restarting
  }
};

test.beforeAll(async ({ request }) => {
  ip = (await (await request.get(`${oct}/api/devices/${deviceId}`)).json()).ip;
  // Never starts over someone's playback: skipped unless the speaker is in standby.
  test.skip((await source()) !== "STANDBY", "speaker in use");
});

test.afterAll(async () => {
  await fetch(`${oct}/api/devices/${deviceId}/sleep-timer`, { method: "DELETE" }).catch(() => {});
  await volume1();
  if ((await source()) !== "STANDBY") await key("POWER");
});

test("a sleep timer survives an OCT restart", async ({ request }) => {
  await volume1();
  await key(`PRESET_${slot}`);
  // The wake forces the turn-on volume: hold it at 1
  for (let i = 0; i < 6; i++) {
    await new Promise((r) => setTimeout(r, 500));
    await volume1();
  }
  await expect.poll(() => speaker("/now_playing"), { timeout: 30000 }).toContain("PLAY_STATE");

  const set = await request.put(`${oct}/api/devices/${deviceId}/sleep-timer`, {
    data: { minutes: 2 },
  });
  expect(set.status()).toBe(200);
  const endsAt = (await set.json()).ends_at;

  execSync(restartCmd, { stdio: "inherit", timeout: 60000 });
  await expect.poll(timer, { timeout: 60000, intervals: [2000] }).toBe(endsAt);
  expect(await source()).not.toBe("STANDBY");

  await expect.poll(source, { timeout: 150000, intervals: [5000] }).toBe("STANDBY");
  await expect.poll(volume, { timeout: 15000 }).toBe(1);
  await expect.poll(timer, { timeout: 10000 }).toBeNull();
});
