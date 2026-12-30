/**
 * User-friendly error message mapping — REFACT-122
 *
 * Maps raw technical error messages and HTTP status text to
 * human-readable messages suitable for display in the UI.
 * Technical details are logged to console, never shown to users.
 */

import type { TFunction } from "i18next";
import { i18next } from "../i18n";
import { isApiErrorInstance } from "../api/types";
import { getApiErrorMessage } from "./apiErrors";

/** Known error patterns mapped to i18n key resolver functions */
const ERROR_PATTERNS: Array<[RegExp, () => string]> = [
  // Network / connectivity
  [
    /failed to fetch|load failed|network\s*error|net::err/i,
    () => i18next.t("errors.networkFailed"),
  ],
  [/timeout|timed?\s*out|ETIMEDOUT/i, () => i18next.t("errors.timeout")],
  [/ECONNREFUSED/i, () => i18next.t("errors.connectionRefused")],

  // HTTP status-derived
  [/^HTTP\s*4(?:00|22)/i, () => i18next.t("errors.badRequest")],
  [/^HTTP\s*401/i, () => i18next.t("errors.unauthorized")],
  [/^HTTP\s*403/i, () => i18next.t("errors.forbidden")],
  [/^HTTP\s*404/i, () => i18next.t("errors.notFound")],
  [/^HTTP\s*409/i, () => i18next.t("errors.conflict")],
  [/^HTTP\s*5\d\d/i, () => i18next.t("errors.serverError")],

  // Presets
  [/failed to load presets/i, () => i18next.t("errors.presetsLoadFailed")],
  [/failed to sync presets/i, () => i18next.t("errors.presetsSyncFailed")],
  [/failed to save preset/i, () => i18next.t("errors.presetSaveFailed")],
  [/failed to clear preset/i, () => i18next.t("errors.presetClearFailed")],
  [/failed to play preset/i, () => i18next.t("errors.presetPlayFailed")],

  // Settings / IP
  [/already exists|duplicate/i, () => i18next.t("errors.alreadyExists")],
  [/invalid ip/i, () => i18next.t("errors.invalidIp")],

  // Device discovery
  [/no devices|keine geräte/i, () => i18next.t("errors.noDevices")],

  // SSH / wizard
  [/ssh.*failed|ssh.*error/i, () => i18next.t("errors.sshFailed")],
  [/port check failed/i, () => i18next.t("errors.portCheckFailed")],
  [/backup failed/i, () => i18next.t("errors.backupFailed")],
  [/config modification failed/i, () => i18next.t("errors.configFailed")],
  [/hosts modification failed/i, () => i18next.t("errors.hostsFailed")],

  // USB / file access
  [/fehler beim zugriff/i, () => i18next.t("errors.accessFailed")],
  [/fehler beim erstellen/i, () => i18next.t("errors.createFailed")],
];

/**
 * What fetch says when no answer came, always as a TypeError. The text differs per browser: Chrome "Failed to fetch"
 * and "network error", Firefox "NetworkError when attempting to fetch resource.", Safari "Load failed" (before 17 the
 * sentences of the system), Node "fetch failed".
 */
const FETCH_FAILURE =
  /failed to fetch|load failed|fetch failed|network\s*error|connection was lost|appears to be offline|could not connect to the server|specified hostname could not be found|secure connection to the server cannot be made/i;

/** A request without an answer; a TypeError of our own code ("x is undefined") is none. */
export const isNetworkError = (error: unknown): boolean =>
  error instanceof TypeError && FETCH_FAILURE.test(error.message);

/**
 * Convert any error into a user-friendly German message.
 *
 * @param error — The caught error (Error, string, or unknown)
 * @returns A non-technical, user-friendly message string
 */
export function toUserMessage(error: unknown): string {
  const raw = extractRawMessage(error);

  // Log technical detail for debugging
  if (import.meta.env.DEV) {
    console.debug("[toUserMessage] raw:", raw);
  }

  if (isNetworkError(error)) return i18next.t("errors.networkFailed");

  for (const [pattern, getMessage] of ERROR_PATTERNS) {
    if (pattern.test(raw)) {
      return getMessage();
    }
  }

  return i18next.t("errors.unknown");
}

/**
 * Extract raw message string from various error types.
 */
function extractRawMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message: unknown }).message);
  }
  return String(error);
}

/**
 * No answer of OCT itself: the request broke off, or a proxy in front of OCT gave up. The action may still be running,
 * so its outcome is unknown, not failed. Every error that is no answer counts, whatever it is: only an answer can say
 * that the action did not work.
 */
export const isUnanswered = (error: unknown): boolean =>
  Boolean(error) &&
  (!isApiErrorInstance(error) || (!error.code && [502, 504].includes(error.status)));

/** Codes of a refused change: a restore or another change works on the speaker (backend: core/speaker_lock.py). */
const SPEAKER_IN_USE = new Set(["restore_already_running", "speaker_change_running"]);

/**
 * What to say when OCT refused an action because the speaker is being worked on, else null. Nothing was started then:
 * the sentence of the view about its failed action would be wrong or say too little.
 */
export function speakerInUseMessage(error: unknown): string | null {
  const refused = isApiErrorInstance(error) && SPEAKER_IN_USE.has(error.code ?? "");
  return refused ? userErrorMessage(error) : null;
}

/**
 * Translated message for ANY error shown to the user. Never returns raw server or exception text:
 * coded API errors are translated by their `code`, everything else by pattern or the generic
 * `errors.unknown` message. The technical detail only goes to the console.
 */
export function userErrorMessage(error: unknown): string {
  if (isApiErrorInstance(error) && error.code) {
    return getApiErrorMessage(i18next.t as TFunction, error);
  }
  return toUserMessage(error);
}
