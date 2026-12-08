/// <reference types="node" />
/**
 * Real hardware: the open page follows changes again after the OCT server restarted
 * (the device event stream reconnects by itself; no page reload).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw); skips without
 * CYPRESS_OCT_URL, CYPRESS_HW_DEVICE_ID, CYPRESS_HW_PRESET (a RADIO preset slot) and
 * CYPRESS_HW_RESTART_CMD (a shell command that restarts the TEST OCT, e.g. an ssh call to its
 * container host). Renames that preset through OCT's API after the restart, checks the open
 * page shows the new name, then restores the old name. No playback.
 */
import { execSync } from "node:child_process";
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const slot = Number(process.env.CYPRESS_HW_PRESET);
const restartCmd = process.env.CYPRESS_HW_RESTART_CMD ?? "";

interface Preset {
  preset_number: number;
  station_name: string;
  dlna?: boolean;
  [key: string]: unknown;
}

const save = (p: Preset, name: string) =>
  fetch(`${oct}/api/presets/set`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      device_id: deviceId,
      preset_number: slot,
      station_uuid: p.station_uuid,
      station_name: name,
      station_url: p.station_url,
      station_homepage: p.station_homepage,
      station_favicon: p.station_favicon,
      source_tab: p.source_tab,
    }),
  });

async function waitForServer(): Promise<void> {
  const until = Date.now() + 90000;
  while (Date.now() < until) {
    try {
      if ((await fetch(`${oct}/api/devices`)).ok) return;
    } catch {
      // still starting
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("OCT did not answer within 90 s after the restart");
}

// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct || !deviceId || !(slot >= 1 && slot <= 6) || !restartCmd, "hardware env missing");

test("shows a preset change made after a server restart without a reload", async ({ page }) => {
  const presets = (await (await fetch(`${oct}/api/presets/${deviceId}`)).json()) as Preset[];
  const original = presets.find((p) => p.preset_number === slot);
  if (!original || original.dlna) throw new Error(`Slot ${slot} must hold a radio preset.`);
  const row = page.locator(`[data-testid="preset-${slot}"]`);
  // The page's device event stream answered: opened on load, reopened after the restart.
  const streamOpen = () =>
    page.waitForResponse((r) => r.url().includes("/api/events/device-stream") && r.ok(), {
      timeout: 120000,
    });
  try {
    const opened = streamOpen();
    await page.goto(`/?device=${encodeURIComponent(deviceId)}`);
    await opened;
    await expect(row).toContainText(original.station_name, { timeout: 20000 });

    const reopened = streamOpen();
    execSync(restartCmd, { stdio: "inherit", timeout: 60000 });
    await waitForServer();
    await reopened;

    const renamed = `${original.station_name} (restart check)`;
    expect((await save(original, renamed)).status).toBe(201);
    await expect(row).toContainText(renamed, { timeout: 30000 });
  } finally {
    await save(original, original.station_name);
  }
});
