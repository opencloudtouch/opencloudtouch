/// <reference types="node" />
/**
 * Real hardware: a preset changed on the speaker while OCT was down shows in OCT after OCT is
 * back, without "Vom Gerät laden" (GAP-19, re-test guide T12).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw); skips without CYPRESS_OCT_URL,
 * CYPRESS_HW_DEVICE_ID, CYPRESS_HW_PRESET (a slot holding a radio preset), CYPRESS_HW_STOP_CMD
 * and CYPRESS_HW_START_CMD (shell commands that stop and start the TEST OCT, e.g.
 * "ssh <host> docker stop opencloudtouch-test"). Renames that slot on the speaker through its
 * own API while OCT is stopped (same station), checks OCT shows the new name after the start,
 * then restores the old name. No playback.
 */
import { execSync } from "node:child_process";
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const slot = Number(process.env.CYPRESS_HW_PRESET);
const stopCmd = process.env.CYPRESS_HW_STOP_CMD ?? "";
const startCmd = process.env.CYPRESS_HW_START_CMD ?? "";
const NAME = `OCT Reconcile ${new Date().toISOString().slice(11, 19)}`;

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(
  !oct || !deviceId || !(slot >= 1 && slot <= 6) || !stopCmd || !startCmd,
  "needs CYPRESS_OCT_URL, _HW_DEVICE_ID, _HW_PRESET, _HW_STOP_CMD, _HW_START_CMD"
);
test.setTimeout(300000);

const escapeXml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

async function storeName(ip: string, item: string, name: string): Promise<void> {
  const body = item.replace(
    /<itemName>[^<]*<\/itemName>/,
    `<itemName>${escapeXml(name)}</itemName>`
  );
  const res = await fetch(`http://${ip}:8090/storePreset`, {
    method: "POST",
    headers: { "Content-Type": "text/xml" },
    body: `<preset id="${slot}">${body}</preset>`,
    signal: AbortSignal.timeout(10000),
  });
  expect(res.ok, `storePreset ${res.status}`).toBeTruthy();
}

async function octUp(): Promise<boolean> {
  try {
    return (await fetch(`${oct}/health`, { signal: AbortSignal.timeout(3000) })).ok;
  } catch {
    return false;
  }
}

test("a preset renamed while OCT was down shows after OCT is back", async ({ page }) => {
  const row = await (await fetch(`${oct}/api/devices/${deviceId}`)).json();
  const ip: string = row.ip;
  const xml = await (await fetch(`http://${ip}:8090/presets`)).text();
  const preset = new RegExp(`<preset id="${slot}"[\\s\\S]*?</preset>`).exec(xml)?.[0];
  // Needs a preset in the slot: skipped when it is empty.
  test.skip(!preset, `slot ${slot} is empty`);
  const item = /<ContentItem[\s\S]*<\/ContentItem>/.exec(preset ?? "")?.[0] ?? "";
  const original = /<itemName>([^<]*)/.exec(preset ?? "")?.[1] ?? "";

  try {
    execSync(stopCmd, { stdio: "inherit" });
    await expect.poll(octUp, { timeout: 60000 }).toBe(false);
    await storeName(ip, item, NAME);

    execSync(startCmd, { stdio: "inherit" });
    await expect.poll(octUp, { timeout: 120000, intervals: [2000] }).toBe(true);

    // No "Vom Gerät laden": OCT read the speaker's presets when it reconnected
    await page.goto(`/?device=${encodeURIComponent(deviceId)}`);
    await expect(page.getByTestId(`preset-play-${slot}`)).toHaveAttribute("title", NAME, {
      timeout: 60000,
    });
  } finally {
    if (!(await octUp())) execSync(startCmd, { stdio: "inherit" });
    await storeName(ip, item, original);
  }
});
