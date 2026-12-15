/**
 * Setup wizard outcome records (WIZ-05) and the typed backup volume reader (WIZ-15).
 *
 * The wizard records what each setup step actually did, so the tracker and the completion summary
 * show the recorded result instead of assuming success.
 */
import type { BackupResponse, BackupVolume } from "../../api/wizard";

/** What a setup step did: done, left out on purpose (or never tried), or tried and failed. */
export type SetupStepOutcome = "done" | "skipped" | "failed";

/** Outcome per tracker step id (1 = USB preparation … 7 = verification). */
export type SetupOutcomes = Partial<Record<number, SetupStepOutcome>>;

/** Tracker step ids of the setup flow that the summary refers to. */
export const SETUP_STEP = {
  usb: 1,
  ssh: 2,
  backup: 3,
  config: 4,
  hosts: 5,
  ntp: 6,
  verify: 7,
} as const;

function isBackupVolume(value: unknown): value is BackupVolume {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.volume === "string" &&
    typeof v.path === "string" &&
    typeof v.size_mb === "number" &&
    typeof v.duration_seconds === "number"
  );
}

/**
 * The volumes of a backup response, typed. The OpenAPI schema types them as untyped objects; the
 * backend sends `{ volume, path, size_mb, duration_seconds }` (setup/wizard/step4_backup.py).
 * Entries of another shape are dropped instead of being read with wrong field names.
 */
export function readBackupVolumes(response: BackupResponse | null | undefined): BackupVolume[] {
  const volumes: unknown[] = response?.volumes ?? [];
  return volumes.filter(isBackupVolume);
}

/** The directory of the first backed-up volume, for the completion summary; null if none. */
export function backupDirectory(response: BackupResponse | null | undefined): string | null {
  const first = readBackupVolumes(response).find((v) => v.path)?.path;
  if (!first) return null;
  const dir = first.substring(0, first.lastIndexOf("/"));
  return dir || first;
}
