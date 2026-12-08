/// <reference types="node" />
/**
 * Real hardware: removing a ready media server in the list of one speaker removes it from every
 * speaker of the household account and leaves all presets unchanged (14.C H-C4, 14.D package 2).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw); skips without CYPRESS_OCT_URL,
 * CYPRESS_HW_DEVICE_ID (speaker A), CYPRESS_HW_OTHER_DEVICE_ID (speaker B, same household
 * account) and CYPRESS_HW_DLNA_SERVER (a server used by no preset).
 * Sets the server up on speaker A through the UI when it is not READY there yet, clicks
 * "<server> entfernen" in A's list and confirms, then expects both speakers to drop it from their
 * own /sources, both lists to show "Nicht eingerichtet" and both preset lists to be unchanged.
 * Writes to the speakers: the server's source on A (and through the household on B), removed.
 */
import { expect, test, type Page } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceA = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const deviceB = process.env.CYPRESS_HW_OTHER_DEVICE_ID ?? "";
const server = process.env.CYPRESS_HW_DLNA_SERVER ?? "";
const SYNC_MS = 30000; // speaker callback, OCT push, the speaker's /full

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(
  !oct || !deviceA || !deviceB || !server,
  "needs CYPRESS_OCT_URL, _HW_DEVICE_ID, _HW_OTHER_DEVICE_ID, _HW_DLNA_SERVER"
);
test.setTimeout(240000);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const speakerText = async (ip: string, path: string) =>
  (await fetch(`http://${ip}:8090${path}`, { signal: AbortSignal.timeout(5000) })).text();

/** The server's status in the speaker's own /sources ("" when not listed). */
async function sourceStatus(ip: string, udn: string): Promise<string> {
  const xml = await speakerText(ip, "/sources");
  const item = (xml.match(/<sourceItem [^>]*>/g) ?? []).find((s) =>
    s.toLowerCase().includes(`sourceaccount="${udn.toLowerCase()}`)
  );
  return item?.match(/status="(\w+)"/)?.[1] ?? "";
}

/** Polls until the status matches; returns the elapsed ms or -1 after the timeout. */
async function waitStatus(ip: string, udn: string, want: string, timeout: number) {
  const t0 = Date.now();
  while (Date.now() - t0 <= timeout) {
    if ((await sourceStatus(ip, udn)) === want) return Date.now() - t0;
    await sleep(500);
  }
  return -1;
}

/** The server's row in the play mode's DLNA list of the device, once the network search ended. */
async function serverRow(page: Page, deviceId: string) {
  await page.goto(`${oct}/?device=${encodeURIComponent(deviceId)}`);
  await page
    .locator('[data-test="device-card"]')
    .getByRole("button", { name: "Durchsuchen" })
    .click();
  const dialog = page.locator("dialog.dlg");
  await dialog.locator(".rs-src button", { hasText: "DLNA" }).click();
  await expect(dialog.locator(".dsl-row").first()).toBeVisible({ timeout: 60000 });
  await expect(dialog.locator(".dsl-loading")).toHaveCount(0, { timeout: 60000 });
  return dialog.locator(".dsl-row", { has: page.locator(".dsl-name", { hasText: server }) });
}

test("removing a ready server on one speaker removes it on every speaker", async ({
  page,
  request,
}) => {
  const { devices }: { devices: { device_id: string; ip: string }[] } = await (
    await request.get(`${oct}/api/devices`)
  ).json();
  const ipOf = (id: string) => devices.find((d) => d.device_id === id)?.ip ?? "";
  const [ipA, ipB] = [ipOf(deviceA), ipOf(deviceB)];
  expect(ipA && ipB, "both devices in OCT's list").toBeTruthy();
  const { servers }: { servers: { server_id: string; name: string }[] } = await (
    await request.get(`${oct}/api/dlna/native?device_id=${deviceA}`)
  ).json();
  const udn = servers.find((s) => s.name === server)?.server_id ?? "";
  expect(udn, "server discovered by OCT").not.toBe("");

  if ((await sourceStatus(ipA, udn)) !== "READY") {
    const row = await serverRow(page, deviceA);
    await row.getByRole("button", { name: `${server} einrichten` }).click();
    await expect(page.getByText(`${server} ist eingerichtet.`)).toBeVisible({ timeout: 60000 });
    expect(await waitStatus(ipA, udn, "READY", SYNC_MS), "READY on A").toBeGreaterThanOrEqual(0);
  }
  const presetsBefore = [await speakerText(ipA, "/presets"), await speakerText(ipB, "/presets")];

  const rowA = await serverRow(page, deviceA);
  await expect(rowA.locator(".dsl-state")).toHaveText("Bereit");
  await rowA.getByRole("button", { name: `${server} entfernen` }).click();
  await expect(page.locator("#confirm-dialog-message")).toContainText("allen Lautsprechern");
  await page.getByTestId("confirm-dialog-confirm").click();
  await expect(page.getByTestId("confirm-dialog-confirm")).toHaveCount(0, { timeout: 60000 });

  for (const [name, ip] of Object.entries({ A: ipA, B: ipB })) {
    const gone = await waitStatus(ip, udn, "", SYNC_MS);
    console.log(`${name} dropped it after ${gone} ms`);
    expect(gone, `${name} drops the server`).toBeGreaterThanOrEqual(0);
  }
  for (const id of [deviceA, deviceB]) {
    const row = await serverRow(page, id);
    await expect(row.locator(".dsl-state")).toHaveText("Nicht eingerichtet");
  }
  expect([await speakerText(ipA, "/presets"), await speakerText(ipB, "/presets")]).toEqual(
    presetsBefore
  );
});
