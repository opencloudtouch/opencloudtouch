/// <reference types="node" />
/**
 * Real hardware: the picture of a preset stored on the speaker itself reaches OCT and is still
 * on the speaker after a reboot, when it takes its presets from OCT (GAP-18, re-test guide T56).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw); skips without CYPRESS_OCT_URL
 * (the LAN address the speaker reaches), CYPRESS_HW_DEVICE_ID, CYPRESS_HW_PRESET (an EMPTY slot),
 * OCT_HW_SPEAKER_IP and CYPRESS_HW_REBOOT=1.
 *
 * Before: the speaker is set up with this OCT (wizard-pairing.spec.ts with
 * CYPRESS_HW_STAY_PAIRED=1) and in standby. Plays nothing; stores one preset through the speaker's
 * own API, reboots the speaker once, empties the slot again; ends with volume 1 in standby.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const slot = Number(process.env.CYPRESS_HW_PRESET ?? "0");
const ip = process.env.OCT_HW_SPEAKER_IP ?? "";
const reboot = process.env.CYPRESS_HW_REBOOT === "1";
const BOOT_MS = 240000;
const ART = "http://img.example.org/oct-preset-art.png";
const device = `${oct}/api/devices/${encodeURIComponent(deviceId)}`;

// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(
  !oct || !deviceId || !ip || !(slot >= 1 && slot <= 6) || !reboot,
  "needs CYPRESS_OCT_URL, _HW_DEVICE_ID, _HW_PRESET, _HW_REBOOT=1, OCT_HW_SPEAKER_IP"
);
test.setTimeout(BOOT_MS + 180000);

const get = async (path: string) =>
  (await fetch(`http://${ip}:8090${path}`, { signal: AbortSignal.timeout(5000) })).text();
const post = (path: string, body: string) =>
  fetch(`http://${ip}:8090${path}`, { method: "POST", body, signal: AbortSignal.timeout(10000) });
/** The slot as the speaker lists it, "" when it is empty. */
const speakerSlot = async () =>
  (await get("/presets")).match(new RegExp(`<preset id="${slot}".*?</preset>`, "s"))?.[0] ?? "";

test("the picture of a preset stored on the speaker survives a reboot", async ({ request }) => {
  expect(await get("/info"), "speaker set up with this OCT").toContain(new URL(oct).host);
  // Never starts over someone's playback: skipped unless the speaker is in standby.
  test.skip(!(await get("/now_playing")).includes('source="STANDBY"'), "speaker in use");
  expect(await speakerSlot(), "the slot must be empty").toBe("");

  // The picture is only in <containerArt>, not in OCT's own station data
  const data = Buffer.from(
    JSON.stringify({ streamUrl: "http://radio.example.org/s.mp3", name: "OCT art", imageUrl: "" })
  )
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
  const location = `${oct}/core02/svc-bmx-adapter-orion/prod/orion/station?data=${data}`;

  try {
    const stored = await post(
      "/storePreset",
      `<preset id="${slot}" createdOn="0" updatedOn="0"><ContentItem source="LOCAL_INTERNET_RADIO" type="stationurl" location="${location}" sourceAccount="" isPresetable="true"><itemName>OCT art</itemName><containerArt>${ART}</containerArt></ContentItem></preset>`
    );
    expect(stored.ok).toBe(true);
    await expect
      .poll(
        async () => {
          const response = await request.get(
            `${oct}/api/presets/${encodeURIComponent(deviceId)}/${slot}`
          );
          return response.ok() ? (await response.json()).station_favicon : null;
        },
        { timeout: 30000, message: "OCT stored the picture the speaker sent" }
      )
      .toBe(ART);

    const rebootedAt = Date.now();
    expect((await request.post(`${device}/reboot`)).ok()).toBe(true);
    await expect
      .poll(() => get("/info").catch(() => "down"), { timeout: 90000, message: "goes down" })
      .toBe("down");
    await expect
      .poll(() => speakerSlot().catch(() => ""), { timeout: BOOT_MS, message: "back with slot" })
      .toContain("OCT art");
    // The speaker replaces its list by OCT's some seconds after the boot
    await new Promise((resolve) => setTimeout(resolve, 60000));
    console.log(`back after ${Math.round((Date.now() - rebootedAt) / 1000)} s`);
    expect(await speakerSlot()).toContain(`<containerArt>${ART}</containerArt>`);
  } finally {
    await post("/removePreset", `<preset id="${slot}"></preset>`);
    // The firmware raises the volume on boot (re-test guide 1.1)
    await post("/volume", "<volume>1</volume>");
  }
  await expect.poll(speakerSlot, { timeout: 15000 }).toBe("");
  expect(await get("/volume")).toContain("<actualvolume>1</actualvolume>");
  expect(await get("/now_playing")).toContain('source="STANDBY"');
});
