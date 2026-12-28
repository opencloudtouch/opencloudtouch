import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useEnableNativeServer, useNativeServers, useSearchSettings } from "../../hooks/useDlna";
import { isApiErrorInstance } from "../../api/types";
import { busyProps } from "../../utils/busy";
import { setupPath } from "../../utils/setupPath";
import DeviceOfflineBanner from "../DeviceOfflineBanner";
import EmptyNotice from "../EmptyNotice";
import { Icon } from "../Icon";
import Loading from "../Loading";
import LoadError from "../LoadError";
import DlnaRemoveDialog from "./DlnaRemoveDialog";
import "./DlnaServerList.css";

interface Props {
  deviceId: string;
  onOpenServer: (serverId: string, name: string) => void;
  /** The server the user just came back from: its button takes the focus. */
  focusServerId?: string;
  /** Called when a link leads out of the dialog. */
  onLeave?: () => void;
}

// Stable, so it runs once when the button mounts, not on every render.
const focusOnMount = (el: HTMLButtonElement | null) => el?.focus();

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

/** Servers the user hid in the settings stay out of the list (ids differ in letter case). */
function useHiddenServerIds(): Set<string> {
  const { data = [] } = useSearchSettings();
  return new Set(data.filter((s) => s.hidden).map((s) => s.server_id.toLowerCase()));
}

/** No list at all: the speaker is offline, or the reading failed. */
function ServersError({ error, onRetry }: Readonly<{ error: Error; onRetry: () => void }>) {
  const { t } = useTranslation();
  if (isApiErrorInstance(error) && error.code === "device_unreachable") {
    return <DeviceOfflineBanner />;
  }
  return <LoadError variant="inline" message={t("dlna.servers.loadError")} onRetry={onRetry} />;
}

type ServersQuery = Pick<ReturnType<typeof useNativeServers>, "data" | "dataUpdatedAt">;

/**
 * The last full list shows at once; a newer quick list refreshes its known servers. Without a full
 * list the quick list shows until the search answers; an empty one waits.
 */
function newestList(full: ServersQuery, quick: ServersQuery) {
  if (!full.data) return quick.data?.servers.length ? quick.data : undefined;
  if (!quick.data || quick.dataUpdatedAt <= full.dataUpdatedAt) return full.data;
  const known = quick.data.servers;
  const others = full.data.servers.filter((s) => !known.some((q) => q.server_id === s.server_id));
  return { ...quick.data, servers: [...known, ...others] };
}

/** Media servers of one speaker with their live state, enable and remove. */
export default function DlnaServerList({
  deviceId,
  onOpenServer,
  focusServerId,
  onLeave,
}: Readonly<Props>) {
  const { t } = useTranslation();
  const rootRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const quick = useNativeServers(deviceId, false);
  // Both read the speaker first: in parallel the quick list answers several times slower.
  const native = useNativeServers(deviceId, true, !quick.isFetching);
  const enable = useEnableNativeServer(deviceId);
  const hiddenIds = useHiddenServerIds();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);

  const data = newestList(native, quick);
  const migrationReason = data?.migration_failed ? data.migration_reason : null;
  useEffect(() => {
    if (migrationReason) console.error("Media servers cannot be set up:", migrationReason);
  }, [migrationReason]);
  // The removed server's row goes away with the button the dialog gave the focus back to.
  const [removals, setRemovals] = useState(0);
  useEffect(() => {
    if (removals > 0) rootRef.current?.focus({ preventScroll: true });
  }, [removals]);
  const { refetch } = native;
  // The pressed button goes away with the new search, so the list takes the focus.
  const rescan = useCallback(() => {
    rootRef.current?.focus({ preventScroll: true });
    void refetch();
  }, [refetch]);
  if (!data && (native.isPending || quick.isPending)) {
    return (
      <div className="dsl-loading">
        <Loading label={t("dlna.servers.loading")} />
      </div>
    );
  }
  if (!data && native.error) {
    return <ServersError error={native.error} onRetry={() => void native.refetch()} />;
  }

  const { servers: listed = [], migration_failed = false, speaker_has_account = null } = data ?? {};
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
      <Link className="ui-link" to="/settings#st-dlna-title" onClick={onLeave}>
        {t("dlna.servers.hiddenManage")}
      </Link>
    </p>
  );
  if (servers.length === 0 && hiddenCount === 0) {
    return (
      <div ref={rootRef} className="dsl" tabIndex={-1}>
        <div className="dsl-empty">
          {searching ? (
            <Loading label={t("dlna.servers.loading")} />
          ) : (
            <EmptyNotice
              plain
              icon={Icon.Server(32)}
              text={t("dlna.servers.empty")}
              action={
                <>
                  <p className="ui-small">{t("dlna.servers.emptyText")}</p>
                  <button type="button" className="btn btn-outline" onClick={rescan}>
                    {t("dlna.servers.rescan")}
                  </button>
                </>
              }
            />
          )}
        </div>
      </div>
    );
  }

  const hosts = servers.flatMap((s) => (s.host ? [s.host] : []));
  const sharedHost = new Set(hosts).size < hosts.length;
  let lockedBy: string | undefined;
  if (noAccount) lockedBy = "dsl-no-account";
  else if (migration_failed) lockedBy = "dsl-migration-failed";

  const doEnable = async (id: string, name: string) => {
    setBusyId(id);
    setMessage(null);
    try {
      const result = await enable.mutateAsync(id);
      // Ready to use: go on where the user wanted to go, unless the list was left meanwhile.
      if (result.state === "ready" && result.discovered) {
        if (mountedRef.current) onOpenServer(id, name);
        return;
      }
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
    <div ref={rootRef} className="dsl" tabIndex={-1}>
      {migration_failed && (
        <div className="wz-status wz-status--error" role="alert" id="dsl-migration-failed">
          <span className="wz-icon" aria-hidden="true">
            {Icon.CircleX(22)}
          </span>
          <div className="wz-status-body">
            <span className="wz-status-title">{t("dlna.servers.migrationFailedTitle")}</span>
            <span className="wz-status-text">{t("dlna.servers.migrationFailedText")}</span>
          </div>
        </div>
      )}
      {noAccount && (
        <div className="wz-status wz-status--warning">
          <span className="wz-icon" aria-hidden="true">
            {Icon.Alert(22)}
          </span>
          <div className="wz-status-body">
            <output className="wz-status-body" id="dsl-no-account">
              <span className="wz-status-title">{t("dlna.servers.noAccountTitle")}</span>
              <span className="wz-status-text">{t("dlna.servers.noAccountText")}</span>
            </output>
            <Link className="ui-link dsl-setup" to={setupPath(deviceId)} onClick={onLeave}>
              {t("browse.startSetup")}
            </Link>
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
          const tone = !pending && TAG[state].tone ? ` ui-badge--${TAG[state].tone}` : "";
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
                    <span className={"dsl-state ui-badge" + tone}>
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
              {busyId === s.server_id && (
                <p className="dsl-hint ui-small">{t("dlna.servers.enablingHint")}</p>
              )}
              <div className="dsl-acts">
                {/* pending: stored for the household, setting it up here makes it live now. */}
                {(state === "not_enabled" || state === "pending") && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={migration_failed || noAccount || (!!busyId && busyId !== s.server_id)}
                    aria-describedby={lockedBy}
                    {...busyProps(busyId === s.server_id)}
                    aria-label={
                      busyId === s.server_id
                        ? undefined
                        : t("dlna.servers.enableLabel", { name: s.name })
                    }
                    onClick={() => {
                      if (busyId !== s.server_id) void doEnable(s.server_id, s.name);
                    }}
                  >
                    {busyId === s.server_id ? (
                      <>
                        <span className="spinner-small" aria-hidden="true" />
                        {t("dlna.servers.enabling")}
                      </>
                    ) : (
                      t("dlna.servers.enable")
                    )}
                  </button>
                )}
                {openable && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    aria-label={t("dlna.servers.openLabel", { name: s.name })}
                    ref={s.server_id === focusServerId ? focusOnMount : undefined}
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
        <button type="button" className="btn btn-secondary dsl-rescan" onClick={rescan}>
          {t("dlna.servers.rescan")}
        </button>
      )}
      {searching && (
        <div className="dsl-loading">
          <Loading label={t("dlna.servers.searching")} />
        </div>
      )}
      {searchFailed && (
        <div className="dsl-loading">
          <LoadError variant="inline" message={t("dlna.servers.searchFailed")} onRetry={rescan} />
        </div>
      )}
      <div aria-live="polite">
        {busyId && (
          <span className="visually-hidden">
            {t("dlna.servers.enabling")} {t("dlna.servers.enablingHint")}
          </span>
        )}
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
      {/* outside the large dialog, whose rules would stretch the small one over a phone */}
      {removing &&
        createPortal(
          <DlnaRemoveDialog
            deviceId={deviceId}
            serverId={removing.id}
            serverName={removing.name}
            onClose={(removed) => {
              setRemoving(null);
              if (removed) setRemovals((n) => n + 1);
            }}
          />,
          document.body
        )}
    </div>
  );
}
