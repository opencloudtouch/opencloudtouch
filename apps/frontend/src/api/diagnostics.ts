/**
 * Diagnostics API Client
 */

import { throwIfNotOk } from "./types";
import type { components } from "./generated/schema";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "";

export interface DiagnosticsDevice {
  device_id: string;
  name: string;
  model: string;
  ip: string;
  firmware_version: string;
  setup_status: string;
  last_seen: string | null;
  setup_completed_at: string | null;
  ssh_permanent: boolean;
}

export interface DiagnosticsServer {
  version: string;
  python_version: string;
  platform: string;
  discovery_enabled: boolean;
  mock_mode: boolean;
  log_level: string;
  manual_device_ips: number;
  timestamp: string;
}

export interface DiagnosticsResponse {
  server: DiagnosticsServer;
  devices: DiagnosticsDevice[];
  db_stats: { devices: number; presets: number };
}

export async function getDiagnostics(): Promise<DiagnosticsResponse> {
  const response = await fetch(`${API_BASE_URL}/api/diagnostics`);
  await throwIfNotOk(response, "Failed to fetch diagnostics");
  return response.json();
}

export type DeviceDiagnosticReport = components["schemas"]["DeviceDiagnosticReport"];
export type DiagnosticFinding = DeviceDiagnosticReport["findings"][number];

/** Read-only diagnosis of one speaker (no writes, no automatic repair). */
export async function getDeviceDiagnosis(deviceId: string): Promise<DeviceDiagnosticReport> {
  const response = await fetch(
    `${API_BASE_URL}/api/diagnostics/devices/${encodeURIComponent(deviceId)}`
  );
  await throwIfNotOk(response, "Failed to diagnose device");
  return response.json();
}

export type SetLanguageResponse = components["schemas"]["SetLanguageResponse"];

/** Give a speaker without a language (0, it wakes into setup) the UI language; a set one is kept. */
export async function setDeviceLanguage(
  deviceId: string,
  uiLanguage: string
): Promise<SetLanguageResponse> {
  const response = await fetch(
    `${API_BASE_URL}/api/diagnostics/devices/${encodeURIComponent(deviceId)}/language`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ui_language: uiLanguage }),
    }
  );
  await throwIfNotOk(response, "Failed to set the speaker language");
  return response.json();
}

/** Download URL of the redacted, shareable report. */
export function deviceDiagnosisExportUrl(deviceId: string): string {
  return `${API_BASE_URL}/api/diagnostics/devices/${encodeURIComponent(deviceId)}/export`;
}
