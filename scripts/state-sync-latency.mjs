#!/usr/bin/env node
/**
 * State sync latency: how long until a change made through one path shows in a second browser.
 *
 * Usage (test OCT and test speaker only; it WRITES to the speaker: volume 1-2, playback, power,
 * a preset name):
 *   CYPRESS_OCT_URL=http://<test-oct>:<port> CYPRESS_HW_DEVICE_ID=<id> CYPRESS_HW_PRESET=<1-6> \
 *   CYPRESS_HW_WRITE_DEVICE_IDS=<id>[,<id>...] [CYPRESS_HW_RESET_PRESET=<1-6>] [RUNS=10] [WARMUP=2] \
 *   node scripts/state-sync-latency.mjs
 *
 * Two browser contexts: A triggers (UI clicks), B only observes. Latency = t1 - t0 on one clock:
 * t0 = harness time right before the trigger (API call or UI click), t1 = time of the first DOM
 * change in B that matches (MutationObserver in B; same machine clock, Date.now()). A run that
 * misses its 10 s timeout is a failure, not a latency. WARMUP runs per scenario are discarded
 * (kept in the CSV with warmup=1). Output: .out/state-sync-gap-report/latency-<timestamp>.csv
 * and a p50/p90/failures table against each scenario's limit.
 *
 * Safety: the device must be on the write list (else exit before any write); if OCT reports
 * PLAY_STATE/BUFFERING_STATE that this run did not start, it aborts without a write. Volume is
 * set to 1 before playback and right after every start/wake, never above 2. Ends in standby
 * through the UI power button.
 *
 * Scenarios:
 *  volume          PUT /volume 1|2 alternating -> B's volume display.                  limit 1 s
 *  preset-start    A clicks preset play -> B's row pr--starting.                        limit 2 s
 *  preset-playing-lag  A's row pr--playing -> B's row pr--playing (the speaker itself may
 *                  need 10-20 s to start a stream; waits up to 60 s).                  limit 2 s
 *                  Reset before each run by playing ANOTHER preset (CYPRESS_HW_RESET_PRESET,
 *                  best a radio preset; a PAUSE would leave a paused row that resumes).
 *                  Needs a second preset on the device.
 *  standby         POST /key?key=POWER -> B's .rp-power--off; A's power button wakes. limit 2 s
 *  preset-change   POST /api/presets/set with alternating station names -> B's row text. limit 2 s
 *                  Labelled "oct-api": OCT exposes no route that writes a speaker preset
 *                  without its own state update, so this measures OCT's API, not the speaker's.
 */
import { createRequire } from "module";
import { mkdirSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { chromium } = createRequire(join(root, "apps", "frontend", "package.json"))("playwright");

const env = process.env;
const oct = String(env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const id = String(env.CYPRESS_HW_DEVICE_ID ?? "");
const preset = Number(env.CYPRESS_HW_PRESET);
const writeList = String(env.CYPRESS_HW_WRITE_DEVICE_IDS ?? "").split(",").map((s) => s.trim());
const RUNS = Number(env.RUNS ?? 10);
const WARMUP = Number(env.WARMUP ?? 2);
const TIMEOUT_MS = 10000;
const START_TIMEOUT_MS = 60000; // a speaker may take 10-20 s to start a stream
const LIMITS = {
  volume: 1000,
  "preset-start": 2000,
  "preset-playing-lag": 2000,
  standby: 2000,
  "preset-change-oct-api": 2000,
};

if (!oct || !id || !(preset >= 1 && preset <= 6)) {
  console.error("Set CYPRESS_OCT_URL, CYPRESS_HW_DEVICE_ID and CYPRESS_HW_PRESET (1-6).");
  process.exit(2);
}
if (!writeList.includes(id)) {
  console.error(`Device ${id} is not in CYPRESS_HW_WRITE_DEVICE_IDS: refusing to write.`);
  process.exit(2);
}

const api = (path) => `${oct}/api/devices/${encodeURIComponent(id)}${path}`;
const card = '[data-test="device-card"]';
const row = (n) => `[data-testid="preset-${n}"]`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = async (method, url, body) => {
  const res = await fetch(url, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${url} -> ${res.status}`);
  return res.json().catch(() => null);
};
const setVolume = (level) => call("PUT", api("/volume"), { level });

let ownPlayback = false;
/** Abort without a write when someone else plays (checked before each scenario's first write). */
async function guard() {
  if (ownPlayback) return;
  const { state } = await call("GET", api("/now-playing"));
  if (state === "PLAY_STATE" || state === "BUFFERING_STATE") {
    throw new Error(`Speaker is playing (${state}) and this run did not start it: aborting.`);
  }
}

/**
 * Resolve in the page with {name: epoch ms | null} for each named predicate (source of a
 * function body), as soon as the LAST predicate matches; earlier ones record their first match.
 */
function watch(page, conds, timeout = TIMEOUT_MS) {
  return page.evaluate(
    ([entries, timeout]) =>
      new Promise((resolve) => {
        const fns = entries.map(([k, src]) => [k, new Function(src)]);
        const seen = Object.fromEntries(entries.map(([k]) => [k, null]));
        const last = entries[entries.length - 1][0];
        const check = () => {
          const now = performance.timeOrigin + performance.now();
          for (const [k, fn] of fns) if (seen[k] === null && fn()) seen[k] = now;
          if (seen[last] !== null) done();
        };
        const obs = new MutationObserver(check);
        const done = () => {
          obs.disconnect();
          clearTimeout(timer);
          resolve(seen);
        };
        const timer = setTimeout(done, timeout);
        obs.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
        check();
      }),
    [Object.entries(conds), timeout],
  );
}

const rows = [];
/** One measured run: arm B's watcher, take t0, trigger, read t1. */
async function measure(scenario, run, pageB, conds, trigger) {
  const watcher = watch(pageB, conds);
  await sleep(50); // watcher armed in the page before t0
  const t0 = Date.now();
  await trigger();
  const seen = await watcher;
  const t1 = Object.values(seen).at(-1);
  const ok = t1 !== null;
  const starting = seen.starting ?? null;
  rows.push({
    scenario, run: run + 1, warmup: run < WARMUP ? 1 : 0, t0, t1: ok ? Math.round(t1) : "",
    latency_ms: ok ? Math.round(t1 - t0) : "", ok: ok ? 1 : 0,
    starting_ms: starting !== null ? Math.round(starting - t0) : "",
  });
  const r = rows.at(-1);
  console.log(`${scenario} #${r.run}${r.warmup ? " (warm-up)" : ""}: ${ok ? `${r.latency_ms} ms` : "TIMEOUT"}`);
}

const runs = async (scenario, fn) => {
  for (let i = 0; i < WARMUP + RUNS; i++) {
    await fn(i);
    await sleep(800);
  }
};

const browser = await chromium.launch();
let pageA, pageB, original = null;
let exit = 0;
try {
  [pageA, pageB] = await Promise.all(
    [0, 1].map(async () => (await browser.newContext()).newPage()),
  );
  await Promise.all(
    [pageA, pageB].map(async (p) => {
      await p.goto(`${oct}/?device=${encodeURIComponent(id)}`);
      await p.waitForSelector(`${card} .rp-power--on, ${card} .rp-power--off`, { timeout: 30000 });
    }),
  );

  const isOn = (p) => p.locator(`${card} .rp-power--on`).count().then((n) => n > 0);
  const clickPower = async (p, from, to) => {
    await p.locator(`${card} .rp-power--${from}`).click();
    await p.waitForSelector(`${card} .rp-power--${to}`, { timeout: 20000 });
  };
  const wake = async () => {
    ownPlayback = true;
    try {
      await clickPower(pageA, "off", "on");
    } catch (e) {
      // Tell a slow speaker from a UI that missed the change: what does the speaker report?
      const np = await call("GET", api("/now-playing")).catch(() => null);
      console.error(`wake: UI still off after 20 s; speaker reports source=${np?.source} state=${np?.state}`);
      throw e;
    } finally {
      await setVolume(1); // a woken speaker restores its power-on volume
    }
  };

  await guard();
  await setVolume(1);
  if (!(await isOn(pageA))) await wake();

  // 1. volume
  let level = 1;
  await runs("volume", (i) => {
    level = level === 1 ? 2 : 1;
    const want = level;
    return measure("volume", i, pageB,
      { v: `return document.querySelector('${card} .vs-value')?.textContent.trim() === '${want}'` },
      () => setVolume(want));
  });
  await setVolume(1);

  // 2. preset-start
  // CYPRESS_HW_RESET_PRESET picks the reset slot (a radio preset starts fastest); else the first other one.
  const resetPreset = Number(env.CYPRESS_HW_RESET_PRESET) || null;
  const other = resetPreset ?? await pageA.evaluate(
    (n) => [...document.querySelectorAll('[data-testid^="preset-play-"]')]
      .map((b) => Number(b.dataset.testid.slice(12))).find((m) => m !== n) ?? null, preset);
  if (other === null) console.error("preset-start skipped: the device needs a second preset to reset to.");
  else {
    const state = (n, c) => `return document.querySelector('${row(n)}')?.classList.contains('pr--${c}')`;
    await runs("preset-start", async (i) => {
      await guard();
      await pageA.locator(`[data-testid="preset-play-${other}"]`).click(); // reset: another preset
      ownPlayback = true;
      await pageB.waitForFunction((s) => document.querySelector(s)?.classList.contains("pr--playing"),
        row(other), { timeout: 20000 });
      await setVolume(1);
      await sleep(500);
      // The speaker itself may need 10-20 s to start a stream; what B must mirror is A's state:
      // "preset-start" = click in A -> "starting" in B; "preset-playing-lag" = "playing" in A -> in B.
      const playingA = watch(pageA, { playing: state(preset, "playing") }, START_TIMEOUT_MS);
      const playingB = watch(pageB, { playing: state(preset, "playing") }, START_TIMEOUT_MS);
      await measure("preset-start", i, pageB, { starting: state(preset, "starting") },
        () => pageA.locator(`[data-testid="preset-play-${preset}"]`).click());
      const [a, b] = [(await playingA).playing, (await playingB).playing];
      const ok = a !== null && b !== null;
      rows.push({
        scenario: "preset-playing-lag", run: i + 1, warmup: i < WARMUP ? 1 : 0,
        t0: a === null ? "" : Math.round(a), t1: b === null ? "" : Math.round(b),
        latency_ms: ok ? Math.max(0, Math.round(b - a)) : "", ok: ok ? 1 : 0, starting_ms: "",
      });
      console.log(`preset-playing-lag #${i + 1}: ${ok ? `${rows.at(-1).latency_ms} ms` : "TIMEOUT"}`);
      await setVolume(1);
    });
  }

  // 4. preset-change (oct-api)
  const mine = (await call("GET", `${oct}/api/presets/${encodeURIComponent(id)}`))
    .find((p) => p.preset_number === preset);
  if (!mine || mine.dlna) console.error("preset-change skipped: preset slot empty or DLNA.");
  else {
    original = mine;
    const save = (name) => call("POST", `${oct}/api/presets/set`, {
      device_id: id, preset_number: preset, station_uuid: mine.station_uuid, station_name: name,
      station_url: mine.station_url, station_homepage: mine.station_homepage,
      station_favicon: mine.station_favicon, source_tab: mine.source_tab,
    });
    await runs("preset-change-oct-api", (i) => {
      const name = `${mine.station_name} (sync ${i % 2 ? "B" : "A"})`;
      return measure("preset-change-oct-api", i, pageB,
        { t: `return document.querySelector('${row(preset)}')?.textContent.includes(${JSON.stringify(name)})` },
        () => save(name));
    });
  }

  // 3. standby (last: it leaves the speaker on after the final wake)
  if (!(await isOn(pageA))) await wake();
  await runs("standby", async (i) => {
    await measure("standby", i, pageB, { off: `return !!document.querySelector('${card} .rp-power--off')` },
      () => call("POST", api("/key?key=POWER&state=both")));
    await sleep(3000); // let the speaker settle in standby before the next wake
    await wake();
  });
} catch (e) {
  console.error(`ABORTED: ${e.message}`);
  exit = 1;
  const shots = join(root, ".out", "state-sync-gap-report");
  mkdirSync(shots, { recursive: true });
  await pageA?.screenshot({ path: join(shots, "abort-A.png"), fullPage: true }).catch(() => {});
  await pageB?.screenshot({ path: join(shots, "abort-B.png"), fullPage: true }).catch(() => {});
} finally {
  try {
    if (original) await call("POST", `${oct}/api/presets/set`, {
      device_id: id, preset_number: preset, station_uuid: original.station_uuid,
      station_name: original.station_name, station_url: original.station_url,
      station_homepage: original.station_homepage, station_favicon: original.station_favicon,
      source_tab: original.source_tab,
    });
    if (pageA && (await pageA.locator(`${card} .rp-power--on`).count()))
      await pageA.locator(`${card} .rp-power--on`).click(); // end in standby via the UI
    await pageA?.waitForSelector(`${card} .rp-power--off`, { timeout: 20000 });
  } catch (e) {
    console.error(`CLEANUP FAILED, check the speaker (volume, power, preset ${preset} name): ${e.message}`);
    exit = 1;
  }
  await browser.close();
}

const pct = (xs, p) => xs.length ? xs[Math.max(0, Math.ceil((p / 100) * xs.length) - 1)] : NaN;
const header = "scenario,run,warmup,t0,t1,latency_ms,ok,starting_ms";
const dir = join(root, ".out", "state-sync-gap-report");
mkdirSync(dir, { recursive: true });
const file = join(dir, `latency-${new Date().toISOString().replace(/[:.]/g, "-")}.csv`);
writeFileSync(file, [header, ...rows.map((r) => header.split(",").map((k) => r[k]).join(","))].join("\n") + "\n");

console.log("\nscenario                 n  p50 ms  p90 ms  fail  limit ms  result");
for (const s of Object.keys(LIMITS)) {
  const m = rows.filter((r) => r.scenario === s && !r.warmup);
  if (!m.length) continue;
  const lat = m.filter((r) => r.ok).map((r) => r.latency_ms).sort((a, b) => a - b);
  const fail = m.length - lat.length;
  const p90 = pct(lat, 90);
  console.log(`${s.padEnd(22)} ${String(m.length).padStart(3)} ${String(pct(lat, 50)).padStart(7)} ${String(p90).padStart(7)} ${String(fail).padStart(5)} ${String(LIMITS[s]).padStart(9)}  ${!fail && p90 <= LIMITS[s] ? "within limit" : "OVER LIMIT"}`);
}
console.log(`\nCSV: ${file}`);
process.exit(exit);
