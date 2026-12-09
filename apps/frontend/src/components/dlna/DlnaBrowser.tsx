import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Icon } from "../Icon";
import { isApiErrorInstance } from "../../api/types";
import type { DlnaItem } from "../../api/dlna";
import { formatDay } from "../../utils/formatDay";
import {
  useDlnaFolder,
  useDlnaNoSearch,
  useDlnaObjectPath,
  useDlnaSearch,
} from "../../hooks/useDlna";
import AlbumViewButton from "./AlbumViewButton";
import { isUnsupportedFlac } from "./unsupportedFlac";
import "./DlnaBrowser.css";

interface Props {
  serverId: string;
  serverName: string;
  startObjectId?: string;
  /** Row that gets keyboard focus and is centred on arrival (the saved object when editing). */
  focusObjectId?: string;
  /** index: the item's 0-based position in the folder; absent for the open folder itself. */
  onSelect: (item: DlnaItem, parentId: string, index?: number) => void;
  /** Play mode's "Save as preset" next to each play button; same arguments as onSelect. */
  onSaveAs?: (item: DlnaItem, parentId: string, index?: number) => void;
  onPathChange?: (objectId: string) => void;
  /** Disables the select buttons while the parent saves a selection. */
  busy?: boolean;
  /** Shows the server icon as the first crumb; it leads back to all media servers. */
  onAllServers?: () => void;
  /** Head slot of the dialog the navigation renders into; null = slot not mounted yet (render none),
   * undefined = no slot (the navigation heads the browser). */
  navTarget?: HTMLElement | null;
  /** Play mode: the select buttons play at once ("Abspielen"). */
  playMode?: boolean;
  /** Row of the running play start or of the item the speaker plays. */
  playMark?: PlayMark;
}

export interface PlayMark {
  id: string;
  state: "starting" | "now" | "failed";
}

/** Badge of the row the speaker plays ("now") or could not play ("failed"); none otherwise. */
export function PlayingBadge({ state }: Readonly<{ state?: PlayMark["state"] }>) {
  const { t } = useTranslation();
  if (state !== "now" && state !== "failed") return null;
  const failed = state === "failed";
  return (
    <span className={`ui-badge ui-badge--${failed ? "danger" : "success"} ui-badge--small`}>
      <span className="ui-badge-icon" aria-hidden="true">
        {failed ? Icon.Alert(14) : Icon.Play(14)}
      </span>
      {t(failed ? "browse.failedBadge" : "browse.playing")}
    </span>
  );
}

interface Crumb {
  object_id: string;
  title: string;
}

const ERROR_KEY: Record<string, string> = {
  dlna_server_not_found: "serverNotFound",
  dlna_server_timeout: "serverTimeout",
};

const SCOPES = ["folder", "library"] as const;
// Search answers that make the field a folder filter: no search, or one too slow or broken to
// retry (a Gerbera with MySQL answers folder searches with UPnP 701 and the library in ~20 s).
const NO_SEARCH_CODES = new Set([
  "dlna_search_unsupported",
  "dlna_object_not_found",
  "dlna_server_timeout",
  "dlna_upstream_error",
]);
const SEARCH_DELAY_MS = 300;
const SEARCH_MIN_LENGTH = 2;
/** Text key of each stored reason the library search is off; others read as a runtime failure. */
const OFF_KEYS: Readonly<Record<string, string>> = {
  userOff: "user",
  autoSlow: "autoSlow",
  autoError: "autoError",
};

function Cover({ url }: Readonly<{ url?: string | null }>) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) return <span className="dlb-cover dlb-cover--icon">{Icon.Music(20)}</span>;
  return (
    <img className="dlb-cover" src={url} alt="" loading="lazy" onError={() => setFailed(true)} />
  );
}

/** Folder-by-folder browser of one media server; the parent decides what "select" means. */
export default function DlnaBrowser({
  serverId,
  serverName,
  startObjectId,
  focusObjectId,
  onSelect,
  onSaveAs,
  onPathChange,
  busy = false,
  onAllServers,
  navTarget,
  playMode = false,
  playMark,
}: Readonly<Props>) {
  const { t, i18n } = useTranslation();
  // A running play start locks every action; the started row shows its progress.
  const locked = busy || playMark?.state === "starting";
  const rowPlay = (id: string) => (playMark?.id === id ? playMark.state : undefined);
  /** The action of one row: select (preset mode) or play at once. */
  const action = (
    id: string,
    title: string,
    args: Parameters<Props["onSelect"]>,
    ref?: (el: HTMLButtonElement | null) => void,
    folderEntry = false
  ) => {
    if (!playMode) {
      return (
        <button
          type="button"
          className="btn btn-secondary dlb-select"
          aria-label={t(
            folderEntry ? "dlna.browser.selectFolderLabel" : "dlna.browser.selectLabel",
            { title }
          )}
          ref={ref}
          disabled={busy}
          onClick={() => onSelect(...args)}
        >
          {Icon.Check(18)}
          <span className="dlb-select-lbl">{t("dlna.browser.select")}</span>
        </button>
      );
    }
    const starting = rowPlay(id) === "starting";
    return (
      <span className="dlb-acts">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          aria-label={t(folderEntry ? "browse.playFolderLabel" : "browse.playLabel", { title })}
          aria-busy={starting || undefined}
          // The started button stays focusable (aria-disabled): the focus remains on it.
          aria-disabled={starting || undefined}
          ref={ref}
          disabled={locked && !starting}
          onClick={starting ? undefined : () => onSelect(...args)}
        >
          {starting ? <span className="spinner-small" aria-hidden="true" /> : Icon.Play(18)}
          <span className="dlb-lbl">{t(folderEntry ? "browse.playFolder" : "browse.play")}</span>
        </button>
        {onSaveAs && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            aria-label={t("browse.saveLabel", { title })}
            disabled={locked}
            onClick={() => onSaveAs(...args)}
          >
            {Icon.Save(18)}
            <span className="dlb-lbl">{t("browse.saveAsPreset")}</span>
          </button>
        )}
      </span>
    );
  };
  const badge = (id: string) => {
    const state = rowPlay(id);
    return state === "now" || state === "failed" ? (
      <small className="dlb-line">
        <PlayingBadge state={state} />
      </small>
    ) : null;
  };
  // Opens at startObjectId (editing a saved preset), else at the root.
  const [start, setStart] = useState(startObjectId ?? "0");
  // null = the start folder's ancestors are still being resolved
  const [stack, setStack] = useState<Crumb[] | null>(start === "0" ? [] : null);
  const [notice, setNotice] = useState(false);
  // A pending album lookup is the latest action: the folder's loading state hides meanwhile.
  const [albumBusy, setAlbumBusy] = useState(false);
  const [albumError, setAlbumError] = useState<unknown>(null);
  // The saved object on arrival, after going up the folder the user came from.
  const [focusId, setFocusId] = useState(focusObjectId);
  const startPath = useDlnaObjectPath(serverId, stack === null ? start : undefined);
  // The API path lists the ancestors only; the start folder itself is the last crumb.
  const path =
    stack ??
    (startPath.data
      ? [
          ...startPath.data.path,
          { object_id: startPath.data.object_id, title: startPath.data.title },
        ]
      : []);
  // The start folder is browsed while its ancestors resolve: the root never shows in between.
  const objectId = stack ? (stack.at(-1)?.object_id ?? "0") : start;
  const folder = useDlnaFolder(serverId, objectId);
  // The previous folder stays visible but inert until the new one answers.
  const stale = folder.isPlaceholderData;
  const [filter, setFilter] = useState("");
  const [scope, setScope] = useState<(typeof SCOPES)[number]>("folder");
  // Learnt from a failed search (NO_SEARCH_CODES): the field then only filters the open folder.
  const { noSearch, status, markNoSearch } = useDlnaNoSearch(serverId);
  const [failed, setFailed] = useState(false);
  const unsupported = noSearch || failed;
  // A server without any search has no scope group; one with its search off keeps it, disabled.
  const cannotSearch = status?.state === "unsupported";
  const noteId = useId();
  const term = filter.trim();
  // Only the whole library is searched on the server; "this folder" filters the loaded folder.
  const filtering = unsupported || scope === "folder";
  const searchMode = !filtering && term !== "";
  // The term the search runs with: set once typing pauses, "" below the minimum length.
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (unsupported) return;
    const timer = window.setTimeout(
      () => setQuery(term.length >= SEARCH_MIN_LENGTH ? term : ""),
      term ? SEARCH_DELAY_MS : 0
    );
    return () => window.clearTimeout(timer);
  }, [term, unsupported]);
  // A superseded search is aborted by the query's signal when its key changes.
  const search = useDlnaSearch(serverId, searchMode ? query : "");
  const searchCode = isApiErrorInstance(search.error) ? search.error.code : undefined;
  if (searchCode && NO_SEARCH_CODES.has(searchCode) && !failed) setFailed(true);
  useEffect(() => {
    if (failed) markNoSearch();
  }, [failed, markNoSearch]);
  // Below the minimum length the last results hide.
  const tooShort = searchMode && term.length < SEARCH_MIN_LENGTH;
  // The search answers one page: paging belongs to the folder only.
  const hasNextPage = !searchMode && folder.hasNextPage && !stale;
  const { isFetchingNextPage, fetchNextPage } = folder;
  // A failed next page stops the auto-load: the button below retries it on demand.
  const pageFailed = !searchMode && folder.isFetchNextPageError;
  const [filterFolder, setFilterFolder] = useState(objectId);
  // Cleared once the next folder shows: the dimmed previous list keeps its filter meanwhile.
  if (!stale && filterFolder !== objectId) {
    setFilterFolder(objectId);
    setFilter("");
  }
  const needle = filtering ? term.toLowerCase() : "";
  // The filter covers the whole folder: every remaining page loads; a failed one stops it.
  // The page count re-runs it per page: a fast page can skip the isFetchingNextPage render.
  const pageCount = folder.data?.pages.length;
  // A saved object beyond the first page: page on until its row exists, so it can take focus.
  const seekFocus =
    !!focusId &&
    !searchMode &&
    !folder.data?.pages.some((p) => p.items.some((i) => i.id === focusId));
  useEffect(() => {
    if ((needle || seekFocus) && hasNextPage && !isFetchingNextPage && !pageFailed) {
      void fetchNextPage();
    }
  }, [needle, seekFocus, hasNextPage, isFetchingNextPage, pageFailed, fetchNextPage, pageCount]);
  const sentinelRef = useRef<HTMLDivElement>(null);
  // Old browsers and jsdom lack the observer: they keep the "Load more" button.
  const canObserve = typeof IntersectionObserver !== "undefined";
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !canObserve || !hasNextPage || isFetchingNextPage || pageFailed) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void fetchNextPage();
      },
      { rootMargin: "200px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [canObserve, hasNextPage, isFetchingNextPage, pageFailed, fetchNextPage]);

  const rootRef = useRef<HTMLDivElement>(null);
  const filterInputRef = useRef<HTMLInputElement>(null);
  // Going down starts the next folder at the top, once its first page replaces the dimmed list.
  const toTopRef = useRef(false);
  useLayoutEffect(() => {
    if (stale || !folder.data || !toTopRef.current) return;
    toTopRef.current = false;
    let el = rootRef.current?.parentElement;
    while (el && !/auto|scroll/.test(getComputedStyle(el).overflowY)) el = el.parentElement;
    if (el) el.scrollTop = 0;
  }, [stale, folder.data]);

  // Going up focuses the folder the way back started from; going down focuses nothing.
  const go = (next: Crumb[]) => {
    const back = path[next.length]?.object_id;
    setStack(next);
    setNotice(false);
    setAlbumError(null);
    setFocusId(back);
    toTopRef.current = !back;
    onPathChange?.(next.at(-1)?.object_id ?? "0");
  };

  // A folder with an unknown breadcrumb (the album view): its ancestors are resolved.
  const openFolder = (id: string) => {
    setStart(id);
    setStack(null);
    setNotice(false);
    setAlbumError(null);
    setFocusId(undefined);
    toTopRef.current = true;
    onPathChange?.(id);
  };

  // Stable, so it runs once when the row mounts, not on every render.
  const focusRow = useCallback((el: HTMLButtonElement | null) => {
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: "center" });
  }, []);

  const code = isApiErrorInstance(folder.error) ? folder.error.code : undefined;
  const errorText = (c: string | undefined, fallback: string) =>
    t(c && ERROR_KEY[c] ? `dlna.browser.${ERROR_KEY[c]}` : fallback);
  const pathGone =
    isApiErrorInstance(startPath.error) && startPath.error.code === "dlna_object_not_found";
  const gone = pathGone || (code === "dlna_object_not_found" && objectId !== "0");
  useEffect(() => {
    if (!gone) return;
    setStack([]);
    setNotice(true);
    onPathChange?.("0");
  }, [gone, onPathChange]);

  // A library change between pages can repeat an item; the id keeps it once.
  const items = new Map<string, DlnaItem>();
  for (const page of folder.data?.pages ?? []) for (const it of page.items) items.set(it.id, it);
  const list = [...items.values()];
  const shown = needle
    ? list.filter((it) => [it.title, it.artist].some((v) => v?.toLowerCase().includes(needle)))
    : list;
  const found = search.data?.items ?? [];
  const searching = search.isFetching;
  // What the search's live region announces: too short, searching, no hits or the hit count.
  const searchStatus = () => {
    if (tooShort) return <span className="dlb-empty">{t("dlna.search.minLength")}</span>;
    if (searching) {
      return (
        <span className="dlb-loading">
          <span className="spinner-small" aria-hidden="true" /> {t("dlna.search.searching")}
        </span>
      );
    }
    if (search.data && found.length === 0) {
      return <span className="dlb-empty">{t("dlna.search.noResults")}</span>;
    }
    return (
      found.length > 0 && (
        <span className="visually-hidden">{t("dlna.search.results", { count: found.length })}</span>
      )
    );
  };

  const crumbs = [{ object_id: "0", title: serverName }, ...path];
  // A folder with tracks can be saved itself, without going back up to its parent.
  const current = path.at(-1);
  const wholeFolder =
    current && current.object_id === objectId && !stale && !needle
      ? list.find((it) => !it.is_container)
      : undefined;
  // Why the library search is off: the stored state, or "runtime" for a search that just failed.
  const offReason = () => {
    const state = status && !status.enabled ? status.state : "runtime";
    const key = OFF_KEYS[state] ?? "runtime";
    return t(`dlna.search.off.${key}`, {
      seconds: status?.timeout_seconds,
      date: formatDay(status?.failed_at ?? status?.probed_at, i18n.language),
    });
  };
  const contentsId = useId();
  const scopeId = useId();
  const allServers = onAllServers && t("dlna.pane.allServers");
  // One row: up, the path (never wraps), the album view. Narrow screens hide the middle crumbs.
  const nav = (
    <nav className="rs-nav" aria-label={t("dlna.browser.breadcrumb")}>
      {path.length > 0 && (
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          aria-label={t("dlna.browser.up")}
          onClick={() => go(path.slice(0, -1))}
        >
          {Icon.ArrowLeft(18)}
        </button>
      )}
      <div className="dlb-crumbs">
        {allServers && (
          <button
            type="button"
            className="dlb-crumb dlb-crumb--root"
            aria-label={allServers}
            title={allServers}
            onClick={onAllServers}
          >
            {Icon.Server(18)}
          </button>
        )}
        {crumbs.map((c, i) => {
          const mid = i < crumbs.length - 2 ? " rs-mid" : "";
          return (
            <Fragment
              key={crumbs
                .slice(0, i + 1)
                .map((x) => x.object_id)
                .join("/")}
            >
              {(i > 0 || allServers) && (
                <span className={`dlb-sep${mid}`} aria-hidden="true">
                  {Icon.ChevronRight(14)}
                </span>
              )}
              {i === crumbs.length - 1 ? (
                <span
                  className="dlb-crumb dlb-crumb--current"
                  aria-current="location"
                  title={c.title}
                >
                  {c.title}
                </span>
              ) : (
                <button
                  type="button"
                  className={`dlb-crumb${mid}`}
                  title={c.title}
                  onClick={() => go(path.slice(0, i))}
                >
                  {c.title}
                </button>
              )}
            </Fragment>
          );
        })}
      </div>
      <AlbumViewButton
        serverId={serverId}
        onOpen={openFolder}
        folderId={objectId}
        onBusyChange={setAlbumBusy}
        onError={setAlbumError}
      />
    </nav>
  );
  return (
    <div className="dlb" ref={rootRef}>
      {navTarget ? createPortal(nav, navTarget) : navTarget === undefined && nav}
      {albumError != null && (
        <p className="ui-small" role="alert">
          {errorText(
            isApiErrorInstance(albumError) ? albumError.code : undefined,
            "dlna.browser.error"
          )}
        </p>
      )}
      {list.length > 0 && (
        <div className="dlb-filter">
          <div className="ls-field">
            <input
              ref={filterInputRef}
              type="search"
              className="ui-input"
              placeholder={t(filtering ? "dlna.browser.filterLabel" : "dlna.search.label")}
              aria-label={t(filtering ? "dlna.browser.filterLabel" : "dlna.search.label")}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            {filter !== "" && (
              <button
                type="button"
                className="ls-clear"
                aria-label={t("dlna.search.clear")}
                onClick={() => {
                  setFilter("");
                  filterInputRef.current?.focus();
                }}
              >
                <span className="ls-clear-dot">{Icon.X(18)}</span>
              </button>
            )}
          </div>
          {!cannotSearch && (
            <div className="rs-sub">
              <span id={scopeId} className="rs-sub-label">
                {t("dlna.search.scopeLabel")}
              </span>
              <fieldset className="rs-sub-seg" aria-labelledby={scopeId}>
                {SCOPES.map((s) => {
                  // Stays focusable and read out (aria-disabled, not disabled); the click does nothing.
                  const off = unsupported && s === "library";
                  return (
                    <button
                      key={s}
                      type="button"
                      aria-pressed={unsupported ? s === "folder" : scope === s}
                      aria-disabled={off || undefined}
                      aria-describedby={off ? noteId : undefined}
                      onClick={off ? undefined : () => setScope(s)}
                    >
                      {off && Icon.Ban(16)}
                      {t(`dlna.search.scope.${s}`)}
                    </button>
                  );
                })}
              </fieldset>
            </div>
          )}
        </div>
      )}
      {list.length > 0 && unsupported && (
        <div className={`ls-note${cannotSearch ? " ls-note--plain" : ""}`} id={noteId} role="note">
          {Icon.Info(20)}
          <p className="ls-note-t">
            {t(cannotSearch ? "dlna.search.unsupportedTitle" : "dlna.search.off.title")}
          </p>
          <p className="ls-note-d">{cannotSearch ? t("dlna.search.unsupported") : offReason()}</p>
          {!cannotSearch && (
            <a className="ls-note-link" href={`/settings#st-dlna-${encodeURIComponent(serverId)}`}>
              {t("dlna.search.off.link")}
            </a>
          )}
        </div>
      )}
      {notice && (
        <output className="wz-status wz-status--warning">
          <span className="wz-icon" aria-hidden="true">
            {Icon.Info(18)}
          </span>
          <span className="wz-status-body">
            <span className="wz-status-text">{t("dlna.browser.objectGone")}</span>
          </span>
        </output>
      )}
      {searchMode ? (
        <>
          <output>{searchStatus()}</output>
          {!tooShort && search.isError && !search.data && !unsupported && (
            <div className="wz-status wz-status--error" role="alert">
              <div className="wz-status-body">
                <span className="wz-status-title">
                  {errorText(searchCode, "dlna.search.error")}
                </span>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void search.refetch()}
              >
                {t("dlna.browser.retry")}
              </button>
            </div>
          )}
          {!tooShort && found.length > 0 && (
            <ul
              className={`dlb-list${search.isPlaceholderData ? " dlb-list--stale" : ""}`}
              inert={search.isPlaceholderData}
            >
              {found.map((item) => {
                // The response names no parent folder: artist and album place the result.
                const where = [item.artist, item.album].filter(Boolean).join(" · ");
                return (
                  <li key={item.id} className="dlb-row" data-play={rowPlay(item.id)}>
                    <Cover url={item.album_art_url} />
                    <span className="dlb-title">
                      <span className="dlb-line">
                        {item.is_container && Icon.Folder(18)} {item.title}
                      </span>
                      {badge(item.id)}
                      {where && <small className="dlb-line dlb-artist">{where}</small>}
                      {isUnsupportedFlac(item) && (
                        <small className="dlb-line dlb-artist">
                          {t("dlna.browser.unplayable")}
                        </small>
                      )}
                    </span>
                    {action(item.id, item.title, [item, item.parent_id])}
                  </li>
                );
              })}
            </ul>
          )}
          {!tooShort && search.data?.more_hits && (
            <p className="ui-small">{t("dlna.search.moreHits")}</p>
          )}
          {!tooShort && search.data?.partial && (
            <p className="ui-small">{t("dlna.search.partial")}</p>
          )}
        </>
      ) : (
        <>
          {(folder.isLoading || startPath.isLoading) && !albumBusy && (
            <output className="dlb-loading" aria-busy="true">
              <span className="spinner-small" aria-hidden="true" /> {t("dlna.browser.loading")}
            </output>
          )}
          {folder.isError && !folder.data && !gone && (
            <div className="wz-status wz-status--error" role="alert">
              <div className="wz-status-body">
                <span className="wz-status-title">
                  {t(`dlna.browser.${(code && ERROR_KEY[code]) || "error"}`)}
                </span>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void folder.refetch()}
              >
                {t("dlna.browser.retry")}
              </button>
            </div>
          )}
          {folder.data && list.length === 0 && (
            <p className="dlb-empty">{t("dlna.browser.empty")}</p>
          )}
          {current && wholeFolder && (
            <div className="dlb-row dlb-row--folder" data-play={rowPlay(current.object_id)}>
              <Cover url={wholeFolder.album_art_url} />
              <span className="dlb-title">
                <span className="dlb-line">{current.title}</span>
                <small className="dlb-line dlb-artist">
                  {t(playMode ? "dlna.browser.wholeFolderPlay" : "dlna.browser.wholeFolder")}
                </small>
                {badge(current.object_id)}
              </span>
              {action(
                current.object_id,
                current.title,
                [
                  {
                    id: current.object_id,
                    parent_id: path.at(-2)?.object_id ?? "0",
                    title: current.title,
                    is_container: true,
                    album_art_url: wholeFolder.album_art_url,
                  },
                  path.at(-2)?.object_id ?? "0",
                ],
                undefined,
                true
              )}
            </div>
          )}
          {current && wholeFolder && (
            <span id={contentsId} className="dlb-section">
              {t("dlna.browser.folderContents")}
            </span>
          )}
          {list.length > 0 && shown.length === 0 && (!hasNextPage || pageFailed) && (
            <output className="dlb-empty">{t("dlna.browser.noMatches")}</output>
          )}
          {stale && !albumBusy && (
            <output className="dlb-loading" aria-live="polite">
              <span className="spinner-small" aria-hidden="true" /> {t("dlna.browser.loading")}
            </output>
          )}
          {shown.length > 0 && (
            <ul
              className={`dlb-list${stale ? " dlb-list--stale" : ""}`}
              inert={stale}
              aria-labelledby={wholeFolder ? contentsId : undefined}
            >
              {shown.map((item) => (
                <li key={item.id} className="dlb-row" data-play={rowPlay(item.id)}>
                  <Cover url={item.album_art_url} />
                  {item.is_container ? (
                    <button
                      type="button"
                      className="btn btn-ghost dlb-title"
                      aria-label={t("dlna.browser.openLabel", { title: item.title })}
                      onClick={() => go([...path, { object_id: item.id, title: item.title }])}
                    >
                      {Icon.Folder(18)} {item.title}
                    </button>
                  ) : (
                    <span className="dlb-title">
                      <span className="dlb-line">{item.title}</span>
                      {badge(item.id)}
                      {item.artist && <small className="dlb-line dlb-artist">{item.artist}</small>}
                      {isUnsupportedFlac(item) && (
                        <small className="dlb-line dlb-artist">
                          {t("dlna.browser.unplayable")}
                        </small>
                      )}
                    </span>
                  )}
                  {action(
                    item.id,
                    item.title,
                    [item, objectId, list.indexOf(item)],
                    item.id === focusId ? focusRow : undefined
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {isFetchingNextPage && (
        <output className="dlb-loading" aria-live="polite">
          <span className="spinner-small" aria-hidden="true" /> {t("dlna.browser.loading")}
        </output>
      )}
      {pageFailed && (
        <p className="ui-small" role="alert">
          {errorText(code, "dlna.browser.error")}
        </p>
      )}
      {hasNextPage &&
        (canObserve && !pageFailed ? (
          <div ref={sentinelRef} aria-hidden="true" />
        ) : (
          <button
            type="button"
            className="btn btn-secondary"
            disabled={isFetchingNextPage}
            onClick={() => void fetchNextPage()}
          >
            {t("dlna.browser.loadMore")}
          </button>
        ))}
    </div>
  );
}
