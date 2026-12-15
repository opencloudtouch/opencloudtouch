/**
 * Real OCT: the alarm editor offers Once / Weekdays, shows the day of a one-off alarm and deletes
 * from the editor after a confirmation that names the alarm (re-test guide T74).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL and CYPRESS_HW_DEVICE_ID. It writes one alarm on OCT, twelve hours ahead and for
 * the weekdays, and deletes it again; no speaker is touched and the alarm cannot ring meanwhile.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct || !deviceId, "needs CYPRESS_OCT_URL and CYPRESS_HW_DEVICE_ID");

test("once and weekdays, then delete from the editor", async ({ page }) => {
  const ahead = new Date(Date.now() + 12 * 3600_000);
  const hour = String(ahead.getHours()).padStart(2, "0");
  const minute = String(ahead.getMinutes()).padStart(2, "0");

  await page.goto(`${oct}/alarms`);
  await page.getByTestId("alarm-add").first().click();
  const form = page.getByTestId("alarm-form");
  await expect(form.getByRole("heading", { name: "Neuer Wecker" })).toBeVisible();
  await form.getByTestId("alarm-device").selectOption(deviceId);
  await form.getByTestId("alarm-time-hour").selectOption(hour);
  await form.getByTestId("alarm-time-minute").selectOption(minute);

  await expect(form.getByTestId("alarm-repeat-once")).toHaveAttribute("aria-pressed", "true");
  await expect(form.getByTestId("alarm-once-line")).toContainText(`um ${hour}:${minute}`);
  await expect(form.getByTestId("alarm-day-0")).toHaveCount(0);

  await form.getByTestId("alarm-repeat-weekly").click();
  await expect(form.getByTestId("alarm-day-0")).toHaveAttribute("aria-pressed", "true");
  await expect(form.getByTestId("alarm-day-5")).toHaveAttribute("aria-pressed", "false");
  await form.getByTestId("alarm-save").click();
  await expect(page.getByTestId("alarm-form")).toHaveCount(0);

  const item = page.getByTestId("alarm-item").filter({ hasText: `${hour}:${minute}` });
  await expect(item).toHaveCount(1);
  await item.getByTestId("alarm-edit").click();
  await page.getByTestId("alarm-delete").click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText(`Wecker ${hour}:${minute} löschen?`);
  await expect(dialog).toContainText("Der Wecker klingelt danach nicht mehr.");
  await dialog.getByRole("button", { name: "Wecker löschen" }).click();
  await expect(item).toHaveCount(0);
});
