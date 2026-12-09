/**
 * Playwright config for checks Cypress cannot run: forced-colors emulation needs
 * page.emulateMedia, which Cypress's Electron cannot apply to the app frame.
 * Serves the built app (npm run build) with vite preview; every /api call is mocked per test.
 *
 * Run: npm run test:pw
 */
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "tests/playwright",
  retries: 0,
  reporter: "list",
  use: { baseURL: "http://localhost:4173", ...devices["Desktop Chrome"] },
  webServer: {
    command: "npx vite preview --port 4173 --strictPort",
    url: "http://localhost:4173",
    reuseExistingServer: false,
  },
});
