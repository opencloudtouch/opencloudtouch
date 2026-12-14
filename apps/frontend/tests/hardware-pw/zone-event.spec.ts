/// <reference types="node" />
/**
 * Real hardware: a zone dissolved directly on the speaker (as another app would) disappears
 * from OCT within seconds, not after the 15-minute poll (GAP-33, re-test guide T26).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw); skips without CYPRESS_OCT_URL,
 * CYPRESS_HW_DEVICE_ID (zone master), CYPRESS_HW_OTHER_DEVICE_ID (zone member; a second speaker
 * the maintainer approved) and CYPRESS_HW_ZONE=1. Both speakers must be in standby. Changes:
 * volume 1 on both, a zone formed through OCT and removed on the master's own API, standby.
 * The speakers do not need to reach the test OCT.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const masterId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const memberId = process.env.CYPRESS_HW_OTHER_DEVICE_ID ?? "";
const enabled = process.env.CYPRESS_HW_ZONE === "1";

// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(
  !oct || !masterId || !memberId || !enabled,
  "needs CYPRESS_OCT_URL, _HW_DEVICE_ID, _HW_OTHER_DEVICE_ID, _HW_ZONE=1"
);
test.setTimeout(180000);

async function speaker(ip: string, path: string, body?: string): Promise<string> {
  const res = await fetch(`http://${ip}:8090${path}`, {
    method: body === undefined ? "GET" : "POST",
    body,
    headers: body === undefined ? undefined : { "Content-Type": "application/xml" },
    signal: AbortSignal.timeout(8000),
  });
  return res.ok ? res.text() : "";
}

test("a zone removed on the speaker leaves OCT within seconds", async ({ request }) => {
  const ip = async (id: string) =>
    ((await (await request.get(`${oct}/api/devices/${id}`)).json()).ip as string) ?? "";
  const masterIp = await ip(masterId);
  const memberIp = await ip(memberId);
  for (const [id, addr] of [
    [masterId, masterIp],
    [memberId, memberIp],
  ] as const) {
    expect(addr, `${id} known to OCT`).not.toBe("");
    // Never starts over someone's playback: skipped unless the speaker is in standby.
    test.skip(!(await speaker(addr, "/now_playing")).includes('source="STANDBY"'), `${id} plays`);
    await speaker(addr, "/volume", "<volume>1</volume>");
  }

  const zoneMembers = async () => {
    const zones: { master_id?: string; members?: { device_id: string }[] }[] = await (
      await request.get(`${oct}/api/zones`)
    ).json();
    const zone = (Array.isArray(zones) ? zones : []).find((z) => z.master_id === masterId);
    return (zone?.members ?? []).map((m) => m.device_id).sort();
  };

  try {
    const created = await request.post(`${oct}/api/zones`, {
      data: { master_id: masterId, slave_ids: [memberId] },
    });
    expect(created.ok(), await created.text()).toBeTruthy();
    await expect.poll(zoneMembers, { timeout: 15000 }).toContain(memberId);

    // Another controller removes the member on the master's own API
    const removedAt = Date.now();
    await speaker(
      masterIp,
      "/removeZoneSlave",
      `<zone master="${masterId}"><member ipaddress="${memberIp}">${memberId}</member></zone>`
    );
    await expect.poll(zoneMembers, { timeout: 30000, intervals: [1000] }).not.toContain(memberId);
    console.log(`OCT dropped the member ${(Date.now() - removedAt) / 1000}s after the speaker did`);
  } finally {
    await request.delete(`${oct}/api/zones/${masterId}`).catch(() => undefined);
    for (const addr of [masterIp, memberIp]) {
      await speaker(addr, "/volume", "<volume>1</volume>").catch(() => "");
      if (!(await speaker(addr, "/now_playing").catch(() => "")).includes('source="STANDBY"')) {
        await speaker(addr, "/key", '<key state="press" sender="Gabbo">POWER</key>');
        await speaker(addr, "/key", '<key state="release" sender="Gabbo">POWER</key>');
      }
    }
  }
});
