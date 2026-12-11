/// <reference types="node" />
/**
 * Real hardware: wizard step 8 ("Prüfung") puts the speaker into OCT's one household Marge account.
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw); skips without CYPRESS_OCT_URL,
 * CYPRESS_HW_DEVICE_ID and CYPRESS_HW_HOUSEHOLD (the expected household account id).
 * Opens the wizard at step 8 for the device, clicks "Geräte-Setup abschließen" and expects the
 * household line with that account (finalize writes nothing account-related: GAP-03). With
 * CYPRESS_HW_REBOOT=1 it also clicks the restart button (sync + the firmware's sys reboot), then
 * "Vollständige Überprüfung starten", which pairs the speaker through its own setMargeAccount
 * before verifying, and waits until the speaker's own /info (port 8090) reports the household
 * account with the same number of presets as before. Writes to the speaker: Sources.xml only on
 * a factory-new speaker; with CYPRESS_HW_REBOOT=1 a reboot and the pairing call. The speaker
 * must reach this OCT (its override and hosts point here) for the pairing round trip.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const household = process.env.CYPRESS_HW_HOUSEHOLD ?? "";
const reboot = process.env.CYPRESS_HW_REBOOT === "1";
const BOOT_MS = 240000; // reboot plus the speaker's first /full

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct || !deviceId || !household, "needs CYPRESS_OCT_URL, _HW_DEVICE_ID, _HW_HOUSEHOLD");
test.setTimeout(BOOT_MS + 120000);

async function speakerText(ip: string, path: string): Promise<string> {
  try {
    const res = await fetch(`http://${ip}:8090${path}`, { signal: AbortSignal.timeout(5000) });
    return res.ok ? await res.text() : "";
  } catch {
    return ""; // rebooting
  }
}
const presetCount = (xml: string) => (xml.match(/<preset id/g) ?? []).length;

test("wizard step 8 puts the speaker into the household account", async ({ page, request }) => {
  const list: { devices: { device_id: string; ip: string }[] } = await (
    await request.get(`${oct}/api/devices`)
  ).json();
  const ip = list.devices.find((d) => d.device_id === deviceId)?.ip ?? "";
  expect(ip, "device in OCT's list").not.toBe("");
  const presetsBefore = presetCount(await speakerText(ip, "/presets"));

  await page.goto(`${oct}/setup-wizard?deviceId=${deviceId}&step=8`);
  await page.getByRole("button", { name: "Geräte-Setup abschließen" }).click();
  await expect(
    page.getByText(`Lautsprecher nutzt das gemeinsame OCT-Konto: ${household}`)
  ).toBeVisible({ timeout: 60000 });
  if (!reboot) return;

  await page.getByRole("button", { name: "Gerät jetzt neu starten" }).click();
  await expect(page.getByText("Neustart abgeschlossen")).toBeVisible({ timeout: BOOT_MS });
  // GAP-03: the account is paired only now, with the OCT override active after the reboot
  await page.getByRole("button", { name: "Vollständige Überprüfung starten" }).click();
  await expect
    .poll(
      async () => {
        const info = await speakerText(ip, "/info");
        const account = info.match(/<margeAccountUUID>(\d*)</)?.[1] ?? "";
        return `${account}/${presetCount(await speakerText(ip, "/presets"))}`;
      },
      { timeout: BOOT_MS, intervals: [10000] }
    )
    .toBe(`${household}/${presetsBefore}`);
});
