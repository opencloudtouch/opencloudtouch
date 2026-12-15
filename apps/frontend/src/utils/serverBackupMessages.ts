/**
 * Messages for the server-backup page (Recovery). The UI never shows raw server or speaker text as
 * the message: every failure gets a translated, full sentence that names the object and the next
 * step. A translated cause and the speaker's own technical text are kept only as secondary detail.
 */
import type { TFunction } from "i18next";
import { userErrorMessage } from "./errorMessages";

export type BackupAction = "load" | "create" | "delete" | "restore";

export interface BackupFailure {
  /** Translated, full-sentence message with a next step. */
  message: string;
  /** Translated cause (network, timeout, ...) when it adds something to the message. */
  cause?: string;
  /** Untranslated technical text from the speaker, shown only behind a disclosure. */
  technical?: string;
}

type Context = { speaker: string; date?: string };

/** Thrown by the restore action when the backend answered but reported a failed step. */
export class RestoreStepFailure extends Error {
  constructor(
    readonly technical: string | undefined,
    readonly deviceRebooted: boolean
  ) {
    super(technical || "restore failed");
    this.name = "RestoreStepFailure";
  }
}

/** Date of a backup for dialogs and messages, in the UI language. */
export function formatBackupDate(iso: string, language: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(
    date
  );
}

export function backupFailure(
  t: TFunction,
  action: BackupAction,
  error: unknown,
  context: Context
): BackupFailure {
  if (error instanceof RestoreStepFailure) {
    const key = error.deviceRebooted
      ? "backups.errors.restore"
      : "backups.errors.restoreNotRestarted";
    return { message: t(key, { ...context }), technical: error.technical };
  }
  const cause = userErrorMessage(error);
  return {
    message: t(`backups.errors.${action}`, { ...context }),
    cause: cause === t("errors.unknown") ? undefined : cause,
  };
}
