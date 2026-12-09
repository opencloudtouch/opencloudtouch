/**
 * Playwright config for real-hardware checks Cypress cannot do (never in CI or test:all):
 * Cypress proxies the page's traffic and keeps a dropped event stream hanging, so a server
 * restart with the page open can only be checked in a plain browser.
 * Runs against a running test OCT; environment as in cypress.hardware.config.ts.
 *
 * Run: npm run test:hw:pw
 */
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "tests/hardware-pw",
  retries: 0, // a hardware run happens once
  reporter: "list",
  timeout: 240000,
  use: { baseURL: process.env.CYPRESS_OCT_URL, ...devices["Desktop Chrome"] },
});
