/** Alarms kept by OCT: the speakers have none (Milestone 13). */
import { throwIfNotOk } from "./types";
import type { components } from "./generated/schema";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "";
const BASE = `${API_BASE_URL}/api/alarms`;

export type Alarm = components["schemas"]["Alarm"];
export type AlarmIn = components["schemas"]["AlarmIn"];
export type AlarmList = components["schemas"]["AlarmList"];

const json = (body: AlarmIn) => ({
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export async function listAlarms(): Promise<AlarmList> {
  const response = await fetch(BASE);
  await throwIfNotOk(response, "Failed to list alarms");
  return response.json();
}

export async function createAlarm(alarm: AlarmIn): Promise<Alarm> {
  const response = await fetch(BASE, { method: "POST", ...json(alarm) });
  await throwIfNotOk(response, "Failed to save the alarm");
  return response.json();
}

export async function updateAlarm(id: number, alarm: AlarmIn): Promise<Alarm> {
  const response = await fetch(`${BASE}/${id}`, { method: "PUT", ...json(alarm) });
  await throwIfNotOk(response, "Failed to save the alarm");
  return response.json();
}

export async function deleteAlarm(id: number): Promise<void> {
  const response = await fetch(`${BASE}/${id}`, { method: "DELETE" });
  await throwIfNotOk(response, "Failed to delete the alarm");
}
