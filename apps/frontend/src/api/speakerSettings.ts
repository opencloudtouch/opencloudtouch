/** Speaker settings: only what the speaker supports (probed once by OCT); every write is read back. */
import { throwIfNotOk } from "./types";
import type { components } from "./generated/schema";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "";

export type SpeakerSettings = components["schemas"]["SpeakerSettings"];
export type SettingsSupport = components["schemas"]["SettingsSupport"];
export type SettingsValues = components["schemas"]["SettingsValues"];
export type LevelRange = components["schemas"]["LevelRange"];
export type ClockFormat = "12" | "24";
export type LevelControl =
  | "bass"
  | "balance"
  | "treble"
  | "tone_bass"
  | "center_level"
  | "surround_level";

const base = (deviceId: string) => `${API_BASE_URL}/api/devices/${encodeURIComponent(deviceId)}`;

async function send<T>(url: string, method: "PUT" | "POST", body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  await throwIfNotOk(response, "Failed to change the speaker setting");
  return response.json() as Promise<T>;
}

export async function getSpeakerSettings(deviceId: string): Promise<SpeakerSettings> {
  const response = await fetch(`${base(deviceId)}/settings`);
  await throwIfNotOk(response, "Failed to read the speaker settings");
  return response.json();
}

/** Check again which settings the speaker supports. */
export const refreshSpeakerSettings = (deviceId: string) =>
  send<SpeakerSettings>(`${base(deviceId)}/settings/refresh`, "POST");

export const setSpeakerLanguage = (deviceId: string, value: number) =>
  send<SpeakerSettings>(`${base(deviceId)}/settings/language`, "PUT", { value });

export const setClockDisplay = (
  deviceId: string,
  change: { enabled?: boolean; format?: ClockFormat }
) => send<SpeakerSettings>(`${base(deviceId)}/settings/clock-display`, "PUT", change);

export const syncClockTime = (deviceId: string) =>
  send<SpeakerSettings>(`${base(deviceId)}/settings/clock-time/sync`, "POST");

/** Speaker clock set by hand: local wall-clock time without zone, "YYYY-MM-DDTHH:MM:SS". */
export const setClockTime = (deviceId: string, localTime: string) =>
  send<SpeakerSettings>(`${base(deviceId)}/settings/clock-time`, "PUT", { local_time: localTime });

export const setAutoStandby = (deviceId: string, enabled: boolean) =>
  send<SpeakerSettings>(`${base(deviceId)}/settings/auto-standby`, "PUT", { enabled });

export const setSpeakerLevel = (deviceId: string, control: LevelControl, value: number) =>
  send<SpeakerSettings>(`${base(deviceId)}/settings/levels/${control}`, "PUT", { value });

export const setAudioMode = (deviceId: string, mode: string) =>
  send<SpeakerSettings>(`${base(deviceId)}/settings/audio-mode`, "PUT", { mode });

export const enterBluetoothPairing = (deviceId: string) =>
  send<unknown>(`${base(deviceId)}/bluetooth/pairing`, "POST");

export const clearBluetoothPaired = (deviceId: string) =>
  send<unknown>(`${base(deviceId)}/bluetooth/clear`, "POST");
