/// <reference types="node" />
/**
 * Real hardware: a speaker that is not set up for this OCT cannot play OCT's station; the play
 * dialog says so and points to the setup wizard.
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw); skips without CYPRESS_OCT_URL,
 * CYPRESS_HW_DEVICE_ID (the speaker under test, address from OCT's device list) and
 * CYPRESS_HW_TUNEIN_STATION (search term = result name). Assumes the speaker's margeURL does not
 * point at this OCT and skips when it does. Writes no speaker configuration.
 * The speaker must also be unable to fetch the station from this OCT (for example a test OCT it
 * cannot reach): a speaker that reaches the OCT host plays the Orion station although it is not
 * set up (seen 2026-12-09 with a reachable test OCT), and then no failure is shown.
 * Steps: idle check, volume 1; open "Durchsuchen", start the TuneIn station; the failure alert
 * must show the failure text plus the not-set-up sentence. Ends in STANDBY with volume 1.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const station = process.env.CYPRESS_HW_TUNEIN_STATION ?? "";
const FAILED = "Der Lautsprecher konnte das nicht abspielen.";
const NOT_SET_UP =
  "Dieser Lautsprecher ist noch nicht für OpenCloudTouch eingerichtet. Richte ihn zuerst mit dem Einrichtungsassistenten ein.";

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(
  !oct || !deviceId || !station,
  "needs CYPRESS_OCT_URL, _HW_DEVICE_ID, _HW_TUNEIN_STATION"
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

const margeUrl = (info: string) => info.match(/<margeURL>\s*([^<]*?)\s*</)?.[1] ?? "";

async function volumeOne(ip: string) {
  await speaker(ip, "/volume", "<volume>1</volume>");
  await expect
    .poll(async () => (await speaker(ip, "/volume")).match(/<actualvolume>(\d+)/)?.[1], {
      timeout: 10000,
    })
    .toBe("1");
}

test("a speaker not set up for OCT names the setup wizard when it cannot play", async ({
  page,
  request,
}) => {
  const { devices }: { devices: { device_id: string; ip: string }[] } = await (
    await request.get(`${oct}/api/devices`)
  ).json();
  const ip = devices.find((d) => d.device_id === deviceId)?.ip ?? "";
  expect(ip, "device in OCT's list").not.toBe("");

  // a. preconditions: margeURL not this OCT (same host and port), idle, volume 1
  const marge = margeUrl(await speaker(ip, "/info"));
  const own = new URL(oct);
  const pointsHere = (() => {
    try {
      const url = new URL(marge);
      return url.hostname === own.hostname && url.port === own.port;
    } catch {
      return false;
    }
  })();
  // Needs a speaker whose Marge URL does not point at this OCT yet: skipped otherwise.
  test.skip(pointsHere, "the speaker's margeURL points at this OCT; use a speaker not set up");
  const playing = /playStatus>(PLAY|BUFFERING)_STATE/.test(await speaker(ip, "/now_playing"));
  // Never starts over someone's playback: skipped while the speaker plays.
  test.skip(playing, "the speaker plays; run it when idle");
  await volumeOne(ip);

  try {
    // b. start one TuneIn station from the play dialog
    await page.goto(`${oct}/?device=${encodeURIComponent(deviceId)}`);
    await page.getByRole("button", { name: "Durchsuchen" }).first().click();
    const dialog = page.locator("dialog.dlg");
    await dialog.locator(".rs-src button", { hasText: "TuneIn" }).click();
    await dialog.locator('input[type="search"]').fill(station);
    await dialog
      .getByRole("button", { name: `${station} abspielen`, exact: true })
      .first()
      .click();

    // c. failure text plus the not-set-up sentence (the 502 or the speaker's source error)
    const alert = dialog.locator('[role="alert"]');
    await expect(alert).toContainText(FAILED, { timeout: 60000 });
    await expect(alert).toContainText(NOT_SET_UP);
    await expect(alert.getByRole("button", { name: "Erneut versuchen" })).toBeVisible();
  } finally {
    // d. STANDBY and volume 1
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
