/// <reference types="node" />
/**
 * Real hardware: the restore wizard's clean restore removes OCT's redirect, reboots the speaker
 * through the firmware and the page confirms it from the observed reboot and the speaker's Bose
 * address (Milestone 4, tasks 16/17; re-test guide T21, T22).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL, CYPRESS_HW_DEVICE_ID, CYPRESS_HW_RESTORE=1, CYPRESS_HW_REBOOT=1 and
 * OCT_HW_SPEAKER_IP (apps/backend/scripts/hw_speaker.py backs up and restores the same speaker).
 * The speaker does not need to reach the test OCT (no firewall rule).
 *
 * Before: backup of /mnt/nv, /etc/hosts, /etc/ntpservers.txt (CYPRESS_HW_BACKUP_DIR, default
 * .out/hw-restore-backup) and the speaker's presets. Then the override and hosts point at the
 * test OCT (wizard API), the clean restore runs in the browser. After, in every case: files
 * restored byte-exact, reboot through OCT's restore step, presets stored back through the
 * speaker's API, volume 1.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const enabled =
  process.env.CYPRESS_HW_RESTORE === "1" &&
  process.env.CYPRESS_HW_REBOOT === "1" &&
  !!process.env.OCT_HW_SPEAKER_IP;
const backendDir = path.resolve(import.meta.dirname, "../../../backend");
const backupDir = path.resolve(
  process.env.CYPRESS_HW_BACKUP_DIR ?? path.join(backendDir, "../../.out/hw-restore-backup")
);
const python = process.env.CYPRESS_HW_PYTHON ?? "python";
const BOOT_MS = 300000;

// A changed wizard fails in seconds, not after the whole test timeout.
test.use({ locale: "de-DE", actionTimeout: 30000 });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(
  !oct || !deviceId || !enabled,
  "needs CYPRESS_OCT_URL, _HW_DEVICE_ID, _HW_RESTORE=1, _HW_REBOOT=1, OCT_HW_SPEAKER_IP"
);
test.setTimeout(2 * BOOT_MS + 300000);

const hw = (...args: string[]) =>
  execFileSync(python, ["scripts/hw_speaker.py", ...args], {
    cwd: backendDir,
    encoding: "utf8",
    timeout: 600000,
  });

async function speaker(ip: string, p: string, body?: string): Promise<string> {
  try {
    const res = await fetch(`http://${ip}:8090${p}`, {
      method: body === undefined ? "GET" : "POST",
      body,
      headers: body === undefined ? undefined : { "Content-Type": "application/xml" },
      signal: AbortSignal.timeout(8000),
    });
    return res.ok ? await res.text() : "";
  } catch {
    return ""; // rebooting
  }
}
const margeUrl = (info: string) => /<margeURL>([^<]*)/.exec(info)?.[1] ?? "";
const presets = (xml: string) => xml.match(/<preset id="\d"[\s\S]*?<\/preset>/g) ?? [];

test("a clean restore removes the redirect and is confirmed after the reboot", async ({
  page,
  request,
}) => {
  const row = await (await request.get(`${oct}/api/devices/${deviceId}`)).json();
  const ip: string = row.ip;
  expect(ip, "speaker address").toBe(process.env.OCT_HW_SPEAKER_IP);
  const now = await (await request.get(`${oct}/api/devices/${deviceId}/now-playing`)).json();
  // Never starts over someone's playback: skipped while the speaker plays.
  test.skip(now?.state === "PLAY_STATE", "speaker plays: not restoring it now");
  const margeBefore = margeUrl(await speaker(ip, "/info"));
  const presetsBefore = presets(await speaker(ip, "/presets"));
  hw("backup", backupDir);

  // Measurement for the failed verification: what the speaker answers while it reboots
  const trace: string[] = [];
  const started = Date.now();
  const poll = setInterval(() => {
    void speaker(ip, "/info").then((info) =>
      trace.push(
        `${Math.round((Date.now() - started) / 1000)}s ${info ? margeUrl(info) || "(no margeURL)" : "(no answer)"}`
      )
    );
  }, 5000);

  try {
    // Redirect the speaker to the test OCT (files only; the clean restore must remove them)
    for (const step of ["modify-config", "modify-hosts"]) {
      const res = await request.post(`${oct}/api/setup/wizard/${step}`, {
        data: { device_ip: ip, target_addr: oct },
        maxRetries: 3, // the backup before keeps the connection idle: its keep-alive expires
      });
      expect((await res.json()).success, step).toBe(true);
    }

    // The gear menu opens the restore wizard directly (no choice screen)
    await page.goto(`/setup-wizard?deviceId=${encodeURIComponent(deviceId)}&mode=restore`);
    await page.getByRole("radio", { name: /Saubere Wiederherstellung/ }).check();
    await page.getByRole("button", { name: "Wiederherstellen" }).click();
    const question = page.getByRole("alertdialog");
    await expect(question).toContainText("Alle Presets auf dem Lautsprecher werden gelöscht");
    await question.getByRole("button", { name: "Wiederherstellen" }).click();
    // The restore starts with the execution step
    await expect(page.getByText("Wiederherstellung abgeschlossen")).toBeVisible({
      timeout: 180000,
    });
    await page.getByRole("button", { name: "Weiter" }).click();

    // Confirmed only from the observed reboot plus the Bose address (no manual check)
    try {
      await expect(page.getByText(/Wiederherstellung bestätigt/)).toBeVisible({
        timeout: BOOT_MS,
      });
    } catch (error) {
      const diagnosis = await (
        await request.get(`${oct}/api/diagnostics/devices/${deviceId}`)
      ).json();
      const codes = diagnosis.findings.map((f: { code: string }) => f.code).join(", ");
      console.log(`restore-clean trace:\n${trace.join("\n")}\nfindings now: ${codes}`);
      throw error;
    }
    await request.put(`${oct}/api/devices/${deviceId}/volume`, { data: { level: 1 } });

    expect(margeUrl(await speaker(ip, "/info"))).toContain("bose.com");
    const state = hw(
      "run",
      "ls /mnt/nv | grep -c OverrideSdkPrivateCfg.xml$; grep -c 'OCT-START' /etc/hosts; " +
        "mount | grep ubi0:rootfs"
    );
    expect(state).toMatch(/^0\s+0\s+/);
    expect(state).toContain("(ro,");
    expect(presets(await speaker(ip, "/presets"))).toHaveLength(0);
    const log = await (
      await request.get(
        `${oct}/api/wizard/audit-log?device_id=${deviceId}&category=restore_operation&limit=20`
      )
    ).json();
    const events: string[] = log.entries.map((e: { event: string }) => e.event);
    expect(events).toContain("reboot:completed");
    expect(events.at(-1)).toBe("succeeded");
  } finally {
    clearInterval(poll);
    hw("restore", backupDir);
    hw("restore-reboot");
    // The speaker answers for a few seconds after sys reboot: wait for it to go away first,
    // otherwise presets and volume land before the reboot (and the boot raises the volume)
    await expect
      .poll(async () => (await speaker(ip, "/info")) === "", { timeout: 60000, intervals: [2000] })
      .toBe(true);
    await expect
      .poll(async () => margeUrl(await speaker(ip, "/info")), {
        timeout: BOOT_MS,
        intervals: [10000],
      })
      .toBe(margeBefore);
    // Presets come back through the speaker's API (the restore emptied them)
    for (const preset of presetsBefore) {
      const id = /id="(\d)"/.exec(preset)?.[1];
      const item = /<ContentItem[\s\S]*<\/ContentItem>/.exec(preset)?.[0];
      if (id && item) await speaker(ip, "/storePreset", `<preset id="${id}">${item}</preset>`);
    }
    await speaker(ip, "/volume", "<volume>1</volume>");
  }
});
