/**
 * ServerBackups - speaker backups kept on the OCT server (Milestone 12, Recovery). A backup
 * holds the speaker's settings and service logins, so it is only listed here, never offered
 * for download. A restore writes back what OCT's setup changed and restarts the speaker.
 */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Icon } from "../components/Icon";
import LoadError from "../components/LoadError";
import ConfirmDialog from "../components/ConfirmDialog";
import StatusLine from "../components/wizard/StatusLine";
import { useDevices } from "../hooks/useDevices";
import { speakerAnswers, useRestartWait } from "../hooks/useRestartWait";
import {
  createBackup,
  deleteBackup,
  listBackups,
  restoreBackup,
  type ServerBackup,
} from "../api/backups";
import { getErrorMessage } from "../api/types";
import { formatBytes } from "../utils/formatBytes";
import "./Diagnostics.css";
import "./ServerBackups.css";

/** OCT keeps this many backups per speaker (the server deletes the older ones). */
const KEEP = 5;

type Pending =
  | { kind: "restore" | "delete"; backup: ServerBackup }
  | { kind: "create"; backup?: undefined }
  | null;

function DeviceBackups({ deviceId, name }: Readonly<{ deviceId: string; name: string }>) {
  const { t, i18n } = useTranslation();
  const [backups, setBackups] = useState<ServerBackup[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  // The wait after a restore: the same polling as the setup wizard's restart wait (gone, then back)
  const [wait, setWait] = useState<"idle" | "waiting" | "done" | "timeout">("idle");
  const [restoredFrom, setRestoredFrom] = useState<ServerBackup | null>(null);
  const [checkingAgain, setCheckingAgain] = useState(false);
  const goneSeen = useRestartWait(wait === "waiting", deviceId, setWait);
  const when = (backup: ServerBackup) =>
    new Date(backup.created_at).toLocaleString(i18n.language, {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

  const load = useCallback(async () => {
    try {
      setBackups(await listBackups(deviceId));
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }, [deviceId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<string | null>) {
    setBusy(true);
    setStatus(null);
    setWait("idle");
    try {
      const text = await action();
      setStatus(text === null ? null : { ok: true, text });
      await load();
    } catch (err) {
      setStatus({ ok: false, text: getErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  async function create() {
    setCreating(true);
    await run(async () => {
      await createBackup(deviceId);
      return t("backups.created");
    });
    setCreating(false);
  }

  async function confirm() {
    const current = pending;
    setPending(null);
    if (!current) return;
    if (current.kind === "create") {
      await create();
      return;
    }
    if (current.kind === "delete") {
      await run(async () => {
        await deleteBackup(deviceId, current.backup.id);
        return t("backups.deleted");
      });
      return;
    }
    await run(async () => {
      const result = await restoreBackup(deviceId, current.backup.id);
      if (!result.success) {
        const failed = result.steps?.find((s) => s.status === "failed");
        throw new Error(failed?.error || t("backups.restoreFailed"));
      }
      // Restarted: success is reported only after the wait has seen the speaker come back
      if (result.device_rebooted) {
        setRestoredFrom(current.backup);
        setWait("waiting");
        return null;
      }
      return t("backups.restored");
    });
  }

  async function checkAgain() {
    setCheckingAgain(true);
    if (await speakerAnswers(deviceId)) setWait("done");
    setCheckingAgain(false);
  }

  // newest first; the server keeps at most KEEP, so the last one of a full list is the next to go
  const sorted = [...(backups ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const full = sorted.length >= KEEP;
  const oldest = sorted.at(-1);

  const createButton = (
    <button
      type="button"
      className="btn btn-primary"
      disabled={busy || wait === "waiting"}
      aria-busy={creating}
      onClick={() => (full ? setPending({ kind: "create" }) : void create())}
      data-testid="backup-create"
    >
      {creating ? (
        <>
          <span className="spinner-small" aria-hidden="true" />
          {t("backups.creating", { name })}
        </>
      ) : (
        <>
          {Icon.Save(16)}
          {t("backups.create")}
        </>
      )}
    </button>
  );

  let list: ReactNode;
  if (loadError) {
    list = <LoadError message={t("backups.loadError")} onRetry={() => void load()} />;
  } else if (backups === null) {
    list = <p className="ui-small">{t("backups.loading")}</p>;
  } else if (backups.length === 0) {
    list = (
      <div className="ui-state" data-testid="backup-empty">
        <div className="ui-state-icon" aria-hidden="true">
          {Icon.Save(32)}
        </div>
        <h3>{t("backups.none")}</h3>
        {createButton}
      </div>
    );
  } else {
    list = (
      <ul className="bk-list" data-testid="backup-list">
        {sorted.map((b, index) => (
          <li key={b.id} className="bk-item" data-testid="backup-row">
            <ul className="bk-facts" data-testid="backup-item">
              <li className="bk-fact--main">{when(b)}</li>
              <li>{formatBytes(b.size, i18n.language)}</li>
              <li>
                <code title={b.sha256}>{b.sha256.slice(0, 12)}</code>
              </li>
            </ul>
            {index === 0 && <span className="ui-badge ui-badge--info">{t("backups.newest")}</span>}
            <div className="bk-actions">
              <button
                type="button"
                className="btn btn-outline"
                disabled={busy || wait === "waiting"}
                onClick={() => setPending({ kind: "restore", backup: b })}
                data-testid="backup-restore"
              >
                {t("backups.restore")}
              </button>
              <button
                type="button"
                className="btn btn-danger-outline btn-icon"
                disabled={busy || wait === "waiting"}
                aria-label={t("backups.deleteAria", { when: when(b) })}
                title={t("backups.delete")}
                onClick={() => setPending({ kind: "delete", backup: b })}
                data-testid="backup-delete"
              >
                {Icon.Trash(18)}
              </button>
            </div>
          </li>
        ))}
      </ul>
    );
  }

  let dialog = {
    title: t("backups.deleteTitle"),
    message: t("backups.deleteWarning"),
    confirmLabel: t("backups.delete"),
    destructive: true,
    notice: false,
  };
  if (pending?.kind === "restore") {
    dialog = {
      title: t("backups.restoreTitle"),
      message: t("backups.restoreWarning"),
      confirmLabel: t("backups.restore"),
      destructive: true,
      notice: true,
    };
  } else if (pending?.kind === "create") {
    dialog = {
      title: t("backups.createTitle"),
      message: t("backups.createFull", { count: KEEP, when: oldest ? when(oldest) : "" }),
      confirmLabel: t("backups.createAndDelete"),
      destructive: false,
      notice: true,
    };
  }

  return (
    <section className="dg-section" aria-labelledby={`bk-${deviceId}`} data-testid="device-backups">
      <h2 id={`bk-${deviceId}`} className="ui-h2">
        {name}
      </h2>
      <div className="ui-card">
        {!(backups?.length === 0 && !loadError) && createButton}
        <p className="ui-field-hint" data-testid="backup-create-hint">
          {t("backups.keepHint", { count: KEEP })} {full && t("backups.keepFull")}
        </p>
        {status?.ok && (
          // A success is a polite <output> (implicit role=status)
          <output className="bk-notice" data-testid="backup-status">
            <span aria-hidden="true">{Icon.CircleCheck(20)}</span>
            <span>{status.text}</span>
          </output>
        )}
        {status && !status.ok && (
          <div className="bk-notice bk-notice--error" role="alert" data-testid="backup-status">
            <span aria-hidden="true">{Icon.CircleX(20)}</span>
            <span>{status.text}</span>
          </div>
        )}
        {wait === "waiting" && (
          <output className="bk-wait" data-testid="backup-restart">
            <strong>{t("backups.restart.title", { name })}</strong>
            <ul className="wz-lines">
              <StatusLine state="done">{t("backups.restart.written")}</StatusLine>
              {goneSeen && <StatusLine state="done">{t("backups.restart.wasGone")}</StatusLine>}
              <StatusLine state="run">
                {goneSeen ? t("backups.restart.waitBack") : t("backups.restart.waitGone")}
              </StatusLine>
              {!goneSeen && <StatusLine state="later">{t("backups.restart.thenBack")}</StatusLine>}
            </ul>
            <span className="wz-progress wz-progress--indeterminate" aria-hidden="true">
              <span className="wz-progress-bar" />
            </span>
            <span className="ui-small">{t("backups.restart.hint")}</span>
          </output>
        )}
        {wait === "done" && restoredFrom && (
          <output className="bk-notice" data-testid="backup-status">
            <span aria-hidden="true">{Icon.CircleCheck(20)}</span>
            <div>
              <b>{t("backups.restart.backTitle", { name })}</b>
              <span>{t("backups.restart.backBody", { when: when(restoredFrom) })}</span>
            </div>
          </output>
        )}
        {wait === "timeout" && (
          <>
            <output className="wz-status wz-status--warning" data-testid="backup-status">
              <span className="wz-icon" aria-hidden="true">
                {Icon.Alert(22)}
              </span>
              <div className="wz-status-body">
                <strong className="wz-status-title">
                  {t("backups.restart.timeoutTitle", { name })}
                </strong>
                <p>{t("backups.restart.timeoutBody")}</p>
              </div>
            </output>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void checkAgain()}
              disabled={checkingAgain}
              aria-busy={checkingAgain}
            >
              {checkingAgain && <span className="spinner-small" aria-hidden="true" />}
              {checkingAgain ? t("backups.restart.checking") : t("backups.restart.checkAgain")}
            </button>
          </>
        )}
        {list}
        <div className="bk-notice" data-testid="backup-no-download">
          <span aria-hidden="true">{Icon.Lock(20)}</span>
          <div>
            <b>{t("backups.noDownloadTitle")}</b>
            <span>{t("backups.noDownload")}</span>
          </div>
        </div>
      </div>
      <ConfirmDialog
        open={pending !== null}
        title={dialog.title}
        message={dialog.message}
        confirmLabel={dialog.confirmLabel}
        destructive={dialog.destructive}
        notice={dialog.notice}
        onConfirm={() => void confirm()}
        onCancel={() => setPending(null)}
      >
        {pending?.backup && (
          <p className="dlg-text bk-target">
            {t("backups.target", { when: when(pending.backup), name })}
          </p>
        )}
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
