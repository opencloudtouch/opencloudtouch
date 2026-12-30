/**
 * Helpers shared by the alarm list and the alarm editor: time zones, weekdays, repeat choices and
 * the station names of a slot on each speaker.
 */
import type { TFunction } from "i18next";
import { useQueries } from "@tanstack/react-query";
import { getDevicePresets } from "../api/presets";
import { getNowPlaying, type Device as ApiDevice } from "../api/devices";
import { isDeviceOffline } from "../api/offlineDeviceStore";
import type { Alarm, AlarmIn } from "../api/alarms";
import { visibleDevices } from "../utils/visibleDevices";

export const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
export const PRESETS = [1, 2, 3, 4, 5, 6];
export const DURATIONS = [15, 30, 60, 90] as const;
export const pad = (n: number) => String(n).padStart(2, "0");
export const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export type Device = Pick<ApiDevice, "device_id" | "name"> &
  Partial<Pick<ApiDevice, "stereo_role" | "stereo_master" | "stereo_pair_name">>;

/** A stereo pair is one device: the speaker that stands for it carries the name of the pair. */
export const displayName = (device: Device) =>
  (device.stereo_master && device.stereo_pair_name) || device.name;

/**
 * The speakers to choose from: the ones the user sees, plus those the alarm already has (the other
 * half of a pair, or one that OCT no longer knows), so that they can be unticked.
 */
export function alarmSpeakers(devices: readonly Device[], stored: readonly string[]): Device[] {
  const visible = visibleDevices(devices);
  const others = stored
    .filter((id) => !visible.some((d) => d.device_id === id))
    .map((id) => devices.find((d) => d.device_id === id) ?? { device_id: id, name: id });
  return [...visible, ...others].map((d) => ({ ...d, name: displayName(d) }));
}

/** The first slot with a station on every speaker whose presets are known, else slot 1. */
export function firstFilledSlot(
  deviceIds: readonly string[],
  names: Record<string, Record<number, string> | undefined>
): number {
  const known = deviceIds.map((id) => names[id]).filter((slots) => slots !== undefined);
  return PRESETS.find((n) => known.length > 0 && known.every((slots) => slots[n])) ?? 1;
}

/** Short weekday name, 0 = Monday (1 Jan 2024 was a Monday). */
export const weekday = (day: number, language: string, style: "short" | "long" = "short") =>
  new Intl.DateTimeFormat(language, { weekday: style }).format(new Date(2024, 0, 1 + day));

/** The repeat choices of the editor; "custom" shows the weekday toggles. */
export type Repeat = "once" | "workdays" | "weekend" | "daily" | "custom";
export const REPEATS: Repeat[] = ["once", "workdays", "weekend", "daily", "custom"];
export const REPEAT_DAYS: Record<Exclude<Repeat, "custom">, number[]> = {
  once: [],
  workdays: [0, 1, 2, 3, 4],
  weekend: [5, 6],
  daily: WEEKDAYS,
};

/** The choice that matches saved weekdays; anything else is "custom". */
export function repeatOf(days: readonly number[]): Repeat {
  const key = [...days].sort((a, b) => a - b).join(",");
  const match = (Object.keys(REPEAT_DAYS) as (keyof typeof REPEAT_DAYS)[]).find(
    (r) => REPEAT_DAYS[r].join(",") === key
  );
  return match ?? "custom";
}

export function toInput(alarm: Alarm): AlarmIn {
  const { device_ids, time, days, preset, duration, raise_volume, enabled, time_zone } = alarm;
  return { device_ids, time, days, preset, duration, raise_volume, enabled, time_zone };
}

/**
 * Time and weekdays of an alarm in the browser's time. `next_run_at` comes from the server with
 * the wall clock and offset of the alarm's zone, so no zone (and no server in UTC) is assumed.
 */
export function inBrowserTime({
  time,
  days = [],
  time_zone,
  next_run_at,
}: Pick<Alarm, "time" | "days" | "time_zone" | "next_run_at">) {
  if (!next_run_at || time_zone === browserZone()) return { time, days };
  const at = new Date(next_run_at);
  // around midnight the weekday differs: the calendar day here minus the one in the alarm's zone
  const shift =
    (Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()) -
      Date.parse(next_run_at.slice(0, 10))) /
    86_400_000;
  return {
    time: `${pad(at.getHours())}:${pad(at.getMinutes())}`,
    days: days.map((day) => (day + shift + 7) % 7).sort((a, b) => a - b),
  };
}

export const shortDate = (date: Date, language: string) =>
  new Intl.DateTimeFormat(language, { weekday: "short", day: "numeric", month: "numeric" }).format(
    date
  );

/** The day a one-off alarm at `time` rings next: today while the time is ahead, else tomorrow. */
export function nextOnce(time: string, language: string, now = new Date()) {
  const at = new Date(now);
  at.setHours(Number(time.slice(0, 2)), Number(time.slice(3, 5)), 0, 0);
  if (at <= now) at.setDate(at.getDate() + 1);
  return shortDate(at, language);
}

/** "Kitchen, Bath" in the language's own list style. */
export const joinNames = (names: string[], language: string) =>
  new Intl.ListFormat(language, { style: "short", type: "unit" }).format(names);

/**
 * Station names by slot for each speaker: `undefined` while unknown (offline, not loaded), else
 * the slots that hold a station.
 */
export function usePresetNames(
  deviceIds: readonly string[]
): Record<string, Record<number, string> | undefined> {
  const results = useQueries({
    queries: deviceIds.map((id) => ({
      queryKey: ["presets", id],
      queryFn: () => getDevicePresets(id),
      staleTime: 60_000,
      retry: false,
    })),
  });
  const byDevice: Record<string, Record<number, string> | undefined> = {};
  deviceIds.forEach((id, i) => {
    const data = results[i]?.data;
    if (!Array.isArray(data)) return;
    const names: Record<number, string> = {};
    for (const preset of data) {
      if (preset.station_name) names[preset.preset_number] = preset.station_name;
    }
    byDevice[id] = names;
  });
  return byDevice;
}

/**
 * The preset of an alarm as one fact: "Preset 2 · Radio Paradise" for one speaker (or "Preset 2"
 * while the name is unknown), "Preset Nr. 2 · je Gerät" for several: each plays its own slot.
 */
export function presetFact(
  t: TFunction,
  n: number,
  deviceIds: readonly string[],
  names: Record<string, Record<number, string> | undefined>
) {
  if (deviceIds.length > 1) return t("alarms.presetPerDevice", { n });
  const station = names[deviceIds[0] ?? ""]?.[n];
  return station ? `${t("alarms.presetN", { n })} · ${station}` : t("alarms.presetN", { n });
}

/**
 * Speakers that cannot be reached now: marked offline in this session, or OCT answers their
 * playback state with `online: false`. Unknown (still loading) counts as reachable.
 */
export function useOfflineIds(deviceIds: readonly string[]): Set<string> {
  const results = useQueries({
    queries: deviceIds.map((id) => ({
      queryKey: ["alarm-reachable", id],
      queryFn: () => getNowPlaying(id),
      staleTime: 30_000,
      retry: false,
    })),
  });
  return new Set(
    deviceIds.filter((id, i) => isDeviceOffline(id) || results[i]?.data?.online === false)
  );
}
