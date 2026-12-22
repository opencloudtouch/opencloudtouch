/**
 * Real hardware: narrow-screen polish found on a 320 px phone (re-test guide T127–T130). The gear
 * menu items change colour on hover, the top navigation never lets a label stick out of its
 * entry, cut-off names in the source dialog carry their whole text as tooltip, and the album
 * button of the DLNA path row says where it goes.
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Skips without CYPRESS_OCT_URL
 * and CYPRESS_HW_DEVICE_ID; the DLNA part skips without a ready media server. Read only: menus and
 * dialogs are opened and closed again, nothing is played or saved.
 */
import { expect, test, type Page } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const devicePage = `${oct}/?device=${encodeURIComponent(deviceId)}`;

test.use({ locale: "de-DE", viewport: { width: 320, height: 800 } });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct || !deviceId, "needs CYPRESS_OCT_URL and CYPRESS_HW_DEVICE_ID");
test.setTimeout(3 * 60000);

const background = (page: Page, selector: string, index = 0) =>
  page
    .locator(selector)
    .nth(index)
    .evaluate((e) => getComputedStyle(e).backgroundColor);

test("T127: a gear menu item changes its background on hover", async ({ page }) => {
  await page.goto(devicePage);
  await page.locator('[data-test="gear-button"]').first().click({ timeout: 20000 });
  await expect(page.getByRole("menu")).toBeVisible();
  const resting = await background(page, ".gm-item", 1);
  await page.locator(".gm-item").nth(1).hover();
  await expect.poll(() => background(page, ".gm-item", 1)).not.toBe(resting);
});

test("T128: at 320 px no navigation label sticks out of its entry, in any page", async ({
  page,
}) => {
  for (const path of ["/", "/multiroom", "/alarms", "/settings", "/about"]) {
    await page.goto(`${oct}${path}?device=${encodeURIComponent(deviceId)}`);
    const active = page.locator('.nav-link[aria-current="page"]');
    await expect(active).toBeVisible({ timeout: 20000 });
    const out = await page.locator(".nav-link").evaluateAll((links) =>
      links.map((a) => {
        const label = a.querySelector(".nav-label")!.getBoundingClientRect();
        const box = a.getBoundingClientRect();
        const visible = label.width > 2;
        return visible ? Math.max(box.left - label.left, label.right - box.right) : 0;
      })
    );
    expect(Math.max(...out), path).toBeLessThanOrEqual(0.5);
    // the label is still the entry's name and its tooltip
    const name = await active.locator(".nav-label").textContent();
    await expect(active).toHaveAttribute("title", name ?? "");
    for (const link of await page.locator(".nav-link").all()) {
      expect((await link.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(44);
    }
  }
});

test("T129 + T130: cut-off DLNA names have a tooltip, the album button names its target", async ({
  page,
}) => {
  await page.goto(devicePage);
  await page
    .locator('[data-test="device-card"]')
    .getByRole("button", { name: "Durchsuchen" })
    .click();
  const dialog = page.locator("dialog.dlg");
  await dialog.locator(".rs-src label", { hasText: "DLNA" }).click();
  const open = dialog.getByRole("button", { name: /^.+ öffnen$/ }).first();
  await expect(open.or(dialog.locator(".dsl-empty"))).toBeVisible({ timeout: 60000 });
  // Needs a ready media server in the network: skipped otherwise.
  test.skip((await open.count()) === 0, "no ready media server in the network");
  await open.click();
  await expect(dialog.locator(".dlb-list")).toBeVisible({ timeout: 60000 });

  // every text cut off with an ellipsis or a line clamp carries its whole text in a title
  const untitled = await dialog.locator(".dlb-line, .dlb-fname, .dlb-crumb").evaluateAll((els) =>
    els
      .filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)
      .filter(
        (e) => !(e.closest("[title]")?.getAttribute("title") ?? "").includes(e.textContent!.trim())
      )
      .map((e) => e.textContent)
  );
  expect(untitled).toEqual([]);

  const album = dialog.locator(".rs-album");
  if ((await album.count()) > 0) {
    await expect(album).toHaveAccessibleName("Zu allen Alben");
    await expect(album).toHaveAttribute("title", "Zu allen Alben");
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});
