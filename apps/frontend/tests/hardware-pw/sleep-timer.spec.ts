/**
 * Real hardware: OCT's sleep timer (Milestone 11; the SoundTouch 10 has none, pkg-11 section 9;
 * re-test guide T36).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL (the LAN address the speakers reach, for the Orion test station),
 * CYPRESS_HW_DEVICE_ID, CYPRESS_HW_OTHER_DEVICE_ID and CYPRESS_HW_SLEEP=1. Changes: plays a
 * public radio stream at volume 1, forms and dissolves a zone of the two speakers; in every
 * case both speakers end in standby at volume 1 with no zone. With HW_LISTEN=1 and HW_MIC (see
 * listen.ts) the first test runs at the volume that is audible over the room noise and also
 * checks that the speaker is silent after the timer.
 */
import { expect, test } from "@playwright/test";
import { audibleVolume, expectDropFrom, listening, room } from "./listen";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const testId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const otherId = process.env.CYPRESS_HW_OTHER_DEVICE_ID ?? "";

// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(
  !oct || !testId || !otherId || process.env.CYPRESS_HW_SLEEP !== "1",
  "needs CYPRESS_OCT_URL, _HW_DEVICE_ID, _HW_OTHER_DEVICE_ID and _HW_SLEEP=1"
);
test.describe.configure({ mode: "serial" });
test.setTimeout(5 * 60000);

const ips: Record<string, string> = {};
const speaker = async (id: string, path: string, body?: string) =>
  (
    await fetch(`http://${ips[id]}:8090${path}`, body ? { method: "POST", body } : undefined)
  ).text();
const source = async (id: string) =>
  /source="([^"]*)"/.exec(await speaker(id, "/now_playing"))?.[1];
const volume = async (id: string) =>
  Number(/<actualvolume>(\d+)/.exec(await speaker(id, "/volume"))?.[1]);
const volume1 = (id: string) => speaker(id, "/volume", "<volume>1</volume>");
const orion = (streamUrl: string) =>
  `${oct}/core02/svc-bmx-adapter-orion/prod/orion/station?data=${Buffer.from(
    JSON.stringify({ streamUrl, name: "OCT test", imageUrl: "" })
  )
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")}`;
const select = (id: string, streamUrl: string) =>
  speaker(
    id,
    "/select",
    `<ContentItem source="LOCAL_INTERNET_RADIO" type="stationurl" location="${orion(streamUrl)}" sourceAccount=""><itemName>OCT test</itemName></ContentItem>`
  );

/** Wake silently on an unreachable stream (the firmware raises the volume on wake), then play. */
async function play(id: string) {
  await select(id, "http://192.0.2.1/x");
  await new Promise((r) => setTimeout(r, 3000));
  await volume1(id);
  await select(id, "https://stream.radioparadise.com/mp3-128");
  await new Promise((r) => setTimeout(r, 2000));
  await volume1(id);
  await expect.poll(() => speaker(id, "/now_playing"), { timeout: 30000 }).toContain("PLAY_STATE");
}

async function toStandby(id: string) {
  await volume1(id);
  if ((await source(id)) !== "STANDBY") {
    for (const state of ["press", "release"]) {
      await speaker(id, "/key", `<key state="${state}" sender="Gabbo">POWER</key>`);
    }
  }
}

test.beforeAll(async ({ request }) => {
  for (const id of [testId, otherId]) {
    ips[id] = (await (await request.get(`${oct}/api/devices/${id}`)).json()).ip;
    // Never starts over someone's playback: skipped unless the speaker is in standby.
    test.skip(!(await speaker(id, "/now_playing")).includes('source="STANDBY"'), `${id} in use`);
  }
});

test.afterAll(async ({ request }) => {
  for (const id of [testId, otherId]) await request.delete(`${oct}/api/devices/${id}/sleep-timer`);
  for (const zone of await (await request.get(`${oct}/api/zones`)).json()) {
    await request.delete(`${oct}/api/zones/${zone.master_id}`);
  }
  for (const id of [testId, otherId]) await toStandby(id);
});

test("a timer fades the speaker out, puts it into standby and restores its volume", async ({
  request,
}) => {
  const noise = listening ? await room() : 0; // before the speaker plays
  await play(testId);
  // Listening: the timer starts at the volume that is audible over the room, and gives it back
  let startVolume = 1;
  let sound = 0;
  if (listening) {
    ({ volume: startVolume, sound } = await audibleVolume(noise, (v) =>
      speaker(testId, "/volume", `<volume>${v}</volume>`)
    ));
  }
  const set = await request.put(`${oct}/api/devices/${testId}/sleep-timer`, {
    data: { minutes: 2 },
  });
  expect(set.status()).toBe(200);
  expect((await set.json()).devices).toEqual([testId]);
  // Not yet: the fade starts one minute before the end
  await new Promise((r) => setTimeout(r, 50000));
  expect(await source(testId)).not.toBe("STANDBY");
  await expect.poll(() => source(testId), { timeout: 90000, intervals: [5000] }).toBe("STANDBY");
  // The volume is set back right after the standby: give it a moment
  await expect.poll(() => volume(testId), { timeout: 15000 }).toBe(startVolume);
  if (listening) await expectDropFrom(sound);
  const left = await (await request.get(`${oct}/api/devices/${testId}/sleep-timer`)).json();
  expect(left.ends_at).toBeNull();
});

test("a speaker already in standby is not woken by its timer", async ({ request }) => {
  expect(await source(testId)).toBe("STANDBY");
  await request.put(`${oct}/api/devices/${testId}/sleep-timer`, { data: { minutes: 1 } });
  await expect
    .poll(
      async () => {
        try {
          return (await (await request.get(`${oct}/api/devices/${testId}/sleep-timer`)).json())
            .ends_at;
        } catch {
          return "unreadable"; // a reset keep-alive socket on the test host: ask again
        }
      },
      {
        timeout: 90000,
        intervals: [5000],
      }
    )
    .toBeNull();
  expect(await source(testId)).toBe("STANDBY");
});

test("a timer on the zone master switches the whole zone off", async ({ request }) => {
  await play(testId);
  await select(otherId, "http://192.0.2.1/x"); // wake the member silently before it joins
  await new Promise((r) => setTimeout(r, 3000));
  await volume1(otherId);
  const zone = await request.post(`${oct}/api/zones`, {
    data: { master_id: testId, slave_ids: [otherId] },
  });
  expect(zone.ok(), await zone.text()).toBe(true);
  await volume1(otherId);
  await expect.poll(() => speaker(otherId, "/getZone"), { timeout: 20000 }).toContain(testId);
  // A member cannot hold its own timer
  const member = await request.put(`${oct}/api/devices/${otherId}/sleep-timer`, {
    data: { minutes: 5 },
  });
  expect(member.status()).toBeGreaterThanOrEqual(400);

  const set = await request.put(`${oct}/api/devices/${testId}/sleep-timer`, {
    data: { minutes: 1 },
  });
  expect((await set.json()).devices).toEqual([testId, otherId]);
  for (const id of [testId, otherId]) {
    await expect.poll(() => source(id), { timeout: 100000, intervals: [5000] }).toBe("STANDBY");
    await expect.poll(() => volume(id), { timeout: 15000 }).toBe(1);
  }
  expect(await speaker(testId, "/getZone")).not.toContain("member");
});
