/// <reference types="node" />
/**
 * Real hardware: a stereo pair dissolved directly on the speaker (as another app would) leaves
 * OCT within seconds (GAP-34, re-test guide T26).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL (the LAN address the speakers reach), CYPRESS_HW_DEVICE_ID,
 * CYPRESS_HW_OTHER_DEVICE_ID (a second speaker the maintainer approved), CYPRESS_HW_STEREO=1,
 * CYPRESS_HW_BACKUP_DIR and CYPRESS_HW_OTHER_BACKUP_DIR.
 *
 * Before: both speakers set up with this OCT by wizard-pairing.spec.ts with
 * CYPRESS_HW_STAY_PAIRED=1, each with its own backup directory. A stereo pair registers with Marge,
 * so both must reach this OCT (firewall). Changes: a pair formed through OCT and removed with
 * the master's own /removeGroup; afterwards, in every case, both speakers are restored from their
 * backups and rebooted, volume 1, standby.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const leftId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const rightId = process.env.CYPRESS_HW_OTHER_DEVICE_ID ?? "";
const backups: Record<string, string> = {
  [leftId]: process.env.CYPRESS_HW_BACKUP_DIR ?? "",
  [rightId]: process.env.CYPRESS_HW_OTHER_BACKUP_DIR ?? "",
};
const enabled = process.env.CYPRESS_HW_STEREO === "1" && Object.values(backups).every(Boolean);
const backendDir = path.resolve(import.meta.dirname, "../../../backend");
const python = process.env.CYPRESS_HW_PYTHON ?? "python";
const BOOT_MS = 240000;

// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(
  !oct || !leftId || !rightId || !enabled,
  "needs CYPRESS_OCT_URL, _HW_DEVICE_ID, _HW_OTHER_DEVICE_ID, _HW_STEREO=1 and both backup dirs"
);
test.setTimeout(2 * BOOT_MS + 240000);

// hw_speaker.py reaches only the speaker named in OCT_HW_SPEAKER_IP
const hw = (ip: string, ...args: string[]) =>
  execFileSync(python, ["scripts/hw_speaker.py", ...args], {
    cwd: backendDir,
    encoding: "utf8",
    timeout: 600000,
    env: { ...process.env, OCT_HW_SPEAKER_IP: ip },
  });

async function speaker(ip: string, p: string): Promise<string> {
  try {
    const res = await fetch(`http://${ip}:8090${p}`, { signal: AbortSignal.timeout(8000) });
    return res.ok ? await res.text() : "";
  } catch {
    return ""; // rebooting
  }
}
const margeUrl = (info: string) => /<margeURL>([^<]*)/.exec(info)?.[1] ?? "";

test("a stereo pair removed on the speaker leaves OCT within seconds", async ({ request }) => {
  const ips: Record<string, string> = {};
  const ipOf = (id: string) => ips[id] ?? "";
  for (const id of [leftId, rightId]) {
    ips[id] = (await (await request.get(`${oct}/api/devices/${id}`)).json()).ip ?? "";
    expect(ipOf(id), `${id} known to OCT`).not.toBe("");
    expect(margeUrl(await speaker(ipOf(id), "/info")), `${id} set up with this OCT`).toContain(
      new URL(oct).host
    );
    // Never starts over someone's playback: skipped unless the speaker is in standby.
    test.skip(
      !(await speaker(ipOf(id), "/now_playing")).includes('source="STANDBY"'),
      `${id} plays`
    );
  }
  const pairIds = async () =>
    ((await (await request.get(`${oct}/api/stereo-pairs`)).json()) as { id: number }[]).map(
      (p) => p.id
    );

  try {
    const started = await request.post(`${oct}/api/stereo-pairs`, {
      data: { left_device_id: leftId, right_device_id: rightId, name: "OCT GAP-34 test" },
    });
    expect(started.status(), await started.text()).toBe(202);
    const { operation_id } = await started.json();
    let op: { state: string; pair?: { id: number }; error?: unknown } = { state: "running" };
    await expect
      .poll(
        async () => {
          op = await (
            await request.get(`${oct}/api/stereo-pairs/operations/${operation_id}`)
          ).json();
          return op.state;
        },
        { timeout: 120000, intervals: [2000] }
      )
      .not.toBe("running");
    expect(op.state, JSON.stringify(op.error)).toBe("succeeded");
    const pairId = op.pair?.id;
    expect(await pairIds()).toContain(pairId);

    // Another controller dissolves the pair on the master's own API
    const group = await speaker(ipOf(leftId), "/getGroup");
    const masterId = /<masterDeviceId>([^<]*)/.exec(group)?.[1] ?? leftId;
    const removedAt = Date.now();
    await speaker(ips[masterId] ?? ipOf(leftId), "/removeGroup");
    await expect.poll(pairIds, { timeout: 30000, intervals: [1000] }).not.toContain(pairId);
    console.log(`OCT dropped the pair ${(Date.now() - removedAt) / 1000}s after the speaker did`);
  } finally {
    for (const id of await pairIds().catch(() => [] as number[])) {
      await request.delete(`${oct}/api/stereo-pairs/${id}`).catch(() => undefined);
    }
    for (const id of [leftId, rightId]) {
      hw(ipOf(id), "restore", backups[id] ?? "");
      hw(ipOf(id), "restore-reboot");
    }
    for (const id of [leftId, rightId]) {
      // Rebooting answers nothing and the old address lingers briefly: wait for a new, real one
      await expect
        .poll(
          async () => {
            const url = margeUrl(await speaker(ipOf(id), "/info"));
            return url !== "" && !url.includes(new URL(oct).host);
          },
          { timeout: BOOT_MS, intervals: [10000] }
        )
        .toBe(true);
      await request.put(`${oct}/api/devices/${id}/volume`, { data: { level: 1 } });
      const playing = await (await request.get(`${oct}/api/devices/${id}/now-playing`)).json();
      if (playing?.source !== "STANDBY") {
        await request.post(`${oct}/api/devices/${id}/key?key=POWER&state=both`);
      }
    }
  }
});
