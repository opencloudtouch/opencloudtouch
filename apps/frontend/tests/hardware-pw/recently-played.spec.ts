/**
 * Real hardware: the device card lists what the speaker played ("Zuletzt gespielt"), a tap on an
 * entry plays it and the row then reads "Läuft" (plan W2, re-test guide T66).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Skips without CYPRESS_OCT_URL
 * and CYPRESS_HW_DEVICE_ID, and when OCT holds no playable recent for the speaker (play a preset
 * first). Changes on the speaker: plays the second-newest entry at volume 1.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const device = `${oct}/api/devices/${encodeURIComponent(deviceId)}`;

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct || !deviceId, "needs CYPRESS_OCT_URL and CYPRESS_HW_DEVICE_ID");

test("a tapped recent plays and is marked as playing", async ({ page, request }) => {
  test.setTimeout(90_000);
  const recents: { name: string; playable: boolean }[] = await (
    await request.get(`${device}/recents`)
  ).json();
  const playable = recents.filter((r) => r.playable);
  // Needs two playable recents (play two presets first): skipped otherwise.
  test.skip(playable.length < 2, "needs two playable recents: play two presets first");
  const target = playable[1]?.name ?? "";

  await page.goto(`${oct}/?device=${encodeURIComponent(deviceId)}`);
  const section = page.locator('[data-test="dv-recents"]');
  await expect(section.getByRole("heading", { name: "Zuletzt gespielt" })).toBeVisible({
    timeout: 20000,
  });
  await expect(
    section.getByText(new RegExp(`^${Math.min(playable.length, 10)} von 50$`))
  ).toBeVisible();

  await section.getByRole("button", { name: `${target} abspielen` }).click();
  await request.put(`${device}/volume`, { data: { level: 1 } });
  await expect
    .poll(
      async () => {
        const np = await (await request.get(`${device}/now-playing`)).json();
        // a media library title is named in `track`, a folder in `album`, a station in `station_name`
        const names = np?.source === "STORED_MUSIC" ? [np.track, np.album] : [np?.station_name];
        return names.includes(target);
      },
      { timeout: 45000, message: `the speaker plays ${target}` }
    )
    .toBe(true);
  await request.put(`${device}/volume`, { data: { level: 1 } });

  const row = section.getByRole("button", { name: `${target} abspielen` });
  await expect(row.getByText("Läuft")).toBeVisible({ timeout: 20000 });
});
