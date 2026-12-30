/// <reference types="node" />
/**
 * Real hardware: OCT keeps its stored presets while the speaker uses another Marge server.
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw); skips without CYPRESS_OCT_URL,
 * CYPRESS_HW_DEVICE_ID, CYPRESS_HW_REBOOT=1 (it reboots the speaker twice) and
 * CYPRESS_HW_DOCKER (command prefix that runs docker on the TEST OCT's host, e.g.
 * "ssh <user>@<host> docker"); CYPRESS_HW_CONTAINER names the test container.
 * Skips when the speaker plays; sets volume 1 first. Needs stored presets in OCT and the speaker's
 * margeURL pointing at this OCT. Steps: snapshot OCT's presets and the margeURL; point the
 * speaker's URLs at an unused address with the wizard's modify-config (as step 5 does), reboot,
 * open the device page (GET presets) and click "Vom Gerät laden" (POST sync); the page shows the
 * kept-presets hint, OCT's presets stay unchanged and the container log has the gate line for the
 * device without the foreign address.
 * The finally block points the speaker back at the original URL and reboots; the presets are
 * still intact after a sync. Ends in STANDBY with volume 1.
 */
import { execSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const reboot = process.env.CYPRESS_HW_REBOOT === "1";
const docker = process.env.CYPRESS_HW_DOCKER ?? "";
const container = process.env.CYPRESS_HW_CONTAINER ?? "opencloudtouch-test";
const BOOT_MS = 300000; // reboot plus the speaker's first /info
const FOREIGN = "http://192.0.2.1:7777"; // TEST-NET-1, never an OCT
const GATE = `Speaker ${deviceId} does not use this OCT as its Marge server`;
const KEPT_TITLE = "Gespeicherte Presets bleiben unverändert";

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(
  !oct || !deviceId || !reboot || !docker,
  "needs CYPRESS_OCT_URL, _HW_DEVICE_ID, _HW_REBOOT=1, _HW_DOCKER"
);
test.setTimeout(2 * BOOT_MS + 300000);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function speaker(ip: string, path: string, body?: string): Promise<string> {
  try {
    const res = await fetch(`http://${ip}:8090${path}`, {
      method: body === undefined ? "GET" : "POST",
      body,
      signal: AbortSignal.timeout(5000),
    });
    return res.ok ? await res.text() : "";
  } catch {
    return ""; // rebooting
  }
}

const margeUrl = (info: string) => info.match(/<margeURL>\s*([^<]*?)\s*</)?.[1] ?? "";

/** Test container log since `since` (stdout and stderr). Read-only. */
const log = (since: Date) =>
  execSync(`${docker} logs --since ${since.toISOString()} ${container} 2>&1`, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });

/** OCT's stored presets by slot, item and source (timestamps change on every import). */
async function stored(request: APIRequestContext): Promise<string[]> {
  const res = await request.get(`${oct}/api/presets/${deviceId}`);
  expect(res.ok(), "GET presets").toBe(true);
  const rows: {
    preset_number: number;
    station_name: string;
    station_url: string;
    source: string;
  }[] = await res.json();
  return rows.map((p) => [p.preset_number, p.station_name, p.station_url, p.source].join("|"));
}

/** Points the speaker's Marge/BMX URLs at `target` (wizard step 5), reboots, waits for /info. */
async function pointSpeakerAt(request: APIRequestContext, ip: string, target: string) {
  const res = await request.post(`${oct}/api/setup/wizard/modify-config`, {
    data: { device_ip: ip, target_addr: target },
  });
  expect(res.ok() && (await res.json()).success, `modify-config -> ${target}`).toBe(true);
  expect((await request.post(`${oct}/api/setup/wizard/reboot-device`, { data: { ip } })).ok()).toBe(
    true
  );
  const t0 = Date.now();
  while ((await speaker(ip, "/info")) && Date.now() - t0 < 60000) await sleep(2000);
  await expect
    .poll(async () => margeUrl(await speaker(ip, "/info")).replace(/\/$/, ""), {
      timeout: BOOT_MS,
      intervals: [10000],
    })
    .toBe(target);
}

/** Opens the device page (GET presets) and clicks "Presets vom Lautsprecher laden" (POST sync). */
async function loadFromSpeaker(page: Page) {
  await page.goto(`${oct}/?device=${encodeURIComponent(deviceId)}`);
  const sync = page.waitForResponse(
    (r) => r.url().endsWith(`/api/presets/${deviceId}/sync`) && r.request().method() === "POST"
  );
  await page.locator(".rp-sync").click();
  // stored presets are replaced only after a yes
  await page.getByTestId("confirm-dialog-confirm").click();
  expect((await sync).status(), "POST sync answers 200").toBe(200);
}

test("stored presets survive a speaker that uses another Marge server", async ({
  page,
  request,
}) => {
  const { devices }: { devices: { device_id: string; ip: string }[] } = await (
    await request.get(`${oct}/api/devices`)
  ).json();
  const ip = devices.find((d) => d.device_id === deviceId)?.ip ?? "";
  expect(ip, "device in OCT's list").not.toBe("");

  // a. idle check, volume 1, snapshot
  const playing = /playStatus>(PLAY|BUFFERING)_STATE/.test(await speaker(ip, "/now_playing"));
  // Never starts over someone's playback: skipped while the speaker plays.
  test.skip(playing, "the speaker plays; run it when idle");
  await speaker(ip, "/volume", "<volume>1</volume>");
  await expect
    .poll(async () => (await speaker(ip, "/volume")).match(/<actualvolume>(\d+)/)?.[1], {
      timeout: 10000,
    })
    .toBe("1");
  const original = margeUrl(await speaker(ip, "/info")).replace(/\/$/, "");
  expect(original, "speaker has a margeURL").not.toBe("");
  const before = await stored(request);
  expect(before.length, "OCT stores presets for the speaker").toBeGreaterThan(0);

  try {
    // b. foreign Marge server: GET + POST sync keep OCT's presets, one gate line per import
    await pointSpeakerAt(request, ip, FOREIGN);
    const since = new Date(Date.now() - 5000);
    await loadFromSpeaker(page);
    await expect(page.getByTestId("sync-result"), "kept-presets notice").toContainText(KEPT_TITLE);
    let text = "";
    await expect
      .poll(() => (text = log(since)).includes(GATE), { timeout: 30000, intervals: [2000] })
      .toBe(true);
    expect(text.includes("192.0.2.1"), "no foreign address in the log").toBe(false);
    expect(await stored(request), "OCT presets unchanged").toEqual(before);
  } finally {
    // c. back to this OCT (the URL the wizard wrote before)
    await pointSpeakerAt(request, ip, original);
  }

  // d. this OCT again: the sync imports and the presets are still intact
  const since = new Date(Date.now() - 5000);
  await loadFromSpeaker(page);
  await expect.poll(() => stored(request), { timeout: 30000, intervals: [2000] }).toEqual(before);
  expect(log(since).includes(GATE), "no gate line for this OCT").toBe(false);

  // e. STANDBY and volume 1
  if (!(await speaker(ip, "/now_playing")).includes('source="STANDBY"')) {
    for (const state of ["press", "release"])
      await speaker(ip, "/key", `<key state="${state}" sender="Gabbo">POWER</key>`);
  }
  await speaker(ip, "/volume", "<volume>1</volume>");
  await expect
    .poll(async () => (await speaker(ip, "/now_playing")).includes('source="STANDBY"'), {
      timeout: 20000,
    })
    .toBe(true);
  await expect
    .poll(async () => (await speaker(ip, "/volume")).match(/<actualvolume>(\d+)/)?.[1], {
      timeout: 10000,
    })
    .toBe("1");
});
