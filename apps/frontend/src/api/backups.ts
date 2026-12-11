/** Speaker backups kept on the OCT server (Milestone 12). */
import { throwIfNotOk } from "./types";
import type { components } from "./generated/schema";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "";

export type ServerBackup = components["schemas"]["ServerBackupResponse"];
export type RestoreResult = components["schemas"]["RestoreWizardResponse"];

const base = (deviceId: string) =>
  `${API_BASE_URL}/api/devices/${encodeURIComponent(deviceId)}/backups`;

export async function listBackups(deviceId: string): Promise<ServerBackup[]> {
  const response = await fetch(base(deviceId));
  await throwIfNotOk(response, "Failed to list backups");
  return response.json();
}

export async function createBackup(deviceId: string): Promise<ServerBackup> {
  const response = await fetch(base(deviceId), { method: "POST" });
  await throwIfNotOk(response, "Failed to create backup");
  return response.json();
}

export async function deleteBackup(deviceId: string, backupId: string): Promise<void> {
  const response = await fetch(`${base(deviceId)}/${encodeURIComponent(backupId)}`, {
    method: "DELETE",
  });
  await throwIfNotOk(response, "Failed to delete backup");
}

export async function restoreBackup(deviceId: string, backupId: string): Promise<RestoreResult> {
  const response = await fetch(`${base(deviceId)}/${encodeURIComponent(backupId)}/restore`, {
    method: "POST",
  });
  await throwIfNotOk(response, "Failed to restore backup");
  return response.json();
}
