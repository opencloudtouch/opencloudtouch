/**
 * ServerBackups - speaker backups kept on the OCT server (Milestone 12, Recovery). A backup
 * holds the speaker's settings and service logins, so it is only listed here, never offered
 * for download. A restore writes back what OCT's setup changed and restarts the speaker.
 */
import { useCallback, useEffect, useState, type ReactNode } from "react";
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
import { getErrorMessage } from "../api/types";
import "./Diagnostics.css";
import "./ServerBackups.css";
import { usePageTitle } from "../hooks/usePageTitle";

type Pending = { kind: "restore" | "delete"; backup: ServerBackup } | null;

function DeviceBackups({ deviceId, name }: Readonly<{ deviceId: string; name: string }>) {
  const { t } = useTranslation();
  const [backups, setBackups] = useState<ServerBackup[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState<Pending>(null);

  const load = useCallback(async () => {
    try {
      setBackups(await listBackups(deviceId));
      setLoadError(null);
    } catch (err) {
      setLoadError(getErrorMessage(err));
    }
  }, [deviceId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<string>) {
    setBusy(true);
    setStatus(null);
    try {
      setStatus({ ok: true, text: await action() });
      await load();
    } catch (err) {
      setStatus({ ok: false, text: getErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    const current = pending;
    setPending(null);
    if (!current) return;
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
      return t("backups.restored");
    });
  }

  let list: ReactNode;
  if (loadError) {
    list = (
      <div className="bk-error">
        <p className="ui-field-error" role="alert">
          {loadError}
        </p>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
          {t("common.retry")}
        </button>
      </div>
    );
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
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={busy}
                onClick={() => setPending({ kind: "restore", backup: b })}
                data-testid="backup-restore"
              >
                {t("backups.restore")}
              </button>
              <button
                type="button"
                className="btn btn-danger-outline btn-sm"
                disabled={busy}
                onClick={() => setPending({ kind: "delete", backup: b })}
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

  return (
    <section className="dg-section" aria-labelledby={`bk-${deviceId}`} data-testid="device-backups">
      <h2 id={`bk-${deviceId}`} className="ui-h2">
        {name}
      </h2>
      <div className="ui-card">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={busy}
          aria-busy={busy}
          onClick={() =>
            void run(async () => {
              await createBackup(deviceId);
              return t("backups.created");
            })
          }
          data-testid="backup-create"
        >
          {t("backups.create")}
        </button>
        {status &&
          (status.ok ? (
            <output className="ui-small" data-testid="backup-status">
              {status.text}
            </output>
          ) : (
            <p className="ui-field-error" role="alert" data-testid="backup-status">
              {status.text}
            </p>
          ))}
        <p className="ui-field-hint" data-testid="backup-create-hint">
          {t("backups.createHint")}
        </p>
        {list}
      </div>
      <ConfirmDialog
        open={pending !== null}
        title={pending?.kind === "restore" ? t("backups.restoreTitle") : t("backups.deleteTitle")}
        message={
          pending?.kind === "restore" ? t("backups.restoreWarning") : t("backups.deleteWarning")
        }
        confirmLabel={pending?.kind === "restore" ? t("backups.restore") : t("backups.delete")}
        destructive
        onConfirm={() => void confirm()}
        onCancel={() => setPending(null)}
      />
    </section>
  );
}

export default function ServerBackups() {
  const { t } = useTranslation();
  usePageTitle(t("backups.title"));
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
