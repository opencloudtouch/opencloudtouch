/** Address of the setup wizard, or of its restore, for one speaker (route in App.tsx). */
export const setupPath = (deviceId: string, mode: "setup" | "restore" = "setup"): string =>
  `/setup-wizard?deviceId=${encodeURIComponent(deviceId)}&mode=${mode}`;
