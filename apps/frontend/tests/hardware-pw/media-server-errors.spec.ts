/// <reference types="node" />
/**
 * Real hardware: a media server track the speaker cannot play shows the cause on the Devices page
 * (W12, GAP-37): a deleted file (3101, then 1651) and a server that sends no data (1654, 3103).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw); skips without CYPRESS_OCT_URL,
 * CYPRESS_HW_DEVICE_ID and CYPRESS_HW_DLNA_SERVER_ID (a test media server registered on the
 * speaker). Each case skips without its object id: CYPRESS_HW_DLNA_MISSING_OBJECT_ID (a track
 * whose file was deleted on the server, the server answers 404) and CYPRESS_HW_DLNA_SILENT_OBJECT_ID
 * (a track the server accepts but never sends). Writes no speaker configuration.
 * Steps: idle check, volume 1; open the device, play the track through OCT's play API; the
 * Devices page alert must name the cause. Ends in STANDBY with volume 1.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const serverId = process.env.CYPRESS_HW_DLNA_SERVER_ID ?? "";

const CASES = [
  {
    name: "a deleted file says the file is no longer on the media server",
    objectId: process.env.CYPRESS_HW_DLNA_MISSING_OBJECT_ID ?? "",
    title: "Datei nicht auf dem Medienserver",
  },
  {
    name: "a silent server says the media server does not answer",
    objectId: process.env.CYPRESS_HW_DLNA_SILENT_OBJECT_ID ?? "",
    title: "Medienserver antwortet nicht",
  },
];

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(
  !oct || !deviceId || !serverId,
  "needs CYPRESS_OCT_URL, _HW_DEVICE_ID, _HW_DLNA_SERVER_ID"
);
test.setTimeout(180000);

async function speaker(ip: string, path: string, body?: string): Promise<string> {
  try {
    const res = await fetch(`http://${ip}:8090${path}`, {
      method: body === undefined ? "GET" : "POST",
      body,
      signal: AbortSignal.timeout(5000),
    });
    return res.ok ? await res.text() : "";
  } catch {
    return "";
  }
}

async function volumeOne(ip: string) {
  await speaker(ip, "/volume", "<volume>1</volume>");
  await expect
    .poll(async () => (await speaker(ip, "/volume")).match(/<actualvolume>(\d+)/)?.[1], {
      timeout: 10000,
    })
    .toBe("1");
}

for (const c of CASES) {
  test(c.name, async ({ page, request }) => {
    // Needs the object id of this case in the environment: skipped otherwise.
    test.skip(!c.objectId, "needs the object id of this case");
    const { devices }: { devices: { device_id: string; ip: string }[] } = await (
      await request.get(`${oct}/api/devices`)
    ).json();
    const ip = devices.find((d) => d.device_id === deviceId)?.ip ?? "";
    expect(ip, "device in OCT's list").not.toBe("");
    const playing = /playStatus>(PLAY|BUFFERING)_STATE/.test(await speaker(ip, "/now_playing"));
    // Never starts over someone's playback: skipped while the speaker plays.
    test.skip(playing, "the speaker plays; run it when idle");
    await volumeOne(ip);

    try {
      await page.goto(`${oct}/?device=${encodeURIComponent(deviceId)}`);
      const play = await request.post(`${oct}/api/devices/${encodeURIComponent(deviceId)}/play`, {
        data: {
          kind: "dlna",
          server_id: serverId,
          object_id: c.objectId,
          is_container: false,
          name: "W12 test track",
        },
      });
      expect(play.status(), "the speaker accepts the select").toBe(202);

      // The speaker retries for up to ~20 s before it reports the error.
      const notice = page.getByTestId("source-error");
      await expect(notice).toContainText(c.title, { timeout: 90000 });
      // an error, bound to this speaker: severity word and the speaker's name (T69)
      await expect(notice).toHaveAttribute("role", "alert");
      await expect(notice).toContainText("Fehler");
      const { name } = await (
        await request.get(`${oct}/api/devices/${encodeURIComponent(deviceId)}`)
      ).json();
      await expect(notice).toContainText(name);
    } finally {
      if (!(await speaker(ip, "/now_playing")).includes('source="STANDBY"')) {
        for (const state of ["press", "release"])
          await speaker(ip, "/key", `<key state="${state}" sender="Gabbo">POWER</key>`);
      }
      await expect
        .poll(async () => (await speaker(ip, "/now_playing")).includes('source="STANDBY"'), {
          timeout: 20000,
        })
        .toBe(true);
      await volumeOne(ip);
    }
  });
}
