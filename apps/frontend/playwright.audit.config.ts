/**
 * Playwright config of the UI audit (tests/playwright/ui-audit): every page, dialog and wizard step
 * in every reachable state, across the viewport, zoom, locale and accessibility matrix.
 *
 * Not part of `npm run test:pw`: the audit file is not named *.spec.ts, and it reports findings
 * instead of failing on them. It serves the built app; every request is mocked.
 *
 * Run: npm run audit:ui   (filters and output: tests/playwright/ui-audit/audit.ts)
 */
import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.AUDIT_PORT ?? 4183);
const executablePath = process.env.PW_CHROMIUM_PATH;

export default defineConfig({
  testDir: "tests/playwright/ui-audit",
  testMatch: "audit.ts",
  outputDir: "../../.out/ui-audit/playwright",
  globalSetup: "./tests/playwright/ui-audit/globalSetup.ts",
  globalTeardown: "./tests/playwright/ui-audit/report.ts",
  fullyParallel: true,
  workers: Number(process.env.AUDIT_WORKERS ?? 2),
  retries: 0,
  timeout: 240_000,
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://localhost:${port}`,
    launchOptions: executablePath ? { executablePath } : {},
  },
  webServer: {
    command: `npx vite preview --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
  },
});
