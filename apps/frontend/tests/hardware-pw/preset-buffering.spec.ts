/// <reference types="node" />
/**
 * Real hardware: a preset start shows "Puffert…" on its row while the speaker reports
 * BUFFERING_STATE, and "Läuft" only after it (re-test guide T86).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw); skips without CYPRESS_OCT_URL,
 * CYPRESS_HW_DEVICE_ID and CYPRESS_HW_PRESET (a preset that is not the current one). Sets the
 * volume to 1 first and pauses at the end. With HW_LISTEN=1 and HW_MIC (see listen.ts) it also
 * checks that the speaker is audible once the row says "Läuft" (volume HW_LISTEN_VOLUME for that
 * check only, raised in steps until it is 10 dB over the room noise measured before it played).
 */
import { expect, test } from "@playwright/test";
import { audibleVolume, listening, room } from "./listen";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const preset = Number(process.env.CYPRESS_HW_PRESET);
const device = `${oct}/api/devices/${encodeURIComponent(deviceId)}`;

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(
  !oct || !deviceId || !(preset >= 1 && preset <= 6),
  "needs CYPRESS_OCT_URL, _HW_DEVICE_ID, _HW_PRESET"
);
test.setTimeout(120000);

test("the preset row shows Puffert before Läuft", async ({ page, request }) => {
  await request.put(`${device}/volume`, { data: { level: 1 } });
  expect((await (await request.get(`${device}/volume`)).json()).actual).toBe(1);

  await page.goto(`/?device=${encodeURIComponent(deviceId)}`);
  const row = page.getByTestId(`preset-${preset}`);
  await expect(row).toBeVisible({ timeout: 20000 });
  await expect(row).not.toHaveClass(/pr--(playing|paused)/);
  const noise = listening ? await room() : 0; // the room before the speaker plays

  // Records every row state the user could see, in order
  await row.evaluate((el) => {
    const w = window as unknown as { __rows: string[] };
    w.__rows = [];
    const read = () => {
      const s = /pr--(\w+)/.exec(el.className)?.[1] ?? "idle";
      if (w.__rows.at(-1) !== s) w.__rows.push(s);
    };
    read();
    new MutationObserver(read).observe(el, { attributes: true, attributeFilter: ["class"] });
  });
  await page.getByTestId(`preset-play-${preset}`).click();
  await expect(row).toHaveClass(/pr--playing/, { timeout: 30000 });

  const seen = await page.evaluate(() => (window as unknown as { __rows: string[] }).__rows);
  expect(seen.join(" ")).toMatch(/^idle starting buffering playing$/);
  if (listening) {
    // Audible over the room noise measured before: only for this check the volume goes up
    try {
      await audibleVolume(noise, (level) => request.put(`${device}/volume`, { data: { level } }));
    } finally {
      await request.put(`${device}/volume`, { data: { level: 1 } });
    }
  }
  await request.post(`${device}/key?key=PAUSE&state=both`);
});
