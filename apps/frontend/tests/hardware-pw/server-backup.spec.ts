/// <reference types="node" />
/**
 * Real hardware: a speaker backup on the OCT server brings the speaker back byte-exact after the
 * setup wizard changed it (Milestone 12; re-test guide T37).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Two phases, opt-in with
 * CYPRESS_HW_SERVER_BACKUP=before|after, CYPRESS_OCT_URL, CYPRESS_HW_DEVICE_ID, OCT_HW_SPEAKER_IP
 * and CYPRESS_HW_BACKUP_DIR (where the checksums of phase 1 are kept):
 *   1. before: OCT backs the speaker up; the checksums of OCT's setup files are noted.
 *   2. run wizard-pairing.spec.ts with CYPRESS_HW_STAY_PAIRED=1 (and its own backup).
 *   3. after: OCT restores its newest backup; the speaker reboots and reports its previous
 *      service address; the setup files match the noted checksums; volume 1, standby.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const ip = process.env.OCT_HW_SPEAKER_IP ?? "";
const phase = process.env.CYPRESS_HW_SERVER_BACKUP ?? "";
const dir = process.env.CYPRESS_HW_BACKUP_DIR ?? "";
const backendDir = path.resolve(import.meta.dirname, "../../../backend");
const python = process.env.CYPRESS_HW_PYTHON ?? "python";
const SETUP_FILES =
  "/mnt/nv/OverrideSdkPrivateCfg.xml /mnt/nv/OverrideSdkPrivateCfg.xml.oct-backup " +
  "/mnt/nv/hosts_backup /mnt/nv/ntpservers_backup /etc/hosts /etc/ntpservers.txt";

// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(
  !oct || !deviceId || !ip || !dir || !["before", "after"].includes(phase),
  "needs CYPRESS_OCT_URL, _HW_DEVICE_ID, OCT_HW_SPEAKER_IP, _HW_BACKUP_DIR, _HW_SERVER_BACKUP"
);
test.setTimeout(6 * 60000);

const checksums = () =>
  execFileSync(
    python,
    ["scripts/hw_speaker.py", "run", `md5sum ${SETUP_FILES} 2>/dev/null; true`],
    { cwd: backendDir, encoding: "utf8", timeout: 120000 }
  ).trim();
const margeUrl = async () => {
  try {
    const info = await (await fetch(`http://${ip}:8090/info`)).text();
    return /<margeURL>([^<]*)/.exec(info)?.[1] ?? "";
  } catch {
    return ""; // rebooting
  }
};
const noted = path.join(dir, "server-backup-before.json");

test("phase 1: OCT backs the speaker up", async ({ request }) => {
  // The phases run as separate invocations: skipped unless this phase is selected.
  test.skip(phase !== "before");
  const created = await request.post(`${oct}/api/devices/${deviceId}/backups`);
  expect(created.status(), await created.text()).toBe(201);
  const backup = await created.json();
  expect(backup.size).toBeGreaterThan(1000);
  // No download route: the backup holds music-service logins
  expect((await request.get(`${oct}/api/devices/${deviceId}/backups/${backup.id}`)).ok()).toBe(
    false
  );
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    noted,
    JSON.stringify({ id: backup.id, marge: await margeUrl(), sums: checksums() })
  );
});

test("phase 3: the server backup brings the speaker back", async ({ request }) => {
  // The phases run as separate invocations: skipped unless this phase is selected.
  test.skip(phase !== "after");
  const before = JSON.parse(fs.readFileSync(noted, "utf8"));
  expect(await margeUrl(), "speaker is set up with this OCT now").toContain(new URL(oct).host);

  const restored = await request.post(
    `${oct}/api/devices/${deviceId}/backups/${before.id}/restore`,
    { timeout: 120000 }
  );
  const result = await restored.json();
  expect(result.success, JSON.stringify(result)).toBe(true);
  expect(result.device_rebooted).toBe(true);

  await expect.poll(margeUrl, { timeout: 4 * 60000, intervals: [10000] }).toBe(before.marge);
  expect(checksums()).toBe(before.sums);

  await request.put(`${oct}/api/devices/${deviceId}/volume`, { data: { level: 1 } });
  const playing = await (await request.get(`${oct}/api/devices/${deviceId}/now-playing`)).json();
  if (playing?.source !== "STANDBY") {
    await request.post(`${oct}/api/devices/${deviceId}/key?key=POWER&state=both`);
  }
});
