/// <reference types="node" />
/**
 * Real hardware: Marge and BMX answers checked against the firmware (GAP-10, GAP-12, GAP-13,
 * GAP-15; re-test guide T28, T30, T31).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL (the LAN address the speaker reaches), CYPRESS_HW_DEVICE_ID,
 * CYPRESS_HW_MARGE=1 and OCT_HW_SPEAKER_IP (read-only `logread` through
 * apps/backend/scripts/hw_speaker.py).
 *
 * Before: the speaker is set up with this OCT (wizard-pairing.spec.ts with
 * CYPRESS_HW_STAY_PAIRED=1). Changes: its support upload goes to OCT, which discards it; the
 * HTTPS test plays a public HTTPS radio stream at volume 1 for about 20 s, then standby.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const ip = process.env.OCT_HW_SPEAKER_IP ?? "";
const enabled = process.env.CYPRESS_HW_MARGE === "1";
const backendDir = path.resolve(import.meta.dirname, "../../../backend");
const python = process.env.CYPRESS_HW_PYTHON ?? "python";

// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(
  !oct || !deviceId || !ip || !enabled,
  "needs CYPRESS_OCT_URL, _HW_DEVICE_ID, _HW_MARGE=1, OCT_HW_SPEAKER_IP"
);

const logread = (pattern: string) =>
  execFileSync(python, ["scripts/hw_speaker.py", "run", `logread | grep '${pattern}' | tail -1`], {
    cwd: backendDir,
    encoding: "utf8",
    timeout: 120000,
  });

test("the speaker's support upload succeeds against OCT", async ({ request }) => {
  const info = await (await fetch(`http://${ip}:8090/info`)).text();
  expect(info, "speaker set up with this OCT").toContain(new URL(oct).host);

  const before = logread("SendCustomerSupportMessageCB");
  expect((await fetch(`http://${ip}:8090/pushCustomerSupportInfoToMarge`)).ok).toBe(true);
  // Before Milestone 7: "SendCustomerSupportMessageCB Failed with status = 404"
  await expect
    .poll(() => logread("SendCustomerSupportMessageCB"), { timeout: 30000, intervals: [3000] })
    .not.toBe(before);
  expect(logread("SendCustomerSupportMessageCB")).toContain("Success with status = 200");

  // Firmware OAuth/proxy paths no longer get the frontend's 200 HTML
  const oauth = await request.get(`${oct}/oauth/token`);
  expect(oauth.status()).toBe(404);
  expect(oauth.headers()["content-type"]).toContain("application/json");
});

test("the speaker accepted OCT's auth-server answer at its last boot", () => {
  // GAP-12: "Failed with status" would mean a rejection
  const line = logread("AuthServerInfoRequestCB");
  expect(line, "speaker booted against this OCT since its log rotated").not.toBe("");
  expect(line).not.toContain("Failed");
  // The Authorization header arrived: the speaker logs the token it stores (OCT's is no secret)
  expect(logread("HandleAuthServerInfoRequestSuccessCB")).toContain("opencloudtouch");
});

test("the speaker and OCT agree on its name after a boot", async ({ request }) => {
  // GAP-08: /full carries the name OCT knows and the speaker takes over a different one
  const info = await (await fetch(`http://${ip}:8090/info`)).text();
  const { devices } = await (await request.get(`${oct}/api/devices`)).json();
  const known = devices.find((d: { device_id: string }) => d.device_id === deviceId);
  expect(known.name).not.toBe("");
  expect(info).toContain(`<name>${known.name}</name>`);
});

test("an HTTPS stream plays without a rewrite to HTTP", async () => {
  // An Orion custom station; OCT decodes padded url-safe base64
  const orion = (streamUrl: string) => {
    const data = Buffer.from(JSON.stringify({ streamUrl, name: "OCT test", imageUrl: "" }))
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_");
    return `${oct}/core02/svc-bmx-adapter-orion/prod/orion/station?data=${data}`;
  };
  const select = (loc: string) =>
    fetch(`http://${ip}:8090/select`, {
      method: "POST",
      body: `<ContentItem source="LOCAL_INTERNET_RADIO" type="stationurl" location="${loc}" sourceAccount=""><itemName>OCT HTTPS test</itemName></ContentItem>`,
    });
  const volume1 = () =>
    fetch(`http://${ip}:8090/volume`, { method: "POST", body: "<volume>1</volume>" });
  const nowPlaying = async () => (await fetch(`http://${ip}:8090/now_playing`)).text();
  // Never starts over someone's playback: skipped unless the speaker is in standby.
  test.skip(!(await nowPlaying()).includes('source="STANDBY"'), "speaker in use");
  try {
    // Wake on an unreachable stream first: the firmware raises the volume when it wakes
    await select(orion("http://192.0.2.1/x")); // TEST-NET address: silent
    await new Promise((r) => setTimeout(r, 3000));
    await volume1();
    await select(orion("https://stream.radioparadise.com/mp3-128")); // public HTTPS
    await new Promise((r) => setTimeout(r, 3000));
    await volume1();
    await expect.poll(nowPlaying, { timeout: 30000, intervals: [2000] }).toContain("PLAY_STATE");
    expect(await nowPlaying()).toContain('source="LOCAL_INTERNET_RADIO"');
  } finally {
    await volume1();
    for (const state of ["press", "release"]) {
      await fetch(`http://${ip}:8090/key`, {
        method: "POST",
        body: `<key state="${state}" sender="Gabbo">POWER</key>`,
      });
    }
  }
});
