/// <reference types="node" />
/**
 * Real hardware: Marge calls OCT did not serve before Milestone 7 (GAP-10, GAP-13; re-test
 * guide T28, T29).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL (the LAN address the speaker reaches), CYPRESS_HW_DEVICE_ID,
 * CYPRESS_HW_MARGE=1 and OCT_HW_SPEAKER_IP (read-only `logread` through
 * apps/backend/scripts/hw_speaker.py).
 *
 * Before: the speaker is set up with this OCT (wizard-pairing.spec.ts with
 * CYPRESS_HW_STAY_PAIRED=1). Changes: none on the speaker; its support upload goes to OCT,
 * which discards it.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const deviceId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const ip = process.env.OCT_HW_SPEAKER_IP ?? "";
const enabled = process.env.CYPRESS_HW_MARGE === "1";
const backendDir = path.resolve(import.meta.dirname, "../../../backend");
const python = process.env.CYPRESS_HW_PYTHON ?? "python";

test.skip(
  !oct || !deviceId || !ip || !enabled,
  "needs CYPRESS_OCT_URL, _HW_DEVICE_ID, _HW_MARGE=1, OCT_HW_SPEAKER_IP"
);

const logread = (pattern: string) =>
  execFileSync(python, ["scripts/hw_speaker.py", "run", `logread | grep '${pattern}' | tail -1`], {
    cwd: backendDir,
    encoding: "utf8",
    timeout: 120000,
  });

test("the speaker's support upload succeeds against OCT", async ({ request }) => {
  const info = await (await fetch(`http://${ip}:8090/info`)).text();
  expect(info, "speaker set up with this OCT").toContain(new URL(oct).host);

  const before = logread("SendCustomerSupportMessageCB");
  expect((await fetch(`http://${ip}:8090/pushCustomerSupportInfoToMarge`)).ok).toBe(true);
  // Before Milestone 7: "SendCustomerSupportMessageCB Failed with status = 404"
  await expect
    .poll(() => logread("SendCustomerSupportMessageCB"), { timeout: 30000, intervals: [3000] })
    .not.toBe(before);
  expect(logread("SendCustomerSupportMessageCB")).toContain("Success with status = 200");

  // Firmware OAuth/proxy paths no longer get the frontend's 200 HTML
  const oauth = await request.get(`${oct}/oauth/token`);
  expect(oauth.status()).toBe(404);
  expect(oauth.headers()["content-type"]).toContain("application/json");
});
