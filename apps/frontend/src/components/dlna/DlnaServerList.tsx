import { type ReactNode, useEffect, useRef, useState } from "react";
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

type RowState = "ready" | "not_enabled" | "unavailable" | "pending" | "searching";

/** State tag per row: tone, icon and a short word; the longer explanation goes below the name. */
const STATE_TAG: Record<
  RowState,
  { tone: string; icon: (size?: number) => ReactNode; key: string; hint?: string }
> = {
  ready: { tone: "success", icon: Icon.Check, key: "ready" },
  not_enabled: { tone: "", icon: Icon.Plug, key: "notEnabled" },
  unavailable: { tone: "danger", icon: Icon.CircleX, key: "unavailable", hint: "unavailableHint" },
  pending: { tone: "warning", icon: Icon.Clock, key: "pending", hint: "pendingRestart" },
  searching: { tone: "info", icon: Icon.Search, key: "stillSearching" },
};

function StateTag({ state }: Readonly<{ state: RowState }>) {
  const { t } = useTranslation();
  const tag = STATE_TAG[state];
  return (
    <span
      className={`ui-badge ui-badge--small${tag.tone ? ` ui-badge--${tag.tone}` : ""} dsl-tag dsl-state`}
    >
      <span className="ui-badge-icon" aria-hidden="true">
        {tag.icon(14)}
      </span>
      {t(`dlna.servers.${tag.key}`)}
    </span>
  );
}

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
  const listRef = useRef<HTMLUListElement>(null);
  // Row whose set-up button had focus: once a refresh removes that button, its row's next action
  // takes the focus instead of the page body.
  const focusRowRef = useRef<string | null>(null);
  useEffect(() => {
    const id = focusRowRef.current;
    if (id === null) return;
    const row = [...(listRef.current?.children ?? [])].find(
      (li) => li instanceof HTMLElement && li.dataset.serverId === id
    );
    if (row?.querySelector("[data-enable]")) return;
    focusRowRef.current = null;
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) return;
    row?.querySelector<HTMLButtonElement>("button")?.focus();
  });
  // A retried load keeps its error box and pressed button until it answers; on success the
  // first action of the list (or of the empty state) takes the focus instead of the page body.
  const [retrying, setRetrying] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const focusAfterRetryRef = useRef(false);
  useEffect(() => {
    if (!focusAfterRetryRef.current || retrying || !rootRef.current) return;
    focusAfterRetryRef.current = false;
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) return;
    rootRef.current.querySelector<HTMLButtonElement>("button")?.focus();
  });
  const retryLoad = () => {
    if (retrying) return;
    setRetrying(true);
    focusAfterRetryRef.current = true;
    void native.refetch().finally(() => setRetrying(false));
  };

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
  if (!data && (native.error || retrying)) {
    if (isApiErrorInstance(native.error) && native.error.code === "device_unreachable") {
      return <DeviceOfflineBanner />;
    }
    return (
      <div className="wz-status wz-status--error">
        <span className="wz-icon" aria-hidden="true">
          {Icon.CircleX(22)}
        </span>
        {/* The alert stays mounted during a retry: a second failure re-inserts its text. */}
        <div className="wz-status-body">
          <span className="wz-status-title" role="alert">
            {!retrying && t("dlna.servers.loadError")}
          </span>
          {retrying && <span className="wz-status-text">{t("dlna.servers.loading")}</span>}
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          // The retry keeps its focus while it runs: aria-disabled, never disabled.
          aria-disabled={retrying || undefined}
          aria-busy={retrying || undefined}
          onClick={retryLoad}
        >
          {retrying && <span className="spinner-small" aria-hidden="true" />}
          {t("dlna.servers.retry")}
        </button>
      </div>
    );
  }
  if (!data && (native.isPending || quick.isPending)) {
    return (
      <output aria-busy="true" className="dsl-loading">
        <span className="spinner-small" aria-hidden="true" /> {t("dlna.servers.loading")}
      </output>
    );
  }

  const { servers: listed = [], migration_failed = false, migration_reason = null } = data ?? {};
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
      <div className="dsl-empty" ref={rootRef}>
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
    if (busyId !== null) return;
    focusRowRef.current = id;
    setBusyId(id);
    setMessage(null);
    try {
      const result = await enable.mutateAsync(id);
      const ok = result.state !== "unavailable";
      if (!ok) focusRowRef.current = null;
      setMessage({
        text: t(ok ? "dlna.servers.enabled" : "dlna.servers.enableUnavailable", { name }),
        error: !ok,
      });
    } catch (err) {
      focusRowRef.current = null;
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
    <div className="dsl" ref={rootRef}>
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
      <ul className="dsl-list" ref={listRef}>
        {servers.map((s) => {
          // Registered but not discovered: the speaker's state counts (decision 6), but OCT
          // cannot browse it, so it is not openable and stays removable (decision 32).
          const state = s.discovered || s.state === "ready" ? s.state : "unavailable";
          const openable = state === "ready" && s.discovered;
          // The search may still find it: removable only once the search ended without it.
          const pending = searching && !s.discovered;
          const enabling = busyId === s.server_id;
          return (
            <li
              key={s.server_id}
              className="dsl-row"
              data-state={pending ? "searching" : state}
              data-server-id={s.server_id}
            >
              <div className="dsl-id">
                <span className="dsl-name">{s.name}</span>
                {s.host && <span className="dsl-host ui-mono ui-small">{s.host}</span>}
                {!pending && STATE_TAG[state].hint && (
                  <span className="dsl-hint ui-small">
                    {t(`dlna.servers.${STATE_TAG[state].hint}`)}
                  </span>
                )}
              </div>
              <StateTag state={pending ? "searching" : state} />
              {/* pending: stored for the household, setting it up here makes it live now. */}
              {(state === "not_enabled" || state === "pending") && (
                <button
                  type="button"
                  // Row actions are secondary: one primary per view (DESIGN_RULES §2).
                  className="btn btn-secondary btn-sm"
                  data-enable=""
                  disabled={migration_failed}
                  // The running set-up keeps its focus: aria-disabled, never disabled.
                  aria-disabled={busyId !== null || undefined}
                  aria-busy={enabling || undefined}
                  aria-label={t(
                    enabling ? "dlna.servers.enablingLabel" : "dlna.servers.enableLabel",
                    { name: s.name }
                  )}
                  onClick={busyId === null ? () => void doEnable(s.server_id, s.name) : undefined}
                >
                  {enabling && <span className="spinner-small" aria-hidden="true" />}
                  {t(enabling ? "dlna.servers.enabling" : "dlna.servers.enable")}
                </button>
              )}
              {openable && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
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
                  className="btn btn-danger-outline btn-sm"
                  aria-label={t("dlna.servers.removeLabel", { name: s.name })}
                  onClick={() => setRemoving({ id: s.server_id, name: s.name })}
                >
                  {t("dlna.servers.remove")}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {searching && (
        <output aria-live="polite" className="dsl-loading">
          <span className="spinner-small" aria-hidden="true" /> {t("dlna.servers.searching")}
        </output>
      )}
      {/* A retried search keeps its pressed button (busy) until the search answers. */}
      {(searchFailed || retrying) && (
        <div className="dsl-loading">
          {!retrying && <span className="ui-small">{t("dlna.servers.searchFailed")}</span>}
          <button
            type="button"
            className="btn btn-secondary"
            aria-disabled={retrying || undefined}
            aria-busy={retrying || undefined}
            onClick={retryLoad}
          >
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
