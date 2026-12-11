/**
 * Session-level offline device registry.
 *
 * Once a device is detected as offline (503/500 from backend, or an SSE
 * `connection` event), it stays marked offline until the backend reports its
 * speaker connection as `connected` again or the page is reloaded (F5).
 */

const offlineDevices = new Set<string>();

/** Mark a device as offline for this session. */
export function markDeviceOffline(deviceId: string): void {
  offlineDevices.add(deviceId);
}

/** Clear the offline marker once the backend reports the speaker connected again. */
export function markDeviceOnline(deviceId: string): void {
  offlineDevices.delete(deviceId);
}

/** Check if a device is marked offline. */
export function isDeviceOffline(deviceId: string): boolean {
  return offlineDevices.has(deviceId);
}

/** Get all offline device IDs (for UI rendering). */
export function getOfflineDeviceIds(): ReadonlySet<string> {
  return offlineDevices;
}

/** Clear all offline markers (for testing only). */
export function _resetOfflineStore(): void {
  offlineDevices.clear();
}
