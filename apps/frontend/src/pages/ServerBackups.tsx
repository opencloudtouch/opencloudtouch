/**
 * ServerBackups - speaker backups kept on the OCT server (Milestone 12, Recovery). A backup
 * holds the speaker's settings and service logins, so it is only listed here, never offered
 * for download. A restore writes back what OCT's setup changed and restarts the speaker.
 */
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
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

type Pending = { kind: "restore" | "delete"; backup: ServerBackup } | null;

function DeviceBackups({ deviceId, name }: Readonly<{ deviceId: string; name: string }>) {
  const { t } = useTranslation();
  const [backups, setBackups] = useState<ServerBackup[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState<Pending>(null);

  const load = useCallback(async () => {
    try {
      setBackups(await listBackups(deviceId));
    } catch (err) {
      setBackups([]);
      setStatus({ ok: false, text: getErrorMessage(err) });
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
        {status && (
          <p
            className={status.ok ? "ui-small" : "ui-field-error"}
            role={status.ok ? "status" : "alert"}
            data-testid="backup-status"
          >
            {status.text}
          </p>
        )}
        {backups === null ? (
          <p className="ui-small">{t("backups.loading")}</p>
        ) : backups.length === 0 ? (
          <p className="ui-small" data-testid="backup-empty">
            {t("backups.none")}
          </p>
        ) : (
          <ul data-testid="backup-list">
            {backups.map((b) => (
              <li key={b.id} data-testid="backup-item">
                <span>
                  {new Date(b.created_at).toLocaleString()} · {(b.size / 1024).toFixed(0)} KB ·{" "}
                  <code title={b.sha256}>{b.sha256.slice(0, 12)}</code>
                </span>{" "}
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={busy}
                  onClick={() => setPending({ kind: "restore", backup: b })}
                  data-testid="backup-restore"
                >
                  {t("backups.restore")}
                </button>{" "}
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={busy}
                  onClick={() => setPending({ kind: "delete", backup: b })}
                  data-testid="backup-delete"
                >
                  {t("backups.delete")}
                </button>
              </li>
            ))}
          </ul>
        )}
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
  const { data: devices = [], isLoading } = useDevices();

  return (
    <div className="dg" data-testid="server-backups-page">
      <h1 className="ui-h1">{t("backups.title")}</h1>
      <p>{t("backups.intro")}</p>
      {isLoading ? (
        <p className="ui-small">{t("backups.loading")}</p>
      ) : devices.length === 0 ? (
        <p className="ui-small">{t("backups.noDevices")}</p>
      ) : (
        devices.map((d) => <DeviceBackups key={d.device_id} deviceId={d.device_id} name={d.name} />)
      )}
      <p className="ui-small">
        <Link to="/recovery/emergency">{t("emergency.linkHint")}</Link>
      </p>
    </div>
  );
}
