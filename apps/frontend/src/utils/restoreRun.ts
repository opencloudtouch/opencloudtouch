/** Reads the wizard audit log of a restore. */
import type { RestoreRunEntry, RestoreStepResponse } from "../api/restore";

/** The entries of the newest run, from its "started" on (the log is ordered oldest first). */
export function currentRun(entries: RestoreRunEntry[]): RestoreRunEntry[] {
  const start = entries.map((e) => e.event).lastIndexOf("started");
  return start >= 0 ? entries.slice(start) : entries;
}

/**
 * What the server recorded about the running restore: its steps, and whether it succeeded or failed.
 * Null while there is no result yet, also when the newest run is `earlier`, the one from before this restore.
 * The server writes the steps when all of them are done, then the restart that ends a successful restore.
 */
export function recordedResult(
  entries: RestoreRunEntry[],
  earlier: string | null
): { success: boolean; steps: RestoreStepResponse[] } | null {
  const run = currentRun(entries);
  if (run[0]?.event !== "started" || run[0].timestamp === earlier) return null;
  const steps = run.flatMap(({ event }) => {
    const [, name, status] = /^(\w+):(completed|skipped|failed)$/.exec(event) ?? [];
    return name && status ? [{ name, status, message: "", error: null, duration_seconds: 0 }] : [];
  });
  const success = steps.some((s) => s.name === "reboot" && s.status === "completed");
  return success || steps.some((s) => s.status === "failed") ? { success, steps } : null;
}
