/**
 * Real hardware network: hiding a media server in the settings is stored and survives a reload
 * (re-test guide T48).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL. Needs at least one media server in the network. Hides the first known server
 * through the settings page, reloads and expects the switch to stay off; the server is shown
 * again afterwards.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct, "needs CYPRESS_OCT_URL");

let serverId = "";

test.beforeAll(async ({ request }) => {
  const list = await (await request.get(`${oct}/api/dlna/search-settings?discover=true`)).json();
  // Needs a media server in the network: skipped otherwise.
  test.skip(list.length === 0, "no media server in the network");
  serverId = list[0].server_id;
});

test.afterAll(async ({ request }) => {
  if (serverId) {
    await request.put(`${oct}/api/dlna/servers/${serverId}/hidden`, { data: { hidden: false } });
  }
});

test("a hidden media server stays hidden after a reload", async ({ page, request }) => {
  await request.put(`${oct}/api/dlna/servers/${serverId}/hidden`, { data: { hidden: false } });
  await page.goto(`${oct}/settings`);
  const row = page.locator(`[id="st-dlna-${serverId}"]`);
  const shown = row.getByRole("switch", { name: /im Quellendialog anzeigen/i });
  await expect(shown).toHaveAttribute("aria-checked", "true");

  await shown.click();
  await expect(shown).toHaveAttribute("aria-checked", "false");

  await page.reload();
  await expect(row.getByRole("switch", { name: /im Quellendialog anzeigen/i })).toHaveAttribute(
    "aria-checked",
    "false"
  );
});
