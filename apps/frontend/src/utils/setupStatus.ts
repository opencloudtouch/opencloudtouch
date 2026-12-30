import type { SetupStatus } from "../api/setup";

/** What the server stores but the pages have no word for: the original state after a restore */
const ALIASES: ReadonlyMap<string, SetupStatus> = new Map([["restored", "unconfigured"]]);

const KNOWN: ReadonlySet<string> = new Set<SetupStatus>([
  "unconfigured",
  "pending",
  "configured",
  "failed",
  "outdated",
  "offline",
  "unknown",
]);

/** The status to show for the server's raw `setup_status`; anything unknown is "unknown". */
export function displaySetupStatus(raw: string | null | undefined): SetupStatus {
  if (!raw) return "unknown";
  if (KNOWN.has(raw)) return raw as SetupStatus;
  return ALIASES.get(raw) ?? "unknown";
}
