/// <reference types="node" />
/**
 * Real hardware: the speaker's Marge token identifies it on /full (T52, T53).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw); skips without CYPRESS_OCT_URL,
 * CYPRESS_HW_DEVICE_ID, CYPRESS_HW_REBOOT=1 (it reboots the speaker twice) and
 * CYPRESS_HW_DOCKER (command prefix that runs docker on the TEST OCT's host, e.g.
 * "ssh <user>@<host> docker"); CYPRESS_HW_CONTAINER names the test container.
 * Skips when the speaker plays. Steps: snapshot /info, /presets, /sources; reboot through the
 * wizard header button; expect the same account, presets and sources and, in the container log
 * since the reboot, "resolved by token" for the device, no "Handing token", no clear-text token.
 * setMargeAccount with the same account: AddDevice 201 with Credentials, still resolved by token.
 * Device IP in the test DB set to a wrong value (single UPDATE), reboot via OCT's wizard reboot
 * endpoint (the header button would use the wrong IP): still resolved by token, own presets; OCT
 * stores the real IP again (asserted); the finally block only restores it if that failed. Ends in STANDBY with volume 1. The log and DB are read and written with
 * "docker logs" / "docker exec"; nothing on the speaker is written over SSH.
 */
import { execSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const reboot = process.env.CYPRESS_HW_REBOOT === "1";
const docker = process.env.CYPRESS_HW_DOCKER ?? "";
const container = process.env.CYPRESS_HW_CONTAINER ?? "opencloudtouch-test";
const BOOT_MS = 300000; // reboot plus the speaker's first /full
const WRONG_IP = "192.0.2.1"; // TEST-NET-1, never a speaker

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

/** Presets by id/location/itemName and sources by source/account/status (timestamps differ). */
const presetKey = (xml: string) =>
  (xml.match(/<preset id="\d+"[\s\S]*?<\/preset>/g) ?? []).map((p) =>
    [/id="(\d+)"/, /location="([^"]*)"/, /<itemName>([^<]*)/].map((r) => p.match(r)?.[1]).join("|")
  );
const sourceKey = (xml: string) =>
  (xml.match(/<sourceItem [^>]*>/g) ?? [])
    .map((s) =>
      [/source="(\w+)"/, /sourceAccount="([^"]*)"/, /status="(\w+)"/]
        .map((r) => s.match(r)?.[1])
        .join("|")
    )
    .sort();
const account = (info: string) => info.match(/<margeAccountUUID>(\d*)</)?.[1] ?? "";

/** Test container log since `since` (stdout and stderr). Read-only. */
const log = (since: Date) =>
  execSync(`${docker} logs --since ${since.toISOString()} ${container} 2>&1`, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });

/** One SQL statement in the test container's DB; returns the rows. */
function sql(statement: string, params: string[]): string[][] {
  const script = [
    "import json, os, sqlite3",
    'c = sqlite3.connect(os.environ["OCT_DB_PATH"])',
    `print(json.dumps(c.execute(${JSON.stringify(statement)}, ${JSON.stringify(params)}).fetchall()))`,
    "c.commit()",
  ].join("\n");
  return JSON.parse(
    execSync(`${docker} exec -i ${container} python -`, { input: script, encoding: "utf8" })
  );
}

/** Waits until the speaker went down and its first /full after the boot was answered. */
async function waitBoot(ip: string, since: Date, pattern: RegExp): Promise<string> {
  // The window may hold a match of the previous step (AddDevice): wait for a new one.
  const all = new RegExp(pattern.source, "g");
  const count = (t: string) => t.match(all)?.length ?? 0;
  const before = count(log(since));
  const t0 = Date.now();
  while ((await speaker(ip, "/info")) && Date.now() - t0 < 60000) await sleep(2000);
  let text = "";
  await expect
    .poll(() => count((text = log(since))) > before, { timeout: BOOT_MS, intervals: [10000] })
    .toBe(true);
  return text;
}

/** Marge lines of this device: no handed token, no clear-text token, `path` used. */
function checkLog(text: string, token: string, path: RegExp) {
  expect(text, "a 'resolved by token' line").toMatch(
    new RegExp(`resolved by token: device ${deviceId}`)
  );
  expect(text, "no other resolution").not.toMatch(
    new RegExp(`resolved by (ip|none)[^\\n]*${deviceId}`)
  );
  expect(text, "no Handing token").not.toContain(`to device ${deviceId}`);
  expect(text.includes(token), "no clear-text token in the log").toBe(false);
  expect(text).toMatch(path);
}

async function rebootFromWizard(page: Page) {
  await page.goto(`${oct}/setup-wizard?deviceId=${deviceId}`);
  await page.locator(".device-reboot-btn").click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Gerät neu starten" }).click();
  await expect(page.locator(".device-reboot-btn")).toContainText("Neustart-Befehl gesendet");
}

test("the Marge token identifies the speaker after reboots, AddDevice and a wrong IP", async ({
  page,
  request,
}) => {
  const { devices }: { devices: { device_id: string; ip: string }[] } = await (
    await request.get(`${oct}/api/devices`)
  ).json();
  const ip = devices.find((d) => d.device_id === deviceId)?.ip ?? "";
  expect(ip, "device in OCT's list").not.toBe("");

  // a. idle check and snapshot
  const playing = /playStatus>(PLAY|BUFFERING)_STATE/.test(await speaker(ip, "/now_playing"));
  // Never starts over someone's playback: skipped while the speaker plays.
  test.skip(playing, "the speaker plays; run it when idle");
  const acc = account(await speaker(ip, "/info"));
  const presets = presetKey(await speaker(ip, "/presets"));
  const sources = sourceKey(await speaker(ip, "/sources"));
  expect(acc, "speaker has a Marge account").not.toBe("");
  const token = () =>
    sql("SELECT marge_token FROM devices WHERE device_id = ?", [deviceId])[0]?.[0] ?? "";
  const resolved = new RegExp(`resolved by \\w+: device ${deviceId}`);
  // Media servers come back READY a while after the boot.
  const same = () =>
    expect
      .poll(
        async () => [
          account(await speaker(ip, "/info")),
          presetKey(await speaker(ip, "/presets")),
          sourceKey(await speaker(ip, "/sources")),
        ],
        { timeout: 180000, intervals: [5000] }
      )
      .toEqual([acc, presets, sources]);

  // b./c. reboot through the wizard header, compare, check the log
  let since = new Date(Date.now() - 5000);
  await rebootFromWizard(page);
  let text = await waitBoot(ip, since, resolved);
  await same();
  checkLog(log(since), token(), resolved);

  // d. AddDevice: setMargeAccount with the same account (no boseServer, margeURL unchanged)
  since = new Date(Date.now() - 5000);
  const pair = `<PairDeviceWithAccount><accountId>${acc}</accountId><userAuthToken>oct-hw-test</userAuthToken></PairDeviceWithAccount>`;
  expect(await speaker(ip, "/setMargeAccount", pair), "setMargeAccount accepted").not.toBe("");
  const addDevice = new RegExp(
    `AddDevice ${deviceId} in account ${acc}[\\s\\S]*resolved by \\w+: device ${deviceId}`
  );
  await expect
    .poll(() => addDevice.test((text = log(since))), { timeout: 90000, intervals: [5000] })
    .toBe(true);
  checkLog(text, token(), new RegExp(`POST /streaming/account/${acc}/device/ HTTP/1.1" 201`));
  await same();

  // e. wrong IP in OCT's DB: the token identifies the caller, OCT corrects the IP
  try {
    sql("UPDATE devices SET ip = ? WHERE device_id = ?", [WRONG_IP, deviceId]);
    since = new Date(Date.now() - 5000);
    const res = await request.post(`${oct}/api/setup/wizard/reboot-device`, { data: { ip } });
    expect(res.ok(), "OCT reboot endpoint").toBe(true);
    text = await waitBoot(ip, since, resolved);
    expect(
      sql("SELECT ip FROM devices WHERE device_id = ?", [deviceId])[0]?.[0],
      "OCT stored the speaker's real IP again"
    ).toBe(ip);
    expect(text, "IP update logged").toContain("IP updated");
    checkLog(text, token(), resolved);
    await same();
  } finally {
    sql("UPDATE devices SET ip = ? WHERE device_id = ?", [ip, deviceId]); // safety net
  }

  // f. STANDBY and volume 1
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
