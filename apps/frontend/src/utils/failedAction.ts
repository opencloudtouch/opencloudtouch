import type { TFunction } from "i18next";
import { getDeviceActionError } from "./apiErrors";

/**
 * Message of a failed action: `failedKey` is the sentence that says what failed, the cause follows
 * when the server named a known one. Never server or exception text.
 */
export function failedAction(t: TFunction, error: unknown, failedKey: string): string {
  const failed = t(failedKey);
  const cause = getDeviceActionError(t, error, failedKey);
  return cause === failed ? failed : `${failed} ${cause}`;
}
