/**
 * Device API Client
 * Centralized API calls for device management
 */

import type { DeviceStereoInfo } from "./stereoPairs";
import { getErrorMessage, throwIfNotOk } from "./types";
import { SetupStatus } from "./setup";
import type { components } from "./generated/schema";

// Backend API response structure (matches Device.to_dict() from repository.py)
interface DeviceAPIResponse extends Partial<Omit<DeviceStereoInfo, "firmware">> {
  id?: number;
  device_id: string;
  ip: string; // Backend uses 'ip', not 'ip_address'
  name: string; // Backend uses 'name', not 'friendly_name'
  model: string; // Backend uses 'model', not 'model_name'
  mac_address: string;
  firmware_version: string;
  schema_version?: string;
  last_seen: string;
  setup_status: string;
  ssh_permanent: boolean;
  setup_completed_at: string | null;
}

// Frontend Device interface (matches DeviceSwiper.tsx)
export interface Device extends Partial<DeviceStereoInfo> {
  device_id: string;
  name: string;
  model?: string;
  firmware?: string;
  ip?: string;
  setup_status?: SetupStatus;
  ssh_permanent?: boolean;
  setup_completed_at?: string | null;
  last_seen?: string;
  capabilities?: {
    airplay?: boolean;
  };
}

export interface SyncResult {
  discovered: number;
  synced: number;
  failed: number;
}

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "";

/**
 * Map backend API response to frontend Device format
 */
function mapDeviceFromAPI(apiDevice: DeviceAPIResponse): Device {
  return {
    device_id: apiDevice.device_id,
    name: apiDevice.name,
    model: apiDevice.model,
    ip: apiDevice.ip,
    firmware: apiDevice.firmware_version,
    setup_status: apiDevice.setup_status as SetupStatus,
    ssh_permanent: apiDevice.ssh_permanent,
    setup_completed_at: apiDevice.setup_completed_at,
    last_seen: apiDevice.last_seen,
    stereo_capable: apiDevice.stereo_capable,
    oct_provisioned: apiDevice.oct_provisioned,
    stereo_ineligible_reason: apiDevice.stereo_ineligible_reason,
    stereo_pair_id: apiDevice.stereo_pair_id,
    stereo_role: apiDevice.stereo_role,
    stereo_master: apiDevice.stereo_master,
    stereo_partner_name: apiDevice.stereo_partner_name,
    stereo_master_name: apiDevice.stereo_master_name,
    stereo_pair_name: apiDevice.stereo_pair_name,
  };
}

/**
 * Fetch all devices from the backend
 */
export async function getDevices(): Promise<Device[]> {
  try {
    const response = await fetch(`${API_BASE_URL}/api/devices`);
    await throwIfNotOk(response, "Failed to fetch devices");
    const data = await response.json();
    const devicesList: DeviceAPIResponse[] = data.devices || [];
    return devicesList.map(mapDeviceFromAPI);
  } catch (error) {
    throw new Error(getErrorMessage(error), { cause: error });
  }
}

/**
 * Custom error class with HTTP status code
 */
export class APIError extends Error {
  statusCode?: number;

  constructor(message: string, statusCode?: number) {
    super(message);
    this.name = "APIError";
    this.statusCode = statusCode;
  }
}

/** Check if an error indicates the device is offline (503 Service Unavailable or 500 from device endpoint) */
export function isDeviceOfflineError(error: unknown): boolean {
  return error instanceof APIError && (error.statusCode === 503 || error.statusCode === 500);
}

/**
 * Sync devices by triggering discovery
 */
export async function syncDevices(): Promise<SyncResult> {
  try {
    const response = await fetch(`${API_BASE_URL}/api/devices/sync`, {
      method: "POST",
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => null);
      const message =
        getErrorMessage(errorData) || `Failed to sync devices: ${response.statusText}`;
      throw new APIError(message, response.status);
    }
    return response.json();
  } catch (error) {
    if (error instanceof APIError) {
      throw error;
    }
    throw new Error(getErrorMessage(error), { cause: error });
  }
}

/**
 * Get device capabilities
 */
export type DeviceCapabilities = components["schemas"]["DeviceCapabilitiesResponse"];

export async function getDeviceCapabilities(deviceId: string): Promise<DeviceCapabilities> {
  const response = await fetch(`${API_BASE_URL}/api/devices/${deviceId}/capabilities`);
  await throwIfNotOk(response, "Failed to fetch device capabilities");
  return response.json();
}

/**
 * Play a preset on a device by simulating key press
 *
 * @param deviceId - Device ID
 * @param presetNumber - Preset number (1-6)
 */
export async function playPreset(deviceId: string, presetNumber: number): Promise<void> {
  if (presetNumber < 1 || presetNumber > 6) {
    throw new Error(`Invalid preset number: ${presetNumber}. Must be 1-6`);
  }

  const key = `PRESET_${presetNumber}`;
  const response = await fetch(
    `${API_BASE_URL}/api/devices/${deviceId}/key?key=${key}&state=both`,
    {
      method: "POST",
    }
  );

  await throwIfNotOk(response, "Failed to play preset");
}

/**
 * Delete a device by id
 * @param deviceId - Id of the device you wish to delete
 */
export async function deleteDeviceById(deviceId: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/api/devices/${deviceId}`, {
    method: "DELETE",
  });

  await throwIfNotOk(response, "Failed to delete device");
}

// ---- Device Rename API ----

export interface RenameDeviceResponse {
  device_id: string;
  name: string;
  previous_name: string;
}

export async function renameDevice(deviceId: string, name: string): Promise<RenameDeviceResponse> {
  const response = await fetch(`${API_BASE_URL}/api/devices/${deviceId}/name`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });

  await throwIfNotOk(response, "Failed to rename device");
  return response.json();
}

// ---- Volume API ----

export interface VolumeState {
  actual: number;
  target: number;
  muted: boolean;
}

export async function getVolume(deviceId: string): Promise<VolumeState> {
  const response = await fetch(`${API_BASE_URL}/api/devices/${deviceId}/volume`);
  if (!response.ok) {
    throw new APIError(`Failed to get volume: ${response.statusText}`, response.status);
  }
  return response.json();
}

export async function setVolume(deviceId: string, level: number): Promise<VolumeState> {
  const response = await fetch(`${API_BASE_URL}/api/devices/${deviceId}/volume`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ level }),
  });
  await throwIfNotOk(response, "Failed to set volume");
  return response.json();
}

export async function setMute(deviceId: string, muted: boolean): Promise<VolumeState> {
  const response = await fetch(`${API_BASE_URL}/api/devices/${deviceId}/mute`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ muted }),
  });
  await throwIfNotOk(response, "Failed to set mute");
  return response.json();
}

// ---- Now Playing API ----

export interface NowPlayingState {
  source: string;
  state: string;
  // null when the speaker reports no value (REST and SSE send null, not a missing key)
  station_name?: string | null;
  artist?: string | null;
  track?: string | null;
  album?: string | null;
  artwork_url?: string | null;
  /** DLNA item playing; `preset_number` is the matching slot (null when none). */
  dlna?: boolean;
  preset_number?: number | null;
  /** ContentItem location of a playing DLNA item (null for other sources). */
  location?: string | null;
  /** SHUFFLE_ON/OFF and REPEAT_OFF/ALL/ONE; null when the speaker does not report them. */
  shuffle_setting?: string | null;
  repeat_setting?: string | null;
  /** The speaker allows next / previous track (false without a source). */
  skip_enabled?: boolean;
  skip_previous_enabled?: boolean;
  /** False when the device is unreachable; fields above are then the last known state. */
  online?: boolean;
}

export async function getNowPlaying(deviceId: string): Promise<NowPlayingState> {
  const response = await fetch(`${API_BASE_URL}/api/devices/${deviceId}/now-playing`);
  if (!response.ok) {
    throw new APIError(`Failed to get now playing: ${response.statusText}`, response.status);
  }
  return response.json();
}

export async function togglePlayPause(deviceId: string): Promise<void> {
  const response = await fetch(
    `${API_BASE_URL}/api/devices/${deviceId}/key?key=PLAY_PAUSE&state=both`,
    { method: "POST" }
  );
  await throwIfNotOk(response, "Failed to toggle play/pause");
}

/** Plays the newest playable recent item; a 404 `no_recent_item` means there is none. */
export async function playRecent(deviceId: string): Promise<components["schemas"]["PlayResponse"]> {
  const response = await fetch(`${API_BASE_URL}/api/devices/${deviceId}/play-recent`, {
    method: "POST",
  });
  await throwIfNotOk(response, "Failed to play the most recent item");
  return response.json();
}

/** One item of OCT's recents for a speaker (newest first). */
export type RecentItem = components["schemas"]["RecentResponse"];

export async function getRecents(deviceId: string): Promise<RecentItem[]> {
  const response = await fetch(`${API_BASE_URL}/api/devices/${deviceId}/recents`);
  await throwIfNotOk(response, "Failed to get the recently played items");
  return response.json();
}

/** Plays one item of the "Recently played" list; a 404 `no_recent_item` means it is gone. */
export async function playRecentItem(
  deviceId: string,
  recentId: number
): Promise<components["schemas"]["PlayResponse"]> {
  const response = await fetch(`${API_BASE_URL}/api/devices/${deviceId}/recents/${recentId}/play`, {
    method: "POST",
  });
  await throwIfNotOk(response, "Failed to play the recent item");
  return response.json();
}

/** Plays a station or DLNA item at once, without storing it in a preset. */
export async function playItem(
  deviceId: string,
  item: components["schemas"]["RadioPlayRequest"] | components["schemas"]["DlnaPlayRequest"]
): Promise<components["schemas"]["PlayResponse"]> {
  const response = await fetch(`${API_BASE_URL}/api/devices/${deviceId}/play`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(item),
  });
  await throwIfNotOk(response, "Failed to play the item");
  return response.json();
}

/** Shuffle/repeat keys are answered with the settings read back from the speaker. */
export async function sendKey(
  deviceId: string,
  key: string
): Promise<components["schemas"]["KeyPressResponse"]> {
  const response = await fetch(
    `${API_BASE_URL}/api/devices/${deviceId}/key?key=${encodeURIComponent(key)}&state=both`,
    { method: "POST" }
  );
  await throwIfNotOk(response, `Failed to send key ${key}`);
  return response.json();
}

export async function nextTrack(deviceId: string): Promise<void> {
  await sendKey(deviceId, "NEXT_TRACK");
}

export async function prevTrack(deviceId: string): Promise<void> {
  await sendKey(deviceId, "PREV_TRACK");
}

/** Input sources that can be switched to; streaming accounts and media servers start in their own app. */
export type SelectableSource = "BLUETOOTH" | "AUX" | "AIRPLAY";

export async function selectSource(deviceId: string, source: SelectableSource): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/api/devices/${deviceId}/source`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ source }),
  });
  await throwIfNotOk(response, `Failed to select source ${source}`);
}

export async function power(deviceId: string): Promise<void> {
  await sendKey(deviceId, "POWER");
}

export async function rebootDevice(deviceId: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/api/devices/${deviceId}/reboot`, {
    method: "POST",
  });
  await throwIfNotOk(response, "Failed to reboot device");
}

export type SleepTimer = components["schemas"]["SleepTimerResponse"];

const sleepTimerUrl = (deviceId: string) =>
  `${API_BASE_URL}/api/devices/${encodeURIComponent(deviceId)}/sleep-timer`;

/** The running sleep timer of a speaker (`ends_at` null when none). */
export async function getSleepTimer(deviceId: string): Promise<SleepTimer> {
  const response = await fetch(sleepTimerUrl(deviceId));
  await throwIfNotOk(response, "Failed to read sleep timer");
  return response.json();
}

/** Standby after *minutes* (1-240); a zone master takes its zone along. */
export async function setSleepTimer(deviceId: string, minutes: number): Promise<SleepTimer> {
  const response = await fetch(sleepTimerUrl(deviceId), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ minutes }),
  });
  await throwIfNotOk(response, "Failed to set sleep timer");
  return response.json();
}

export async function cancelSleepTimer(deviceId: string): Promise<void> {
  const response = await fetch(sleepTimerUrl(deviceId), { method: "DELETE" });
  await throwIfNotOk(response, "Failed to cancel sleep timer");
}

export type WakeTimer = components["schemas"]["WakeTimerResponse"];

const wakeTimerUrl = (deviceId: string) =>
  `${API_BASE_URL}/api/devices/${encodeURIComponent(deviceId)}/wake-timer`;

/** The wake timer of a speaker (`wakes_at` null when none). */
export async function getWakeTimer(deviceId: string): Promise<WakeTimer> {
  const response = await fetch(wakeTimerUrl(deviceId));
  await throwIfNotOk(response, "Failed to read wake timer");
  return response.json();
}

/** Switch the speaker on once after *seconds* (60-86400). */
export async function setWakeTimer(deviceId: string, seconds: number): Promise<WakeTimer> {
  const response = await fetch(wakeTimerUrl(deviceId), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ seconds }),
  });
  await throwIfNotOk(response, "Failed to set wake timer");
  return response.json();
}

export async function cancelWakeTimer(deviceId: string): Promise<void> {
  const response = await fetch(wakeTimerUrl(deviceId), { method: "DELETE" });
  await throwIfNotOk(response, "Failed to cancel wake timer");
}
