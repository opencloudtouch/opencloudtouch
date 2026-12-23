/**
 * Real hardware: a media library entry of "Zuletzt gespielt" is saved as a preset through its
 * save button, and the preset key then plays it (re-test guide T137).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Skips without CYPRESS_OCT_URL,
 * CYPRESS_HW_DEVICE_ID and CYPRESS_HW_DLNA_PRESET (an EMPTY slot), and when OCT holds no playable
 * media library recent for the speaker (play a title from the media library first).
 * Changes on the speaker: stores the slot, plays it at volume 1, empties the slot again; ends in
 * standby at volume 1.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const slot = Number(process.env.CYPRESS_HW_DLNA_PRESET ?? "0");
const device = `${oct}/api/devices/${encodeURIComponent(deviceId)}`;
const presets = `${oct}/api/presets/${encodeURIComponent(deviceId)}`;

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(
  !oct || !deviceId || !(slot >= 1 && slot <= 6),
  "needs CYPRESS_OCT_URL, CYPRESS_HW_DEVICE_ID and CYPRESS_HW_DLNA_PRESET"
);
test.setTimeout(120000);

test("a media library recent is saved as a preset and plays", async ({ page, request }) => {
  const before = await (await request.get(`${device}/now-playing`)).json();
  // Never starts over someone's playback: skipped unless the speaker is in standby.
  test.skip(before.source !== "STANDBY", "speaker in use");
  const slots: { preset_number: number }[] = await (await request.get(presets)).json();
  expect(
    slots.some((p) => p.preset_number === slot),
    "the slot must be empty"
  ).toBe(false);
  const recents: { name: string; source: string; playable: boolean }[] = await (
    await request.get(`${device}/recents`)
  ).json();
  const target = recents.find((r) => r.source === "STORED_MUSIC" && r.playable)?.name;
  test.skip(!target, "needs a media library recent: play a title from the media library first");

  try {
    await page.goto(`${oct}/?device=${encodeURIComponent(deviceId)}`);
    const section = page.locator('[data-test="dv-recents"]');
    await section
      .getByRole("button", { name: `„${target}“ als Preset speichern` })
      .first()
      .click({ timeout: 20000 });
    const sheet = page.getByRole("dialog", { name: "Preset wählen" });
    await sheet.getByRole("button", { name: new RegExp(`^Preset ${slot},`) }).click();
    // A folder without a title first asks: this spec saves anyway.
    const anyway = page.getByRole("button", { name: "Trotzdem speichern" });
    const saved = page.getByText(`Preset ${slot} gespeichert.`);
    await expect(saved.or(anyway)).toBeVisible({ timeout: 60000 });
    if (await anyway.isVisible()) await anyway.click();
    await expect(saved).toBeVisible({ timeout: 60000 });

    const stored = await (await request.get(`${presets}/${slot}`)).json();
    expect(stored.dlna).toBe(true);
    expect(stored.station_name).toBe(target);

    await request.post(`${device}/key?key=PRESET_${slot}&state=both`);
    await request.put(`${device}/volume`, { data: { level: 1 } });
    await expect
      .poll(
        async () => {
          const np = await (await request.get(`${device}/now-playing`)).json();
          return np.source === "STORED_MUSIC" && np.preset_number === slot;
        },
        { timeout: 45000, message: "the preset key plays the saved entry" }
      )
      .toBe(true);
  } finally {
    await request.delete(`${presets}/${slot}`);
    await request.put(`${device}/volume`, { data: { level: 1 } });
    const np = await (await request.get(`${device}/now-playing`)).json();
    if (np.source !== "STANDBY") await request.post(`${device}/key?key=POWER&state=both`);
  }
});
