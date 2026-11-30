/// <reference types="node" />
/**
 * Real hardware: two open pages follow changes made on the speaker itself and in the other page,
 * and OCT's power button acts like the speaker's own power key.
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw); skips without CYPRESS_OCT_URL,
 * CYPRESS_HW_DEVICE_ID and CYPRESS_HW_PRESET (a RADIO preset slot on the speaker). Writes to the
 * speaker: volume 1-2, plays that preset, standby. Speaker-side changes go straight to the
 * speaker's own API (port 8090, address from OCT's device list), not through OCT.
 * Bounds: phase 1 two-browser latency p90 was below 300 ms; the checks allow 3 s (the spec's
 * limits are 1 s for volume and 2 s for the rest, plus margin for a loaded test host).
 */
import { expect, test, type Page } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const slot = Number(process.env.CYPRESS_HW_PRESET);
const SYNC_MS = 3000;
const START_MS = 60000; // a speaker may need 10-20 s to start a stream

const card = '[data-test="device-card"]';
const row = `[data-testid="preset-${slot}"]`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let speaker = "";

async function speakerCall(path: string, body?: string): Promise<string> {
  const res = await fetch(`${speaker}${path}`, body ? { method: "POST", body } : undefined);
  if (!res.ok) throw new Error(`speaker ${path} -> ${res.status}`);
  return res.text();
}
const nowPlaying = async () => {
  const xml = await speakerCall("/now_playing");
  const attr = (name: string) =>
    xml.match(new RegExp(`<ContentItem[^>]*\\s${name}="([^"]*)"`))?.[1] ?? "";
  return {
    source: attr("source"),
    location: attr("location"),
    state: xml.match(/<playStatus>(\w+)</)?.[1] ?? "",
  };
};
const volume = async () =>
  Number((await speakerCall("/volume")).match(/<actualvolume>(\d+)</)?.[1]);
const setVolume = (level: 1 | 2) => speakerCall("/volume", `<volume>${level}</volume>`);
async function powerKey() {
  for (const state of ["press", "release"])
    await speakerCall("/key", `<key state="${state}" sender="Gabbo">POWER</key>`);
}

/** Polls the speaker every 500 ms until check passes; returns the elapsed ms. */
async function waitForSpeaker(what: string, check: () => Promise<boolean>, timeout: number) {
  const t0 = Date.now();
  while (!(await check())) {
    if (Date.now() - t0 > timeout) throw new Error(`speaker: ${what} not within ${timeout} ms`);
    await sleep(500);
  }
  return Date.now() - t0;
}

/**
 * Both pages show the change within SYNC_MS; logs the time to the slower page. On a miss it
 * waits up to 30 s more and logs when (or whether) the pages caught up, then fails.
 */
async function bothShow(
  label: string,
  pages: Page[],
  selector: string,
  text?: string,
  t0 = Date.now() // when the change was triggered
) {
  const shown = (timeout: number) =>
    Promise.all(
      pages.map((p) =>
        text === undefined
          ? expect(p.locator(selector)).toBeVisible({ timeout })
          : expect(p.locator(selector)).toHaveText(text, { timeout })
      )
    );
  try {
    await shown(Math.max(0, t0 + SYNC_MS - Date.now()));
  } catch (e) {
    const late = await shown(30000).then(
      () => `after ${Date.now() - t0} ms`,
      () => "not within 30 s"
    );
    console.log(`${label}: MISSED ${SYNC_MS} ms, both pages ${late}`);
    throw e;
  }
  console.log(`${label}: both pages after ${Date.now() - t0} ms`);
}

test.skip(!oct || !deviceId || !(slot >= 1 && slot <= 6), "hardware env missing");

test("pages follow the speaker and each other; the power button acts like the power key", async ({
  browser,
}) => {
  const { devices } = (await (await fetch(`${oct}/api/devices`)).json()) as {
    devices: { device_id: string; ip: string }[];
  };
  const ip = devices.find((d) => d.device_id === deviceId)?.ip;
  if (!ip) throw new Error(`OCT does not list device ${deviceId}.`);
  speaker = `http://${ip}:8090`;

  const presets = await speakerCall("/presets");
  const item = presets.match(
    new RegExp(`<preset id="${slot}"[^>]*>\\s*(<ContentItem[\\s\\S]*?</ContentItem>)`)
  )?.[1];
  if (!item || /source="STORED_MUSIC"/.test(item))
    throw new Error(`Slot ${slot} must hold a radio preset.`);

  // Idle check: never start over someone's playback.
  const before = await nowPlaying();
  if (["PLAY_STATE", "BUFFERING_STATE"].includes(before.state))
    throw new Error(`Speaker plays ${before.source}: not starting over someone's playback.`);
  if (before.source !== "STANDBY")
    throw new Error(`Speaker is on (${before.source}): start from standby.`);

  // Volume 1 before any playback, through OCT as play-key.cy.ts does; read back on the speaker.
  const put = await fetch(`${oct}/api/devices/${encodeURIComponent(deviceId)}/volume`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ level: 1 }),
  });
  expect(put.ok, `OCT volume 1 -> ${put.status}`).toBe(true);
  await sleep(1000);
  if ((await volume()) !== 1) throw new Error("Speaker volume is not 1: aborting before playback.");
  if ((await nowPlaying()).source !== "STANDBY") {
    // shortcut: assumes a volume write that woke the speaker leaves it at volume 1 when it plays.
    await powerKey();
    await waitForSpeaker(
      "standby after the volume write",
      async () => (await nowPlaying()).source === "STANDBY",
      10000
    );
  }

  const [pageA, pageB] = await Promise.all(
    [0, 1].map(async () => (await browser.newContext()).newPage())
  );
  const pages = [pageA, pageB];
  try {
    await Promise.all(
      pages.map(async (p) => {
        await p.goto(`/?device=${encodeURIComponent(deviceId)}`);
        await expect(p.locator(`${card} .rp-power--off`)).toBeVisible({ timeout: 20000 });
      })
    );

    // 2. Source changed on the speaker: select the stored preset through the speaker's own API.
    const selectedAt = Date.now();
    await speakerCall("/select", item);
    const startMs = await waitForSpeaker(
      "preset playback",
      async () => ["PLAY_STATE", "BUFFERING_STATE"].includes((await nowPlaying()).state),
      START_MS
    );
    await setVolume(1); // right after the start: a woken speaker restores its power-on volume
    await waitForSpeaker("volume 1 read back", async () => (await volume()) === 1, 5000);
    console.log(`speaker started preset ${slot} after ${startMs} ms`);
    // Soft: a miss is reported at the end, the remaining checks still run.
    await bothShow(
      "speaker select -> on",
      pages,
      `${card} .rp-power--on`,
      undefined,
      selectedAt
    ).catch((e: Error) => expect.soft(e.message, "speaker select -> on").toBe(""));
    const playMs = await waitForSpeaker(
      "PLAY_STATE",
      async () => (await nowPlaying()).state === "PLAY_STATE",
      START_MS
    );
    console.log(`speaker plays after ${startMs + playMs} ms`);
    await Promise.all(
      pages.map((p) => expect(p.locator(row)).toHaveClass(/pr--playing/, { timeout: SYNC_MS }))
    );
    const resumeFrom = await nowPlaying();

    // 1. Volume changed on the speaker.
    await setVolume(2);
    await bothShow("speaker volume 2", pages, `${card} .vs-value`, "2");
    await setVolume(1);
    await bothShow("speaker volume 1", pages, `${card} .vs-value`, "1");

    // Standby from the speaker's own power key.
    await powerKey();
    await bothShow("speaker power key -> standby", pages, `${card} .rp-power--off`);

    // 4 + 3. OCT's power button in page A wakes the speaker into its last source like the key
    // does; page B follows.
    await sleep(3000); // let the speaker settle in standby
    await pageA.locator(`${card} .rp-power--off`).click();
    const wakeMs = await waitForSpeaker(
      "wake",
      async () => (await nowPlaying()).source !== "STANDBY",
      20000
    );
    await setVolume(1);
    const woken = await nowPlaying();
    expect({ source: woken.source, location: woken.location }, "resumes the last source").toEqual({
      source: resumeFrom.source,
      location: resumeFrom.location,
    });
    console.log(`OCT power button: speaker awake after ${wakeMs} ms (${woken.source})`);
    await bothShow("power button A -> on", pages, `${card} .rp-power--on`);

    await pageA.locator(`${card} .rp-power--on`).click();
    const offMs = await waitForSpeaker(
      "standby",
      async () => (await nowPlaying()).source === "STANDBY",
      10000
    );
    console.log(`OCT power button: speaker in standby after ${offMs} ms`);
    await bothShow("power button A -> standby", pages, `${card} .rp-power--off`);
  } finally {
    // End in standby with volume 1, whatever failed (a cleanup error is logged, not thrown,
    // so it does not hide the check's own failure).
    try {
      if ((await nowPlaying()).source !== "STANDBY") {
        await setVolume(1);
        await powerKey();
        await waitForSpeaker(
          "standby (cleanup)",
          async () => (await nowPlaying()).source === "STANDBY",
          10000
        );
      } else if ((await volume()) !== 1) {
        await setVolume(1);
        await sleep(2000);
        if ((await nowPlaying()).source !== "STANDBY") await powerKey(); // the volume write woke it
      }
    } catch (e) {
      console.error(`CLEANUP FAILED, check the speaker (power, volume): ${(e as Error).message}`);
    }
  }
});
