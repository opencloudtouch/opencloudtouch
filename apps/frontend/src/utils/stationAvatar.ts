import { avatarInitials, avatarTone } from "../ui/Avatar";

/**
 * Initials of a station name for the avatar fallback when there is no logo.
 * Two letters from the first two words, or the first two letters of a single word. Same rule as the library `Avatar`.
 */
export function getStationInitials(name: string): string {
  return avatarInitials(name);
}

/**
 * Deterministic tone index (0..7) of a station name; the tone classes `ui-avatar--t0` ... `--t7` live in the library
 * and use theme tokens, so the avatar works in both themes. The same name always gets the same tone.
 */
export function getStationTone(name: string): number {
  return avatarTone(name);
}
