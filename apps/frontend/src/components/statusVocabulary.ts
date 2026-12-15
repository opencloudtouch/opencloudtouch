/**
 * One status vocabulary for the device setup status (FOUND-09).
 *
 * StatusBadge (Diagnostics) and SetupBadge (device cards) both read icon, colour variant and short
 * label from this map, so one icon always means one status. Every status has its own icon shape,
 * so the state never depends on colour alone.
 */
import type { ReactElement } from "react";
import type { SetupStatus } from "../api/setup";
import { Icon } from "./Icon";

export type StatusVariant = "success" | "warning" | "danger" | "info" | "neutral";

export interface StatusAppearance {
  icon: (size: number) => ReactElement;
  variant: StatusVariant;
  /** Short status name ("Configured"), used as visible label or accessible name. */
  labelKey: string;
}

export const SETUP_STATUS_APPEARANCE: Readonly<Record<SetupStatus, StatusAppearance>> = {
  // gear: the device still needs its setup
  unconfigured: { icon: Icon.Settings, variant: "warning", labelKey: "statusBadge.unconfigured" },
  pending: { icon: Icon.Hourglass, variant: "info", labelKey: "statusBadge.pending" },
  configured: { icon: Icon.CircleCheck, variant: "success", labelKey: "statusBadge.configured" },
  failed: { icon: Icon.CircleX, variant: "danger", labelKey: "statusBadge.failed" },
  // circular arrows: the setup must be renewed (device points to an old instance)
  outdated: { icon: Icon.RefreshCw, variant: "warning", labelKey: "statusBadge.outdated" },
  offline: { icon: Icon.WifiOff, variant: "neutral", labelKey: "statusBadge.offline" },
  unknown: { icon: Icon.CircleHelp, variant: "neutral", labelKey: "statusBadge.unknown" },
};

const KNOWN_STATUSES = new Set<string>(Object.keys(SETUP_STATUS_APPEARANCE));

/** Maps a raw status string from the API to a known status; anything else is "unknown". */
export function toSetupStatus(value: string | null | undefined): SetupStatus {
  return value && KNOWN_STATUSES.has(value) ? (value as SetupStatus) : "unknown";
}
