/**
 * ServerBackups - speaker backups kept on the OCT server (Milestone 12, Recovery). A backup
 * holds the speaker's settings and service logins, so it is only listed here, never offered
 * for download. A restore writes back what OCT's setup changed and restarts the speaker.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Icon } from "../components/Icon";
import ConfirmDialog from "../components/ConfirmDialog";
import { useDevices } from "../hooks/useDevices";
import {
  createBackup,
  deleteBackup,
  listBackups,
  restoreBackup,
  type ServerBackup,
} from "../api/backups";
import {
  backupFailure,
  formatBackupDate,
  RestoreStepFailure,
  type BackupAction,
  type BackupFailure,
} from "../utils/serverBackupMessages";
import "./Diagnostics.css";
import "./ServerBackups.css";

type DialogKind = "restore" | "delete";
type Pending = { kind: DialogKind; backup: ServerBackup } | null;
/** Where focus goes once an action has finished; undefined keeps it where it is. */
type FocusTarget = "heading" | "retry" | undefined;
interface Failure extends BackupFailure {
  /** Retry repeats the action; restore and delete go through their confirmation again. */
  retry: () => void;
}

/** A failure: translated sentence as the alert, translated cause and speaker text as secondary detail. */
function FailureNotice({
  failure,
  retryRef,
  testId,
}: Readonly<{
  failure: Failure;
  retryRef?: React.Ref<HTMLButtonElement>;
  testId?: string;
}>) {
  const { t } = useTranslation();
  return (
    <div className="bk-error">
      <p className="ui-field-error" role="alert" data-testid={testId}>
        {failure.message}
      </p>
      {failure.cause && <p className="ui-small">{failure.cause}</p>}
      {failure.technical && (
        <details className="bk-details">
          <summary>{t("errors.errorDetails")}</summary>
          <code className="ui-mono ui-small" data-testid="backup-error-technical">
            {failure.technical}
          </code>
        </details>
      )}
      <button
        ref={retryRef}
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={failure.retry}
      >
        {t("common.retry")}
      </button>
    </div>
  );
}

function DeviceBackups({ deviceId, name }: Readonly<{ deviceId: string; name: string }>) {
  const { t, i18n } = useTranslation();
  const [backups, setBackups] = useState<ServerBackup[] | null>(null);
  const [loadError, setLoadError] = useState<Failure | null>(null);
  const [busy, setBusy] = useState<"create" | DialogKind | null>(null);
  const [success, setSuccess] = useState("");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [focusTarget, setFocusTarget] = useState<{ to: FocusTarget } | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);
  const busyRef = useRef(false);

  const dateOf = (b: ServerBackup) => formatBackupDate(b.created_at, i18n.language);

  const load = useCallback(async () => {
    try {
      setBackups(await listBackups(deviceId));
      setLoadError(null);
    } catch (err) {
      setLoadError({
        ...backupFailure(t, "load", err, { speaker: name }),
        retry: () => void load(),
      });
    }
  }, [deviceId, name, t]);

  useEffect(() => {
    void load();
  }, [load]);

  // Runs after the confirm dialog has closed (and its focus return to a removed or stale opener),
  // so the focus always ends on a named element of this section, never on <body>.
  useEffect(() => {
    if (!focusTarget?.to) return;
    (focusTarget.to === "retry" ? retryRef : headingRef).current?.focus();
  }, [focusTarget]);

  async function run(
    kind: "create" | DialogKind,
    action: () => Promise<string>,
    failureOf: (err: unknown) => Failure
  ): Promise<FocusTarget> {
    if (busyRef.current) return undefined;
    busyRef.current = true;
    setBusy(kind);
    setSuccess("");
    setFailure(null);
    try {
      const text = await action();
      setSuccess(text);
      await load();
      return "heading";
    } catch (err) {
      setFailure(failureOf(err));
      return "retry";
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }

  function create() {
    void run(
      "create",
      async () => {
        await createBackup(deviceId);
        return t("backups.created");
      },
      (err) => ({ ...backupFailure(t, "create", err, { speaker: name }), retry: create })
    );
  }

  async function confirm() {
    const current = pending;
    if (!current || busyRef.current) return;
    const { kind, backup } = current;
    const context = { speaker: name, date: dateOf(backup) };
    const action: BackupAction = kind;
    const target = await run(
      kind,
      async () => {
        if (kind === "delete") {
          await deleteBackup(deviceId, backup.id);
          return t("backups.deleted");
        }
        const result = await restoreBackup(deviceId, backup.id);
        if (!result.success) {
          const failed = result.steps?.find((s) => s.status === "failed");
          throw new RestoreStepFailure(failed?.error ?? undefined, result.device_rebooted);
        }
        return t("backups.restored");
      },
      (err) => ({
        ...backupFailure(t, action, err, context),
        retry: () => setPending({ kind, backup }),
      })
    );
    setPending(null);
    setFocusTarget({ to: target });
  }

  let list: ReactNode;
  if (loadError) {
    list = <FailureNotice failure={loadError} />;
  } else if (backups === null) {
    list = <p className="ui-small">{t("backups.loading")}</p>;
  } else if (backups.length === 0) {
    list = (
      <div className="ui-state" data-testid="backup-empty">
        <div className="ui-state-icon" aria-hidden="true">
          {Icon.Server(32)}
        </div>
        <h3>{t("backups.none")}</h3>
      </div>
    );
  } else {
    list = (
      <ul className="bk-list" data-testid="backup-list">
        {backups.map((b) => (
          <li key={b.id} className="bk-item">
            <ul className="bk-facts" data-testid="backup-item">
              <li className="bk-fact--main">{new Date(b.created_at).toLocaleString()}</li>
              <li>{(b.size / 1024).toFixed(0)} KB</li>
              <li>
                <code title={b.sha256}>{b.sha256.slice(0, 12)}</code>
              </li>
            </ul>
            <div className="bk-actions">
              {/* busy: aria-disabled, never disabled, so a focused button keeps its focus */}
              <button
                type="button"
                className="btn btn-outline btn-sm"
                aria-disabled={busy ? true : undefined}
                onClick={() => !busy && setPending({ kind: "restore", backup: b })}
                data-testid="backup-restore"
              >
                {t("backups.restore")}
              </button>
              <button
                type="button"
                className="btn btn-danger-outline btn-sm"
                aria-disabled={busy ? true : undefined}
                onClick={() => !busy && setPending({ kind: "delete", backup: b })}
                data-testid="backup-delete"
              >
                {t("backups.delete")}
              </button>
            </div>
          </li>
        ))}
      </ul>
    );
  }

  const isRestore = pending?.kind === "restore";
  const pendingContext = pending ? { speaker: name, date: dateOf(pending.backup) } : undefined;

  return (
    <section className="dg-section" aria-labelledby={`bk-${deviceId}`} data-testid="device-backups">
      <h2 id={`bk-${deviceId}`} className="ui-h2" ref={headingRef} tabIndex={-1}>
        {name}
      </h2>
      <div className="ui-card">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          aria-disabled={busy ? true : undefined}
          aria-busy={busy === "create" || undefined}
          onClick={() => !busy && create()}
          data-testid="backup-create"
        >
          {busy === "create" && <span className="spinner-small" aria-hidden="true" />}
          {busy === "create" ? t("backups.creating") : t("backups.create")}
        </button>
        {/* mounted empty, so the result is announced when the text arrives */}
        <output className="ui-small" data-testid="backup-status">
          {success}
        </output>
        {failure && <FailureNotice failure={failure} retryRef={retryRef} />}
        <p className="ui-field-hint" data-testid="backup-create-hint">
          {t("backups.createHint")}
        </p>
        {list}
      </div>
      <ConfirmDialog
        open={pending !== null}
        title={
          isRestore
            ? t("backups.restoreTitleDated", pendingContext)
            : t("backups.deleteTitleDated", pendingContext)
        }
        message={
          isRestore
            ? t("backups.restoreMessageNamed", pendingContext)
            : t("backups.deleteMessageNamed", pendingContext)
        }
        confirmLabel={isRestore ? t("backups.restore") : t("backups.delete")}
        destructive
        pending={busy === "restore" || busy === "delete"}
        pendingLabel={isRestore ? t("backups.restoring") : t("backups.deleting")}
        onConfirm={() => void confirm()}
        onCancel={() => {
          if (!busyRef.current) setPending(null);
        }}
      >
        <p className="wz-status wz-status--warning" role="note">
          <span className="wz-icon" aria-hidden="true">
            {Icon.Alert()}
          </span>
          <span>
            {isRestore ? t("backups.restoreNotice", pendingContext) : t("backups.deleteNotice")}
          </span>
        </p>
      </ConfirmDialog>
    </section>
  );
}

export default function ServerBackups() {
  const { t } = useTranslation();
  const { data: devices = [], isLoading } = useDevices();

  return (
    <div className="dg" data-testid="server-backups-page">
      <h1 className="ui-h1">{t("backups.title")}</h1>
      <p>{t("backups.intro")}</p>
      {isLoading || devices.length === 0 ? (
        <p className="ui-small">{t(isLoading ? "backups.loading" : "backups.noDevices")}</p>
      ) : (
        devices.map((d) => <DeviceBackups key={d.device_id} deviceId={d.device_id} name={d.name} />)
      )}
      <p className="ui-small">
        <Link to="/recovery/emergency">{t("emergency.linkHint")}</Link>
      </p>
    </div>
  );
}
