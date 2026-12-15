/**
 * Restore Wizard API Client
 */

import type { components } from "./generated/schema";
import { throwIfNotOk } from "./types";

// ---- Request/Response types (manual until OpenAPI types are generated) ----

export interface ScanBackupsRequest {
  device_ip: string;
  device_id: string;
}

export interface BackupFileInfoResponse {
  filename: string;
  volume_type: string;
  file_path: string;
  size_bytes: number;
  device_id: string | null;
  backup_date: string | null;
  is_pre_restore: boolean;
  validation_status: string;
  validation_message: string;
  /** Stable code of validation_message for translation (message stays English as fallback). */
  validation_code?: string | null;
  validation_params?: Record<string, string>;
}

export interface BackupSetResponse {
  device_id: string | null;
  backup_date: string | null;
  files: BackupFileInfoResponse[];
  is_legacy: boolean;
  is_match: boolean;
}

export interface ScanBackupsResponse {
  usb_mounted: boolean;
  backup_dir: string;
  selected_set: BackupSetResponse | null;
  all_sets: BackupSetResponse[];
  error: string | null;
}

export interface RestoreWizardFileRef {
  file_path: string;
  volume_type: string;
}

export interface RestoreWizardBackupSet {
  device_id: string | null;
  backup_date: string | null;
  files: RestoreWizardFileRef[];
}

export interface RestoreWizardRequest {
  device_ip: string;
  device_id: string;
  restore_type: "backup" | "clean";
  backup_set: RestoreWizardBackupSet | null;
  skip_snapshot: boolean;
}

export interface RestoreStepResponse {
  name: string;
  status: string;
  message: string;
  error: string | null;
  duration_seconds: number;
  /** Stable code of message for translation (message stays English as fallback). */
  message_code?: string | null;
  message_params?: Record<string, string>;
}

export interface RestoreWizardResponse {
  success: boolean;
  restore_type: string;
  steps: RestoreStepResponse[];
  pre_restore_snapshot: Record<string, unknown> | null;
  snapshot_skipped: boolean;
  device_rebooted: boolean;
  total_duration_seconds: number;
}

// ---- API Functions ----

export async function scanBackups(request: ScanBackupsRequest): Promise<ScanBackupsResponse> {
  const response = await fetch("/api/setup/wizard/scan-backups", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  await throwIfNotOk(response, "Backup scan failed");
  return response.json();
}

export async function executeRestore(
  request: RestoreWizardRequest
): Promise<RestoreWizardResponse> {
  const response = await fetch("/api/setup/wizard/restore-wizard", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  await throwIfNotOk(response, "Restore execution failed");
  return response.json();
}

export type RestoreRunEntry = components["schemas"]["AuditLogEntry"];

/** The recorded states of the device's restores (oldest first), from the wizard audit log. */
export async function getRestoreRun(deviceId: string): Promise<RestoreRunEntry[]> {
  const params = new URLSearchParams({
    device_id: deviceId,
    category: "restore_operation",
    limit: "30",
  });
  const response = await fetch(`/api/wizard/audit-log?${params}`);
  await throwIfNotOk(response, "Failed to load the last restore");
  const body: components["schemas"]["AuditLogResponse"] = await response.json();
  return body.entries;
}
