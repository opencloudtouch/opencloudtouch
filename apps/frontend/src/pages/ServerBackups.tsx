/**
 * ServerBackups - speaker backups kept on the OCT server (Milestone 12, Recovery). A backup
 * holds the speaker's settings and service logins, so it is only listed here, never offered
 * for download. A restore writes back what OCT's setup changed and restarts the speaker.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Icon } from "../components/Icon";
import BackLink from "../components/BackLink";
import EmptyNotice from "../components/EmptyNotice";
import LoadError from "../components/LoadError";
import Loading from "../components/Loading";
import ConfirmDialog from "../components/ConfirmDialog";
import StatusLine from "../components/wizard/StatusLine";
import { useDevices } from "../hooks/useDevices";
import { speakerAnswers, useRestartWait } from "../hooks/useRestartWait";
import {
  createBackup,
  deleteBackup,
  listBackups,
  restoreBackup,
  type RestoreResult,
  type ServerBackup,
} from "../api/backups";
import { useAnnounce } from "../contexts/AnnouncerContext";
import { busyProps } from "../utils/busy";
import { isUnanswered, speakerInUseMessage, userErrorMessage } from "../utils/errorMessages";
import { formatBytes } from "../utils/formatBytes";
import "./Diagnostics.css";
import "./ServerBackups.css";

/** OCT keeps this many backups per speaker (the server deletes the older ones). */
const KEEP = 5;

type Pending =
  | { kind: "restore" | "delete"; backup: ServerBackup }
  | { kind: "create"; backup?: undefined }
  | null;

/** The failed step of a refused restore in the user's language, never the English text of the server. */
function restoreFailure(t: TFunction, result: RestoreResult): string {
  const failed = result.steps?.find((s) => s.status === "failed");
  const reason = failed?.message_code
    ? t(`restore.messages.${failed.message_code}`, { ...failed.message_params, defaultValue: "" })
    : "";
  return [t("backups.restoreFailed"), reason].filter(Boolean).join(" ");
}

function DeviceBackups({ deviceId, name }: Readonly<{ deviceId: string; name: string }>) {
  const { t, i18n } = useTranslation();
  const announce = useAnnounce();
  const id = `bk-${deviceId}`;
  const titleRef = useRef<HTMLHeadingElement>(null);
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

  /** Runs one action; `failure` is the sentence for an action that did not work. */
  async function run(
    action: () => Promise<{ ok: boolean; text: string } | null>,
    failure: (err: unknown) => string
  ) {
    setBusy(true);
    setStatus(null);
    setWait("idle");
    let result: typeof status;
    try {
      result = await action();
      if (result?.ok !== false) await load();
    } catch (err) {
      result = { ok: false, text: failure(err) };
    }
    actedRef.current = true;
    setStatus(result);
    setBusy(false);
    if (result?.ok) announce(result.text); // an error is an alert and reads itself
  }

  // The row or button that started the action may be gone: then the speaker's title gets the focus
  const actedRef = useRef(false);
  useEffect(() => {
    if (!actedRef.current || busy) return;
    actedRef.current = false;
    if (document.activeElement === document.body) titleRef.current?.focus({ preventScroll: true });
  }, [busy, wait, checkingAgain]);

  async function create() {
    setCreating(true);
    await run(
      async () => {
        await createBackup(deviceId);
        return { ok: true, text: t("backups.created") };
      },
      (err) => speakerInUseMessage(err) ?? `${t("backups.createFailed")} ${userErrorMessage(err)}`
    );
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
      await run(
        async () => {
          await deleteBackup(deviceId, current.backup.id);
          return { ok: true, text: t("backups.deleted") };
        },
        (err) => `${t("backups.deleteFailed")} ${userErrorMessage(err)}`
      );
      return;
    }
    await run(
      async () => {
        const result = await restoreBackup(deviceId, current.backup.id);
        if (!result.success) {
          return { ok: false, text: restoreFailure(t, result) };
        }
        // Restarted: success is reported only after the wait has seen the speaker come back
        if (result.device_rebooted) {
          setRestoredFrom(current.backup);
          setWait("waiting");
          return null;
        }
        return { ok: true, text: t("backups.restored") };
      },
      // Without an answer nobody knows how far the restore came
      (err) =>
        isUnanswered(err)
          ? t("backups.restoreUnknown")
          : (speakerInUseMessage(err) ?? `${t("backups.restoreFailed")} ${userErrorMessage(err)}`)
    );
  }

  async function checkAgain() {
    if (checkingAgain) return;
    setCheckingAgain(true);
    if (await speakerAnswers(deviceId)) setWait("done");
    actedRef.current = true;
    setCheckingAgain(false);
  }

  useEffect(() => {
    if (wait === "done") announce(t("backups.restart.backTitle", { name }));
    if (wait === "timeout") announce(t("backups.restart.timeoutTitle", { name }));
  }, [announce, name, t, wait]);

  // newest first; the server keeps at most KEEP, so the last one of a full list is the next to go
  const sorted = [...(backups ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const full = sorted.length >= KEEP;
  const oldest = sorted.at(-1);
  const locked = busy || wait === "waiting";

  const createButton = (
    <button
      type="button"
      id={`${id}-create`}
      className="btn btn-outline"
      // the visible text plus the speaker; while it runs the text names the speaker itself
      aria-labelledby={creating ? undefined : `${id}-create ${id}`}
      aria-disabled={locked || undefined}
      {...busyProps(creating)}
      onClick={() => {
        if (locked) return;
        if (full) setPending({ kind: "create" });
        else void create();
      }}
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
    list = (
      <LoadError variant="inline" message={t("backups.loadError")} onRetry={() => void load()} />
    );
  } else if (backups === null) {
    list = <Loading label={t("backups.loading")} />;
  } else if (backups.length === 0) {
    list = (
      <div data-testid="backup-empty">
        <EmptyNotice plain icon={Icon.Save(32)} text={t("backups.none")} action={createButton} />
      </div>
    );
  } else {
    list = (
      <ul className="bk-list" data-testid="backup-list">
        {sorted.map((b, index) => (
          <li key={b.id} className="bk-item" data-testid="backup-row">
            <ul className="bk-facts" data-testid="backup-item">
              <li className="bk-fact--main" id={`${id}-when-${b.id}`}>
                {when(b)}
              </li>
              <li>{formatBytes(b.size, i18n.language)}</li>
              <li>
                <code title={b.sha256}>{b.sha256.slice(0, 12)}</code>
              </li>
            </ul>
            {index === 0 && <span className="ui-badge ui-badge--info">{t("backups.newest")}</span>}
            <div className="bk-actions">
              <button
                type="button"
                id={`${id}-restore-${b.id}`}
                className="btn btn-outline"
                aria-labelledby={`${id}-restore-${b.id} ${id}-when-${b.id}`}
                aria-disabled={locked || undefined}
                onClick={() => {
                  if (!locked) setPending({ kind: "restore", backup: b });
                }}
                data-testid="backup-restore"
              >
                {t("backups.restore")}
              </button>
              <button
                type="button"
                className="btn btn-danger-outline btn-icon"
                aria-disabled={locked || undefined}
                aria-label={t("backups.deleteAria", { when: when(b) })}
                title={t("backups.delete")}
                onClick={() => {
                  if (!locked) setPending({ kind: "delete", backup: b });
                }}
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
      message: `${t("backups.restoreWarning")} ${t("common.restartDuration")}`,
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
    <section className="dg-section" aria-labelledby={id} data-testid="device-backups">
      <h2 id={id} ref={titleRef} tabIndex={-1} className="ui-h2 bk-title">
        {name}
      </h2>
      <div className="ui-card bk-card">
        {!(backups?.length === 0 && !loadError) && createButton}
        <p className="ui-field-hint" data-testid="backup-create-hint">
          {t("backups.keepHint", { count: KEEP })} {full && t("backups.keepFull")}
        </p>
        {status?.ok && (
          // read out by the announcer
          <div className="bk-notice bk-notice--success" data-testid="backup-status">
            <span aria-hidden="true">{Icon.CircleCheck(20)}</span>
            <span>{status.text}</span>
          </div>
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
              {/* the running step: the bar below is the one progress sign, so no spinner here */}
              <li className="wz-line wz-line--run">
                <span className="wz-line-icon" aria-hidden="true">
                  {Icon.Hourglass(18)}
                </span>
                <span className="wz-line-text">
                  {goneSeen ? t("backups.restart.waitBack") : t("backups.restart.waitGone")}
                </span>
              </li>
              {!goneSeen && <StatusLine state="later">{t("backups.restart.thenBack")}</StatusLine>}
            </ul>
            <span className="wz-progress wz-progress--indeterminate" aria-hidden="true">
              <span className="wz-progress-bar" />
            </span>
            <span className="ui-small">
              {t("common.restartDuration")} {t("backups.restart.hint")}
            </span>
          </output>
        )}
        {wait === "done" && restoredFrom && (
          <div className="bk-notice bk-notice--success" data-testid="backup-status">
            <span aria-hidden="true">{Icon.CircleCheck(20)}</span>
            <div>
              <b>{t("backups.restart.backTitle", { name })}</b>
              <span>{t("backups.restart.backBody", { when: when(restoredFrom) })}</span>
            </div>
          </div>
        )}
        {wait === "timeout" && (
          <>
            <div className="wz-status wz-status--warning" data-testid="backup-status">
              <span className="wz-icon" aria-hidden="true">
                {Icon.Alert(22)}
              </span>
              <div className="wz-status-body">
                <strong className="wz-status-title">
                  {t("backups.restart.timeoutTitle", { name })}
                </strong>
                <p>{t("backups.restart.timeoutBody")}</p>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => void checkAgain()}
              {...busyProps(checkingAgain)}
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

  let content: ReactNode = devices.map((d) => (
    <DeviceBackups key={d.device_id} deviceId={d.device_id} name={d.name} />
  ));
  if (isLoading) {
    content = <Loading variant="page" label={t("backups.loading")} />;
  } else if (devices.length === 0) {
    content = (
      <EmptyNotice
        icon={Icon.Speaker(32)}
        text={t("backups.noDevices")}
        action={
          <Link className="btn btn-outline" to="/settings">
            {t("discovery.searchNow")}
          </Link>
        }
      />
    );
  }

  return (
    <div className="dg dg--column" data-testid="server-backups-page">
      <BackLink to="/diagnostics" label={t("diagnostics.title")} />
      <h1 className="ui-h1">{t("backups.title")}</h1>
      <p className="dg-text">{t("backups.intro")}</p>
      {content}
      <Link className="ui-link dg-more" to="/recovery/emergency">
        {t("emergency.linkHint")}
      </Link>
    </div>
  );
}
