/// <reference types="node" />
/**
 * Real hardware: a stereo pair starts what was chosen for the left speaker, also while the right
 * speaker is the master: a preset, "play now" and an alarm (GAP-44, re-test guide T58). Before,
 * the pair played the right speaker's preset of the slot, or its last item.
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL, CYPRESS_HW_DEVICE_ID (left), CYPRESS_HW_OTHER_DEVICE_ID (right),
 * CYPRESS_HW_STEREO=1 and CYPRESS_HW_PRESET, a slot with a radio preset on the left speaker that
 * is empty on the right one.
 *
 * Before: both speakers set up with this OCT (wizard-pairing.spec.ts with
 * CYPRESS_HW_STAY_PAIRED=1), no pair, standby. Selecting AUX on the right speaker moves the master
 * role to it. After: pair and test preset removed, volume 1, standby; the speakers stay set up with
 * this OCT (stereo-pair-event.spec.ts restores them).
 */
import { expect, test, type APIRequestContext } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const left = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const right = process.env.CYPRESS_HW_OTHER_DEVICE_ID ?? "";
const slot = Number(process.env.CYPRESS_HW_PRESET ?? 0);
const OTHER = "OCT test right";
const NOW = "OCT test now";
const STREAM = "https://liveradio.swr.de/sw282p3/swr3/play.mp3";

// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(
  !oct || !left || !right || process.env.CYPRESS_HW_STEREO !== "1" || slot < 1 || slot > 6,
  "needs CYPRESS_OCT_URL, _HW_DEVICE_ID, _HW_OTHER_DEVICE_ID, _HW_STEREO=1 and _HW_PRESET"
);
test.setTimeout(600000);

const ips: Record<string, string> = {};

async function speaker(id: string, path: string, body?: string): Promise<string> {
  const res = await fetch(`http://${ips[id]}:8090${path}`, {
    method: body ? "POST" : "GET",
    body,
    signal: AbortSignal.timeout(8000),
  });
  return res.text();
}
const first = (xml: string, pattern: RegExp) => pattern.exec(xml)?.[1] ?? "";
const source = async (id: string) => first(await speaker(id, "/now_playing"), /source="([^"]*)"/);
const playing = async () => first(await speaker(left, "/now_playing"), /<itemName>([^<]*)/);
const volume = async (id: string) =>
  Number(first(await speaker(id, "/volume"), /<actualvolume>(\d+)/));
/** Volume 1 on both, read back for two seconds: a wake may raise it once more after the first set. */
async function quiet() {
  let since = Date.now();
  await expect
    .poll(
      async () => {
        for (const id of [left, right]) {
          if ((await volume(id)) === 1) continue;
          await speaker(id, "/volume", "<volume>1</volume>");
          since = Date.now();
        }
        return Date.now() - since;
      },
      { message: "volume 1 on both speakers", timeout: 15000, intervals: [250] }
    )
    .toBeGreaterThan(2000);
}

/** The firmware wakes both speakers at its turn-on volume; OCT sets it back within a second. */
async function volumeIsKept(what: string) {
  for (const id of [left, right]) {
    await expect.poll(() => volume(id), { message: what, timeout: 5000 }).toBe(1);
  }
}

/** One POWER key for both: the other speaker of a pair follows a moment later, and a second key
 * would wake the pair again. Without a pair each speaker gets its own. */
async function toStandby() {
  const on = async () => {
    const sources = [await source(right), await source(left)];
    return [right, left].filter((_, i) => sources[i] !== "STANDBY");
  };
  for (let round = 0; round < 2; round++) {
    const [id] = await on();
    if (!id) break;
    for (const state of ["press", "release"]) {
      await speaker(id, "/key", `<key state="${state}" sender="Gabbo">POWER</key>`);
    }
    await expect
      .poll(async () => (await on()).length, { timeout: 15000 })
      .toBe(0)
      .catch(() => undefined);
  }
  expect(await on(), "speakers still on").toEqual([]);
  await quiet();
}

/** AUX is local use of the right speaker: it takes the master role and keeps it in standby. */
async function rightBecomesMaster() {
  await speaker(right, "/select", '<ContentItem source="AUX" sourceAccount="AUX"/>');
  await quiet();
  const master = async () => first(await speaker(left, "/getGroup"), /<masterDeviceId>([^<]*)/);
  await expect.poll(master, { timeout: 15000 }).toBe(right);
  await toStandby();
  expect(await master(), "master in standby").toBe(right);
}

async function removePairs(request: APIRequestContext) {
  for (const pair of await (await request.get(`${oct}/api/stereo-pairs`)).json()) {
    await request.delete(`${oct}/api/stereo-pairs/${pair.id}`);
  }
}

test("a pair with a moved master plays what was chosen for the left speaker", async ({
  request,
}) => {
  for (const id of [left, right]) {
    ips[id] = (await (await request.get(`${oct}/api/devices/${id}`)).json()).ip;
    expect(await speaker(id, "/info"), `${id} set up with this OCT`).toContain(new URL(oct).host);
    // Never starts over someone's playback: skipped unless the speaker is in standby.
    test.skip((await source(id)) !== "STANDBY", `${id} plays`);
  }
  const item = new RegExp(`<preset id="${slot}"[\\s\\S]*?<itemName>([^<]*)`);
  const wanted = first(await speaker(left, "/presets"), item);
  expect(wanted, `radio preset ${slot} on the left speaker`).not.toBe("");
  expect(await speaker(right, "/presets"), `slot ${slot} of the right speaker`).not.toContain(
    `<preset id="${slot}"`
  );

  await quiet();
  try {
    const stored = await request.post(`${oct}/api/presets/set`, {
      data: {
        device_id: right,
        preset_number: slot,
        station_uuid: "oct-hardware-test",
        station_name: OTHER,
        station_url: STREAM,
      },
    });
    expect(stored.status()).toBe(201);
    const started = await request.post(`${oct}/api/stereo-pairs`, {
      data: { left_device_id: left, right_device_id: right, name: "OCT GAP-44 test" },
    });
    const { operation_id } = await started.json();
    await expect
      .poll(
        async () =>
          (await (await request.get(`${oct}/api/stereo-pairs/operations/${operation_id}`)).json())
            .state,
        { timeout: 120000, intervals: [2000] }
      )
      .toBe("succeeded");

    await rightBecomesMaster();
    await request.post(`${oct}/api/devices/${left}/key?key=PRESET_${slot}&state=both`);
    await expect.poll(playing, { timeout: 30000 }).toBe(wanted);
    await volumeIsKept("volume kept after the preset");

    // another item last, so "the last item" and "the chosen one" differ
    await toStandby();
    await request.post(`${oct}/api/devices/${left}/play`, {
      data: { kind: "radio", name: NOW, stream_url: STREAM },
    });
    await expect.poll(playing, { timeout: 30000 }).toBe(NOW);
    await volumeIsKept("volume kept after play now");

    await toStandby();
    const at = new Date(Date.now() + 90000); // never in the minute it is saved in
    const alarm = await request.post(`${oct}/api/alarms`, {
      data: {
        device_id: left,
        time: at.toTimeString().slice(0, 5),
        preset: slot,
        time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
    });
    expect(alarm.status(), await alarm.text()).toBe(201);
    await expect.poll(playing, { timeout: 150000, intervals: [2000] }).toBe(wanted);
    await volumeIsKept("volume kept after the alarm");
  } finally {
    for (const alarm of (await (await request.get(`${oct}/api/alarms`)).json()).alarms) {
      if (alarm.device_id === left) await request.delete(`${oct}/api/alarms/${alarm.id}`);
    }
    await toStandby();
    await removePairs(request);
    await request.delete(`${oct}/api/presets/${right}/${slot}`);
    await quiet();
  }
});
