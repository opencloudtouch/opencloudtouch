/**
 * Translated messages for ApiError — maps the stable server `code` to
 * `errors.api.<code>`, or `stereo.err.<code>` for the texts of the stereo pairs (all locales).
 * Never shows raw backend text for coded errors.
 */

import type { TFunction } from "i18next";
import { i18next } from "../i18n";
import { isApiErrorInstance } from "../api/types";

/** Codes that name no cause: next to a failed action the sentence of the action says more. */
const CODES_WITHOUT_CAUSE = new Set(["internal_error", "not_found", "validation_error"]);

/** Translated text of the error's code, or null when it has none. */
function codeMessage(t: TFunction, error: unknown): string | null {
  if (!isApiErrorInstance(error) || !error.code) return null;
  // params go through `replace`, so no key of the server data can act as an i18next option
  const options = { replace: error.params };
  if (i18next.exists(`errors.api.${error.code}`)) return t(`errors.api.${error.code}`, options);
  if (i18next.exists(`stereo.err.${error.code}`)) return t(`stereo.err.${error.code}`, options);
  return null;
}

/**
 * Message for an API failure: translated by `code` when known, a generic message
 * naming the code when unknown, otherwise `fallbackKey` (default `errors.api.unknown`).
 */
export function getApiErrorMessage(t: TFunction, error: unknown, fallbackKey?: string): string {
  const message = codeMessage(t, error);
  if (message !== null) return message;
  if (isApiErrorInstance(error) && error.code) {
    return t("errors.api.unknownWithCode", { code: error.code });
  }
  return t(fallbackKey ?? "errors.api.unknown");
}

/**
 * Message for a failed action on a device: the known cause when the server named one,
 * otherwise `fallbackKey`, the sentence that says which action failed.
 */
export function getDeviceActionError(t: TFunction, error: unknown, fallbackKey: string): string {
  if (isApiErrorInstance(error) && CODES_WITHOUT_CAUSE.has(error.code ?? "")) return t(fallbackKey);
  return codeMessage(t, error) ?? t(fallbackKey);
}

/**
 * Field-level messages keyed by input path (`port`, `config.url`).
 * Translated `errors.api.<code>` when the key exists, otherwise the server message;
 * the first error per path wins.
 */
export function getFieldErrors(error: unknown, t: TFunction): Record<string, string> {
  if (!isApiErrorInstance(error)) return {};
  // A Map keeps "first wins" correct for paths such as "constructor" or "__proto__".
  const messages = new Map<string, string>();
  for (const item of error.fieldErrors) {
    if (messages.has(item.path)) continue;
    messages.set(
      item.path,
      item.code && i18next.exists(`errors.api.${item.code}`)
        ? t(`errors.api.${item.code}`)
        : item.message
    );
  }
  return Object.fromEntries(messages);
}
