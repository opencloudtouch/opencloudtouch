/**
 * Real OCT: the alarm editor is an own view (the list is hidden while it is open), offers the
 * repeat choices as rows, lets one alarm wake several speakers and deletes with an inline
 * confirmation instead of a dialog (re-test guides T74, T105, T106 and T108).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL and CYPRESS_HW_DEVICE_ID. It writes one alarm on OCT, twelve hours ahead and for
 * the weekdays, and deletes it again; no speaker is touched and the alarm cannot ring meanwhile.
 * With a second known speaker (CYPRESS_HW_DEVICE_ID_2) the alarm is saved for both.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const secondId = process.env.CYPRESS_HW_DEVICE_ID_2 ?? "";

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct || !deviceId, "needs CYPRESS_OCT_URL and CYPRESS_HW_DEVICE_ID");

test("own editor view, repeat rows, several speakers, inline delete", async ({ page }) => {
  const ahead = new Date(Date.now() + 12 * 3600_000);
  const hour = String(ahead.getHours()).padStart(2, "0");
  const minute = String(ahead.getMinutes()).padStart(2, "0");
  const time = `${hour}:${minute}`;

  await page.goto(`${oct}/alarms?device=${deviceId}`);
  await page.getByTestId("alarm-add").first().click();
  await expect(page).toHaveURL(/\/alarms\/new\?device=/);
  const form = page.getByTestId("alarm-form");
  await expect(form.getByRole("heading", { name: "Neuer Wecker" })).toBeVisible();
  // the list is hidden while the editor is open, and nothing opens on top of it
  await expect(page.getByTestId("alarm-item")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await form.getByTestId("alarm-time-hour").selectOption(hour);
  await form.getByTestId("alarm-time-minute").selectOption(minute);
  await expect(form.getByTestId("alarm-row-repeat")).toContainText("Werktags");
  await form.getByTestId("alarm-row-repeat").click();
  await form.getByTestId("alarm-repeat-custom").check();
  await expect(form.getByTestId("alarm-day-0")).toHaveAttribute("aria-pressed", "true");
  await expect(form.getByTestId("alarm-day-5")).toHaveAttribute("aria-pressed", "false");
  await form.getByTestId("alarm-repeat-workdays").check();
  await expect(form.getByTestId("alarm-day-0")).toHaveCount(0);

  await form.getByTestId("alarm-row-speakers").click();
  await expect(form.getByTestId(`alarm-device-${deviceId}`)).toBeChecked();
  if (secondId) await form.getByTestId(`alarm-device-${secondId}`).check();
  await form.getByTestId("alarm-row-preset").click();
  await expect(form.getByTestId("alarm-row-preset")).toContainText(
    secondId ? "Nr. 1 · je Gerät" : "Nr. 1"
  );
  await form.getByTestId("alarm-row-duration").click();
  await expect(form.getByTestId("alarm-duration-none")).toHaveText("Nie");
  await form.getByTestId("alarm-save").click();
  await expect(page).toHaveURL(/\/alarms\?device=/);

  const item = page.getByTestId("alarm-item").filter({ hasText: time });
  await expect(item).toHaveCount(1);
  if (secondId) await expect(item.getByTestId("alarm-facts")).toContainText("je Gerät");
  await item.getByTestId("alarm-edit").click();
  await expect(page.getByTestId("alarm-item")).toHaveCount(0);
  await page.getByTestId("alarm-delete").click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  const confirm = page.getByTestId("alarm-delete-confirm");
  await expect(confirm).toContainText(`Wecker ${time} löschen?`);
  await expect(confirm.getByTestId("alarm-delete-cancel")).toBeFocused();
  await confirm.getByTestId("alarm-delete-yes").click();
  await expect(page.getByTestId("alarm-status")).toContainText("Wecker gelöscht.");
  await expect(page.getByTestId("alarm-item").filter({ hasText: time })).toHaveCount(0);
});
