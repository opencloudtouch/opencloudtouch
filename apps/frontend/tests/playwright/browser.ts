/** The browser a Playwright run uses: Chromium, or WebKit, the engine of Safari. */
import {
  devices,
  type PlaywrightTestOptions,
  type PlaywrightWorkerOptions,
} from "@playwright/test";

export function browserUse(
  name = "chromium"
): Partial<PlaywrightTestOptions & PlaywrightWorkerOptions> {
  if (name === "webkit") return { ...devices["Desktop Safari"], deviceScaleFactor: 1 };
  if (name !== "chromium") throw new Error(`browser ${name}: use chromium or webkit`);
  const executablePath = process.env.PW_CHROMIUM_PATH;
  return {
    ...devices["Desktop Chrome"],
    launchOptions: executablePath ? { executablePath } : {},
  };
}
