/**
 * Real hardware: the "Wake-Timer" panel on the device card (re-test guide T115). The panel offers
 * 1/4/8 hours (a chip only selects), + moves the switch-on time to the next quarter hour, Start
 * stores the wake timer in OCT at exactly the time shown, and "Löschen" removes it again.
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Skips without CYPRESS_OCT_URL
 * and CYPRESS_HW_DEVICE_ID. Changes on the speaker: none; the wake timer is deleted again long
 * before it is due (afterEach deletes it as well).
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const device = `${oct}/api/devices/${encodeURIComponent(deviceId)}`;

test.use({ locale: "de-DE", timezoneId: "Europe/Berlin" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct || !deviceId, "needs CYPRESS_OCT_URL and CYPRESS_HW_DEVICE_ID");

test.afterEach(async ({ request }) => {
  await request.delete(`${device}/wake-timer`);
});

test("the wake timer panel sets the time shown and deletes it", async ({ page, request }) => {
  await request.delete(`${device}/wake-timer`);
  await page.goto(`${oct}/?device=${encodeURIComponent(deviceId)}`);
  const pill = page.getByTestId("tm-wake");
  await pill.click({ timeout: 20000 });

  await expect(page.getByRole("button", { name: "1 Std." })).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  await page.getByRole("button", { name: "8 Std." }).click();
  await expect(page.getByTestId("tm-value")).toContainText("in 8 Std.");
  // selecting set nothing yet
  expect((await (await request.get(`${device}/wake-timer`)).json())?.wakes_at).toBeNull();

  await page.getByTestId("tm-plus").click();
  const value = page.getByTestId("tm-value").locator("[aria-hidden]");
  // waits for the new time: read at once, the text may still be the old one
  await expect(value).toHaveText(/^\d\d:(00|15|30|45)$/);
  const shown = (await value.innerText()).trim();
  await page.getByTestId("tm-start").click();

  await expect(pill).toHaveText(shown, { timeout: 10000 });
  const stored = (await (await request.get(`${device}/wake-timer`)).json())?.wakes_at;
  const at = new Date(stored);
  const local = new Intl.DateTimeFormat("de-DE", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Berlin",
  }).format(at);
  expect(local).toBe(shown);

  await pill.click();
  await page.getByRole("button", { name: "Löschen" }).click();
  await expect(pill).toHaveText("Wake-Timer");
  expect((await (await request.get(`${device}/wake-timer`)).json())?.wakes_at).toBeNull();
});
