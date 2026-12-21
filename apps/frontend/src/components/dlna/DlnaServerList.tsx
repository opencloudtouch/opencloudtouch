import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useEnableNativeServer, useNativeServers, useSearchSettings } from "../../hooks/useDlna";
import { isApiErrorInstance } from "../../api/types";
import DeviceOfflineBanner from "../DeviceOfflineBanner";
import { Icon } from "../Icon";
import DlnaRemoveDialog from "./DlnaRemoveDialog";
import "./DlnaServerList.css";

interface Props {
  deviceId: string;
  onOpenServer: (serverId: string, name: string) => void;
}

const STATE_KEY = {
  ready: "ready",
  not_enabled: "notEnabled",
  unavailable: "unavailable",
  pending: "pending",
} as const;

/** Tag per state: icon and word, never colour alone (the "not set up" tag stays quiet). */
const TAG = {
  ready: { tone: "success", icon: Icon.Check },
  not_enabled: { tone: "", icon: null },
  unavailable: { tone: "danger", icon: Icon.X },
  pending: { tone: "warning", icon: Icon.Clock },
} as const;

/** Media servers of one speaker with their live state, enable and remove. */
export default function DlnaServerList({ deviceId, onOpenServer }: Readonly<Props>) {
  const { t } = useTranslation();
  const quick = useNativeServers(deviceId, false);
  // Both read the speaker first: in parallel the quick list answers several times slower.
  const native = useNativeServers(deviceId, true, !quick.isFetching);
  const enable = useEnableNativeServer(deviceId);
  // Servers the user hid in the settings stay out of this list (ids differ in letter case).
  const hiddenIds = new Set(
    (useSearchSettings().data ?? []).filter((s) => s.hidden).map((s) => s.server_id.toLowerCase())
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);

  // The last full list shows at once; a newer quick list refreshes its known servers. Without a
  // full list the quick list shows until the search answers; an empty one waits.
  const quickData = quick.data?.servers.length ? quick.data : undefined;
  const data =
    native.data && quick.data && quick.dataUpdatedAt > native.dataUpdatedAt
      ? {
          ...quick.data,
          servers: [
            ...quick.data.servers,
            ...native.data.servers.filter(
              (s) => !quick.data.servers.some((q) => q.server_id === s.server_id)
            ),
          ],
        }
      : (native.data ?? quickData);
  if (!data && (native.isPending || quick.isPending)) {
    return (
      <output aria-busy="true" className="dsl-loading">
        <span className="spinner-small" aria-hidden="true" /> {t("dlna.servers.loading")}
      </output>
    );
  }
  if (!data && native.error) {
    if (isApiErrorInstance(native.error) && native.error.code === "device_unreachable") {
      return <DeviceOfflineBanner />;
    }
    return (
      <div className="wz-status wz-status--error" role="alert">
        <span className="wz-icon" aria-hidden="true">
          {Icon.CircleX(22)}
        </span>
        <div className="wz-status-body">
          <span className="wz-status-title">{t("dlna.servers.loadError")}</span>
        </div>
        <button type="button" className="btn btn-secondary" onClick={() => void native.refetch()}>
          {t("dlna.servers.retry")}
        </button>
      </div>
    );
  }

  const {
    servers: listed = [],
    migration_failed = false,
    migration_reason = null,
    speaker_has_account = null,
  } = data ?? {};
  // Live from the speaker: without an OCT account it refuses every set-up (error 1022).
  const noAccount = speaker_has_account === false;
  // Set-up servers first, otherwise in the backend's order (sort is stable).
  const visible = listed.filter((s) => !hiddenIds.has(s.server_id.toLowerCase()));
  const hiddenCount = listed.length - visible.length;
  const servers = [...visible].sort(
    (a, b) => Number(b.state === "ready") - Number(a.state === "ready")
  );
  // The search row stays while the full search waits for the quick list and while it runs.
  const searching = native.isPending || native.isFetching || quick.isFetching;
  const searchFailed = !searching && native.isError;
  const hiddenNote = hiddenCount > 0 && (
    <p className="dsl-hidden ui-small">
      {t("dlna.servers.hidden", { count: hiddenCount })}{" "}
      <a href="/settings#st-dlna-title">{t("dlna.servers.hiddenManage")}</a>
    </p>
  );
  if (servers.length === 0 && hiddenCount === 0) {
    return (
      <div className="dsl-empty">
        <p className="wz-status-title">{t("dlna.servers.empty")}</p>
        <p className="ui-small">{t("dlna.servers.emptyText")}</p>
        <button type="button" className="btn btn-secondary" onClick={() => void native.refetch()}>
          {t("dlna.servers.rescan")}
        </button>
      </div>
    );
  }

  const hosts = servers.flatMap((s) => (s.host ? [s.host] : []));
  const sharedHost = new Set(hosts).size < hosts.length;

  const doEnable = async (id: string, name: string) => {
    setBusyId(id);
    setMessage(null);
    try {
      const result = await enable.mutateAsync(id);
      const ok = result.state !== "unavailable";
      setMessage({
        text: t(ok ? "dlna.servers.enabled" : "dlna.servers.enableUnavailable", { name }),
        error: !ok,
      });
    } catch (err) {
      const noAccount = isApiErrorInstance(err) && err.code === "dlna_speaker_no_account";
      setMessage({
        text: t(noAccount ? "dlna.servers.enableNoAccount" : "dlna.servers.enableFailed", { name }),
        error: true,
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="dsl">
      {migration_failed && (
        <div className="wz-status wz-status--error" role="alert">
          <span className="wz-icon" aria-hidden="true">
            {Icon.CircleX(22)}
          </span>
          <div className="wz-status-body">
            <span className="wz-status-title">{t("dlna.servers.migrationFailedTitle")}</span>
            <span className="wz-status-text">
              {t("dlna.servers.migrationFailedText", { reason: migration_reason ?? "" })}
            </span>
          </div>
        </div>
      )}
      {noAccount && (
        <div className="wz-status wz-status--warning" id="dsl-no-account" role="status">
          <span className="wz-icon" aria-hidden="true">
            {Icon.Alert(22)}
          </span>
          <div className="wz-status-body">
            <span className="wz-status-title">{t("dlna.servers.noAccountTitle")}</span>
            <span className="wz-status-text">{t("dlna.servers.noAccountText")}</span>
          </div>
        </div>
      )}
      <ul className="dsl-list">
        {servers.map((s) => {
          // Registered but not discovered: the speaker's state counts (decision 6), but OCT
          // cannot browse it, so it is not openable and stays removable (decision 32).
          const state = s.discovered || s.state === "ready" ? s.state : "unavailable";
          const openable = state === "ready" && s.discovered;
          // The search may still find it: removable only once the search ended without it.
          const pending = searching && !s.discovered;
          return (
            <li key={s.server_id} className="dsl-row" data-state={pending ? "searching" : state}>
              <div className="dsl-head">
                <span className="dsl-ico" aria-hidden="true">
                  {Icon.Server(22)}
                </span>
                <span className="dsl-id">
                  {/* Long names are cut after two lines; the tooltip holds the whole name. */}
                  <span className="dsl-name" title={s.name}>
                    {s.name}
                  </span>
                  <span className="dsl-meta">
                    {s.host && <span className="dsl-host ui-small">{s.host}</span>}
                    <span
                      className={`dsl-state ui-badge ${!pending && TAG[state].tone ? `ui-badge--${TAG[state].tone}` : ""}`}
                    >
                      {!pending && TAG[state].icon && (
                        <span className="ui-badge-icon" aria-hidden="true">
                          {TAG[state].icon(14)}
                        </span>
                      )}
                      {pending
                        ? t("dlna.servers.stillSearching")
                        : t(`dlna.servers.${STATE_KEY[state]}`)}
                    </span>
                  </span>
                </span>
              </div>
              {!pending && state === "pending" && (
                <p className="dsl-hint ui-small">{t("dlna.servers.pendingRestart")}</p>
              )}
              {!pending && state === "unavailable" && (
                <p className="dsl-hint ui-small">{t("dlna.servers.unavailableHint")}</p>
              )}
              <div className="dsl-acts">
                {/* pending: stored for the household, setting it up here makes it live now. */}
                {(state === "not_enabled" || state === "pending") && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={migration_failed || noAccount || busyId === s.server_id}
                    aria-describedby={noAccount ? "dsl-no-account" : undefined}
                    aria-busy={busyId === s.server_id}
                    aria-label={t("dlna.servers.enableLabel", { name: s.name })}
                    onClick={() => void doEnable(s.server_id, s.name)}
                  >
                    {t("dlna.servers.enable")}
                  </button>
                )}
                {openable && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    aria-label={t("dlna.servers.openLabel", { name: s.name })}
                    onClick={() => onOpenServer(s.server_id, s.name)}
                  >
                    {t("dlna.servers.open")}
                  </button>
                )}
                {/* A ready server is removable too: it leaves every speaker of the household. */}
                {!pending && (state === "unavailable" || state === "ready" || !s.discovered) && (
                  <button
                    type="button"
                    className="btn btn-danger-outline"
                    aria-label={t("dlna.servers.removeLabel", { name: s.name })}
                    onClick={() => setRemoving({ id: s.server_id, name: s.name })}
                  >
                    {t("dlna.servers.remove")}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {!searching && servers.some((s) => s.state === "unavailable") && (
        <button
          type="button"
          className="btn btn-secondary dsl-rescan"
          onClick={() => void native.refetch()}
        >
          {t("dlna.servers.rescan")}
        </button>
      )}
      {searching && (
        <output aria-live="polite" className="dsl-loading">
          <span className="spinner-small" aria-hidden="true" /> {t("dlna.servers.searching")}
        </output>
      )}
      {searchFailed && (
        <div className="dsl-loading">
          <span className="ui-small">{t("dlna.servers.searchFailed")}</span>
          <button type="button" className="btn btn-secondary" onClick={() => void native.refetch()}>
            {t("dlna.servers.retry")}
          </button>
        </div>
      )}
      <div aria-live="polite">
        {message && !message.error && <p className="ui-small">{message.text}</p>}
      </div>
      {message?.error && (
        <div className="wz-status wz-status--error" role="alert">
          <span className="wz-icon" aria-hidden="true">
            {Icon.CircleX(22)}
          </span>
          <div className="wz-status-body">
            <span className="wz-status-text">{message.text}</span>
          </div>
        </div>
      )}
      {hiddenNote}
      {sharedHost && (
        <div className="wz-status wz-status--warning">
          <span className="wz-icon" aria-hidden="true">
            {Icon.Alert(22)}
          </span>
          <div className="wz-status-body">
            <span className="wz-status-title">{t("dlna.servers.sameHostTitle")}</span>
            <span className="wz-status-text">{t("dlna.servers.sameHostText")}</span>
          </div>
        </div>
      )}
      {removing && (
        <DlnaRemoveDialog
          deviceId={deviceId}
          serverId={removing.id}
          serverName={removing.name}
          onClose={() => setRemoving(null)}
        />
      )}
    </div>
  );
}
