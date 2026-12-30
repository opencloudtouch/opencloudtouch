/**
 * Playwright config for checks Cypress cannot run: forced-colors emulation needs
 * page.emulateMedia, which Cypress's Electron cannot apply to the app frame.
 * Serves the built app (npm run build) with vite preview; every /api call is mocked per test.
 *
 * Run: npm run test:pw
 * PW_CHROMIUM_PATH=/usr/bin/google-chrome uses that browser instead of Playwright's own.
 * PW_BROWSER=webkit runs the same tests in WebKit (npx playwright install webkit).
 */
import { defineConfig } from "@playwright/test";
import { browserUse } from "./tests/playwright/browser";

export default defineConfig({
  testDir: "tests/playwright",
  retries: 0,
  reporter: "list",
  use: {
    baseURL: "http://localhost:4173",
    ...browserUse(process.env.PW_BROWSER),
  },
  webServer: {
    command: "npx vite preview --port 4173 --strictPort",
    url: "http://localhost:4173",
    reuseExistingServer: false,
  },
});
