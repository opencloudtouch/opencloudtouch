/// <reference types="node" />
/**
 * Real hardware: a speaker the search could not read is named with its address, and "check
 * again" reads it through the probe endpoint (re-test guide T87).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw); skips without CYPRESS_OCT_URL
 * and CYPRESS_HW_DEVICE_ID. Only the search stream is faked in the browser (the failure); the
 * probe goes to the real test speaker (read-only) and the manual IP list is restored afterwards.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct || !deviceId, "needs CYPRESS_OCT_URL and CYPRESS_HW_DEVICE_ID");

test("the unreachable speaker is named and read again on request", async ({ page, request }) => {
  const body = await (await request.get(`${oct}/api/devices`)).json();
  const speaker = (body.devices ?? body).find(
    (d: { device_id: string }) => d.device_id === deviceId
  );
  expect(speaker, "test speaker known to the test OCT").toBeTruthy();
  const manual: string[] = (await (await request.get(`${oct}/api/settings/manual-ips`)).json()).ips;

  const sse = (event: string, data: object) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  await page.route("**/api/devices/discover/stream", (route) =>
    route.fulfill({
      contentType: "text/event-stream",
      body:
        sse("started", {}) +
        sse("device_failed", { ip: speaker.ip, error: "timeout" }) +
        sse("completed", { discovered: 1, synced: 0, failed: 1 }),
    })
  );
  try {
    await page.goto("/settings");
    await page.getByRole("button", { name: "Jetzt suchen" }).click();
    const notice = page.locator('[data-test="unreachable-devices"]');
    await expect(notice).toContainText(speaker.ip);
    await notice
      .locator("li", { hasText: speaker.ip })
      .getByRole("button", { name: /^Erneut prüfen/ })
      .click();
    await expect(notice).toContainText("wurde hinzugefügt", { timeout: 30000 });
  } finally {
    await request.post(`${oct}/api/settings/manual-ips`, { data: { ips: manual } });
  }
});
