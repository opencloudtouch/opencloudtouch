/** Address of the setup wizard for one speaker (route in App.tsx). */
export const setupPath = (deviceId: string): string =>
  `/setup-wizard?deviceId=${encodeURIComponent(deviceId)}&mode=setup`;
