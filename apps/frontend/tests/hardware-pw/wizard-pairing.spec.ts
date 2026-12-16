/// <reference types="node" />
/**
 * Real hardware: the full setup wizard in the browser, from the USB step to "Alle Checks
 * bestanden!" (GAP-01, GAP-02, GAP-03, GAP-04, Milestone 2 findings a/b; re-test guide T03-T07).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in, because it rewrites
 * the speaker's override, /etc/hosts and NTP list and reboots it: skips without CYPRESS_OCT_URL,
 * CYPRESS_HW_DEVICE_ID, CYPRESS_HW_WIZARD=1, CYPRESS_HW_REBOOT=1 and OCT_HW_SPEAKER_IP (used by
 * apps/backend/scripts/hw_speaker.py for the backup and the restore; the same speaker).
 * The speaker must reach this OCT (firewall) for the pairing round trip.
 *
 * Before: a backup of /mnt/nv, /etc/hosts, /etc/ntpservers.txt (CYPRESS_HW_BACKUP_DIR, default
 * .out/hw-wizard-backup in the repository). After, in every case: the OCT files are written
 * back byte-exact, the speaker reboots through OCT's restore step and reports its previous
 * margeURL again, volume 1, standby.
 *
 * Optional CYPRESS_HW_NATIVE_SLOT=<1-6>: a slot holding a preset of a source OCT does not model
 * (e.g. SPOTIFY); its ContentItem must be byte-identical after the pairing's /full replace
 * (GAP-36, re-test guide T27).
 *
 * Optional CYPRESS_HW_STAY_PAIRED=1: after a green run the speaker stays set up with this OCT
 * (for stereo-pair-event.spec.ts, which restores it from the same backup). A failed run is
 * always restored.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const enabled =
  process.env.CYPRESS_HW_WIZARD === "1" &&
  process.env.CYPRESS_HW_REBOOT === "1" &&
  !!process.env.OCT_HW_SPEAKER_IP;
const backendDir = path.resolve(import.meta.dirname, "../../../backend");
const backupDir = path.resolve(
  process.env.CYPRESS_HW_BACKUP_DIR ?? path.join(backendDir, "../../.out/hw-wizard-backup")
);
const python = process.env.CYPRESS_HW_PYTHON ?? "python";
const BOOT_MS = 240000;
const PLACEHOLDER = "https://*.bose.com (4 URLs)"; // what the config step used to answer

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(
  !oct || !deviceId || !enabled,
  "needs CYPRESS_OCT_URL, _HW_DEVICE_ID, _HW_WIZARD=1, _HW_REBOOT=1, OCT_HW_SPEAKER_IP"
);
test.setTimeout(3 * BOOT_MS + 300000);

const hw = (...args: string[]) =>
  execFileSync(python, ["scripts/hw_speaker.py", ...args], {
    cwd: backendDir,
    encoding: "utf8",
    timeout: 600000,
  });

async function speaker(ip: string, p: string): Promise<string> {
  try {
    const res = await fetch(`http://${ip}:8090${p}`, { signal: AbortSignal.timeout(5000) });
    return res.ok ? await res.text() : "";
  } catch {
    return ""; // rebooting
  }
}
const margeUrl = (info: string) => /<margeURL>([^<]*)/.exec(info)?.[1] ?? "";
const nativeSlot = process.env.CYPRESS_HW_NATIVE_SLOT ?? "";
const stayPaired = process.env.CYPRESS_HW_STAY_PAIRED === "1";
const slotItem = (presets: string) =>
  new RegExp(`<preset id="${nativeSlot}"[^>]*>(<ContentItem[\\s\\S]*?</ContentItem>)`).exec(
    presets
  )?.[1] ?? "";

test("the wizard sets up and pairs the speaker", async ({ page, request }) => {
  const row = await (await request.get(`${oct}/api/devices/${deviceId}`)).json();
  const ip: string = row.ip;
  expect(ip, "speaker address").toBe(process.env.OCT_HW_SPEAKER_IP);
  const now = await (await request.get(`${oct}/api/devices/${deviceId}/now-playing`)).json();
  // Never starts over someone's playback: skipped while the speaker plays.
  test.skip(now?.state === "PLAY_STATE", "speaker plays: not setting it up now");
  const margeBefore = margeUrl(await speaker(ip, "/info"));
  const nativeBefore = nativeSlot ? slotItem(await speaker(ip, "/presets")) : "";
  if (nativeSlot) expect(nativeBefore, `preset ${nativeSlot} on the speaker`).not.toBe("");
  const sourcesBefore = hw("run", "md5sum /mnt/nv/BoseApp-Persistence/1/Sources.xml").trim();
  hw("backup", backupDir);

  const calls: string[] = [];
  page.on("request", (r) => {
    const m = /\/api\/setup\/wizard\/([a-z-]+)/.exec(r.url());
    if (m?.[1]) calls.push(m[1]);
  });

  let paired = false;
  try {
    await page.goto(`/setup-wizard?deviceId=${encodeURIComponent(deviceId)}`);
    await page.getByRole("button", { name: /Setup-Assistent/ }).click();

    // 1 USB: checklist
    for (const box of await page.getByRole("checkbox").all()) await box.check();
    await page.getByRole("button", { name: "Weiter" }).click();
    // 2 SSH
    await page.getByRole("button", { name: "Jetzt prüfen" }).click();
    await expect(page.getByText("SSH verfügbar!")).toBeVisible({ timeout: 60000 });
    await page.getByRole("button", { name: "Nicht dauerhaft halten" }).click();
    await page.getByRole("button", { name: "Weiter" }).click();
    // 3 Backup on USB: skipped, the backup above covers it
    await page.getByRole("button", { name: "Weiter" }).click();
    // 4 Override (GAP-01, finding a: the replaced URL is reported, not a placeholder)
    const modify = page.waitForResponse(/\/wizard\/modify-config/);
    await page.getByRole("button", { name: "Konfiguration jetzt ändern" }).click();
    const config = await (await modify).json();
    expect(config.success, JSON.stringify(config)).toBe(true);
    expect(config.old_url).not.toBe(PLACEHOLDER);
    await page.getByRole("button", { name: "Weiter" }).click();
    // 5 hosts, 6 NTP (GAP-04)
    await page.getByRole("button", { name: "Hosts-Datei jetzt ändern" }).click();
    await expect(page.getByRole("button", { name: "Weiter" })).toBeEnabled({ timeout: 60000 });
    await page.getByRole("button", { name: "Weiter" }).click();
    await page.getByRole("button", { name: "NTP-Server anwenden" }).click();
    await expect(page.getByRole("button", { name: "Weiter" })).toBeEnabled({ timeout: 60000 });
    await page.getByRole("button", { name: "Weiter" }).click();
    // 7 finalize (GAP-02), reboot (sys reboot), pair + verify (GAP-03)
    await page.getByRole("button", { name: "Geräte-Setup abschließen" }).click();
    const restart = page.getByRole("button", { name: "Gerät jetzt neu starten" });
    await expect(restart).toBeVisible({ timeout: 60000 });
    // Plan W9: the finalize list does not claim that OCT wrote Sources.xml or SystemConfigurationDB.xml
    await expect(page.getByText(/^Sources\.xml geprüft/)).toBeVisible();
    await expect(page.getByText(/SystemConfigurationDB\.xml vorhanden/)).toHaveCount(0);
    // GAP-02: finalize leaves Sources.xml alone. Checked before pairing, because the firmware
    // itself rewrites it when the account (and so its source list) changes.
    expect(hw("run", "md5sum /mnt/nv/BoseApp-Persistence/1/Sources.xml").trim()).toBe(
      sourcesBefore
    );
    // Plan W7: the step asks OCT's diagnosis and continues only after the speaker was gone and is back
    const outageSeen = page.waitForResponse(
      async (r) =>
        r.url().includes("/api/diagnostics/devices/") &&
        (await r.text()).includes("reachable.no_answer"),
      { timeout: BOOT_MS }
    );
    await restart.click();
    // RebootWait (T81): the phases in words, one spinner, no countdown, Back locked with its reason
    // OCT waits 10 s before the restart so the speaker can write its files
    await expect(page.getByText("Wartet, bis der Lautsprecher nicht mehr antwortet")).toBeVisible({
      timeout: 30000,
    });
    await expect(page.getByText(/meist etwa eine Minute, manchmal bis zu zwei/)).toBeVisible();
    await expect(page.locator(".reboot-status--waiting .wz-spinner")).toHaveCount(1);
    await expect(page.getByText("Während des Neustarts nicht möglich.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Zurück" })).toBeDisabled();
    await outageSeen;
    await expect(page.getByText("Der Lautsprecher war weg")).toBeVisible();
    await expect(page.getByText(/antwortet wieder$/)).toBeVisible({ timeout: BOOT_MS });
    expect(await speaker(ip, "/info"), "the speaker answers when the step continues").toContain(
      "<info"
    );
    await request.put(`${oct}/api/devices/${deviceId}/volume`, { data: { level: 1 } });
    await page.getByRole("button", { name: "Vollständige Überprüfung starten" }).click();
    await expect(page.getByText("Alle Checks bestanden!")).toBeVisible({ timeout: 120000 });
    // WizardPairing (T82): the result says what is true: the speaker wrote its own files
    await expect(page.getByText(/^„.*“ ist an OCT gekoppelt$/)).toBeVisible();
    await expect(page.getByText("Der Lautsprecher hat seine Dateien geschrieben.")).toBeVisible();
    // Plan W9: the summary shows the SSH choice and no backup, because step 3 was skipped
    await page.getByRole("button", { name: "Weiter" }).click();
    // WizardSummary (T83): one screen with the honest summary and what OCT does not replace
    await expect(page.getByText("Zwei Dienste sprechen weiter mit dem Internet")).toBeVisible();
    const summary = page.locator(".wz-sum-list");
    await expect(summary).toContainText("Vorübergehend · SSH war nur für die Einrichtung offen");
    await expect(summary).toContainText("Übersprungen · Kein Backup erstellt.");
    await expect(page.getByRole("button", { name: "Zu den Lautsprechern" })).toBeVisible();
    // The final button reports the completion and leaves the wizard by itself (after about 0.5 s)
    await page.getByRole("button", { name: "Zu den Lautsprechern" }).click();
    await expect(page).not.toHaveURL(/setup-wizard/, { timeout: 10000 });

    // The UI paired before it verified (GAP-03 order)
    const order = ["finalize", "reboot-device", "pair-account", "verify-setup"];
    const seen = order.map((c) => calls.indexOf(c));
    expect(seen, calls.join(",")).toEqual([...seen].sort((a, b) => a - b));
    expect(
      seen.every((i) => i >= 0),
      calls.join(",")
    ).toBe(true);

    // On the speaker: no temp files, rootfs read-only (GAP-04), account written by the
    // firmware itself (GAP-03)
    const state = hw(
      "run",
      "ls /etc /mnt/nv | grep -c oct-new; mount | grep ubi0:rootfs; " +
        "grep -o '<acctMode>[^<]*\\|<isMultiDeviceAccount>[^<]*' " +
        "/mnt/nv/BoseApp-Persistence/1/SystemConfigurationDB.xml"
    );
    expect(state).toMatch(/^0$/m);
    expect(state).toContain("(ro,");
    expect(state).toContain("<acctMode>global");
    expect(state).toContain("<isMultiDeviceAccount>false");
    expect(margeUrl(await speaker(ip, "/info"))).toContain(new URL(oct).host);
    // GAP-36: the speaker took OCT's /full list; the non-radio slot came back unchanged
    if (nativeSlot) expect(slotItem(await speaker(ip, "/presets"))).toBe(nativeBefore);
    paired = true;
  } finally {
    if (paired && stayPaired) {
      console.log(`Left set up with this OCT; backup in ${backupDir}`);
    } else {
      hw("restore", backupDir);
      hw("restore-reboot");
      await expect
        .poll(async () => margeUrl(await speaker(ip, "/info")), {
          timeout: BOOT_MS,
          intervals: [10000],
        })
        .toBe(margeBefore);
    }
    await request.put(`${oct}/api/devices/${deviceId}/volume`, { data: { level: 1 } });
    // A booted speaker comes up in standby; switch it off only if it is not
    const playing = await (await request.get(`${oct}/api/devices/${deviceId}/now-playing`)).json();
    if (playing?.source !== "STANDBY") {
      await request.post(`${oct}/api/devices/${deviceId}/key?key=POWER&state=both`);
    }
  }
});
