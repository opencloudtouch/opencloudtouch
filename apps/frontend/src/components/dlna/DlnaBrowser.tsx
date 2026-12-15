import {
  Fragment,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { TFunction } from "i18next";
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
  /** Locks the select buttons (aria-disabled, they keep focus) while the parent checks a selection. */
  busy?: boolean;
  /** Row whose selection the parent checks: its pressed button shows the progress. */
  checking?: Checking;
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

export interface Checking {
  id: string;
  /** Play mode: the check started from "Save as preset", not from "Play". */
  saveAs?: boolean;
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

type FolderQuery = ReturnType<typeof useDlnaFolder>;
type SearchStatus = ReturnType<typeof useDlnaNoSearch>["status"];
type SelectArgs = Parameters<Props["onSelect"]>;

/** What every row's action needs: the mode, the lock and the parent's handlers. */
interface RowCtx {
  playMode: boolean;
  busy: boolean;
  locked: boolean;
  checking?: Checking;
  rowPlay: (id: string) => PlayMark["state"] | undefined;
  onSelect: Props["onSelect"];
  onSaveAs?: NonNullable<Props["onSaveAs"]>;
}

interface ActionProps {
  ctx: RowCtx;
  id: string;
  title: string;
  args: SelectArgs;
  rowRef?: (el: HTMLButtonElement | null) => void;
  folderEntry?: boolean;
}

function errorCode(error: unknown): string | undefined {
  return isApiErrorInstance(error) ? error.code : undefined;
}

function errorText(t: TFunction, c: string | undefined, fallback: string) {
  const key = c && ERROR_KEY[c];
  return key ? t(`dlna.browser.${key}`) : t(fallback);
}

/** Select button of preset mode. */
function SelectAction({ ctx, id, title, args, rowRef, folderEntry }: Readonly<ActionProps>) {
  const { t } = useTranslation();
  const checking = ctx.checking?.id === id;
  const label = folderEntry ? "dlna.browser.selectFolderLabel" : "dlna.browser.selectLabel";
  return (
    <button
      type="button"
      className="btn btn-secondary dlb-select"
      aria-label={t(checking ? "dlna.browser.checkingLabel" : label, { title })}
      ref={rowRef}
      // Busy keeps the focus where it is: aria-disabled, never disabled; presses do nothing.
      aria-disabled={ctx.busy || undefined}
      aria-busy={checking || undefined}
      onClick={ctx.busy ? undefined : () => ctx.onSelect(...args)}
    >
      {checking ? <span className="spinner-small" aria-hidden="true" /> : Icon.Check(18)}
      <span className="dlb-select-lbl">
        {t(checking ? "dlna.browser.checking" : "dlna.browser.select")}
      </span>
    </button>
  );
}

/** Play button (and "Save as preset") of play mode. */
function PlayActions({ ctx, id, title, args, rowRef, folderEntry }: Readonly<ActionProps>) {
  const { t } = useTranslation();
  const { locked, onSelect, onSaveAs } = ctx;
  const starting = ctx.rowPlay(id) === "starting";
  const check = ctx.checking?.id === id ? ctx.checking : undefined;
  const playBusy = starting || (!!check && !check.saveAs);
  const saveBusy = !!check?.saveAs;
  const playLabel = folderEntry ? "browse.playFolderLabel" : "browse.playLabel";
  // Only a play start disables natively; the parent's check locks with aria-disabled alone.
  const startLock = locked && !ctx.busy;
  return (
    <span className="dlb-acts">
      {/* Locked buttons stay focusable (aria-disabled): the focus remains on the pressed one. */}
      <button
        type="button"
        // Row actions are secondary: the view keeps a single primary action (DESIGN_RULES §2).
        className="btn btn-secondary btn-sm"
        aria-label={t(check && !check.saveAs ? "dlna.browser.checkingLabel" : playLabel, {
          title,
        })}
        aria-busy={playBusy || undefined}
        aria-disabled={locked || undefined}
        ref={rowRef}
        // A running play start disables the other rows; the started one and a check keep focus.
        disabled={startLock && !starting}
        onClick={locked ? undefined : () => onSelect(...args)}
      >
        {playBusy ? <span className="spinner-small" aria-hidden="true" /> : Icon.Play(18)}
        <span className="dlb-lbl">
          {check && !check.saveAs
            ? t("dlna.browser.checking")
            : t(folderEntry ? "browse.playFolder" : "browse.play")}
        </span>
      </button>
      {onSaveAs && (
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          aria-label={t(saveBusy ? "dlna.browser.checkingLabel" : "browse.saveLabel", { title })}
          aria-busy={saveBusy || undefined}
          aria-disabled={locked || undefined}
          disabled={startLock}
          onClick={locked ? undefined : () => onSaveAs(...args)}
        >
          {saveBusy ? <span className="spinner-small" aria-hidden="true" /> : Icon.Save(18)}
          <span className="dlb-lbl">
            {t(saveBusy ? "dlna.browser.checking" : "browse.saveAsPreset")}
          </span>
        </button>
      )}
    </span>
  );
}

/** The action of one row: select (preset mode) or play at once. */
function RowAction(props: Readonly<ActionProps>) {
  return props.ctx.playMode ? <PlayActions {...props} /> : <SelectAction {...props} />;
}

function RowBadge({ ctx, id }: Readonly<{ ctx: RowCtx; id: string }>) {
  const state = ctx.rowPlay(id);
  if (state !== "now" && state !== "failed") return null;
  return (
    <small className="dlb-line">
      <PlayingBadge state={state} />
    </small>
  );
}

function Unplayable({ item }: Readonly<{ item: DlnaItem }>) {
  const { t } = useTranslation();
  if (!isUnsupportedFlac(item)) return null;
  return <small className="dlb-line dlb-artist">{t("dlna.browser.unplayable")}</small>;
}

/** Visible progress of the next page; the browser's status region announces it. */
function LoadingMore() {
  const { t } = useTranslation();
  return (
    <div className="dlb-loading">
      <span className="spinner-small" aria-hidden="true" /> {t("dlna.browser.loading")}
    </div>
  );
}

interface StatusProps {
  /** The folder is loading (first page, a step to another folder, a resolving breadcrumb). */
  loading: boolean;
  /** What the region announces once the folder shows; empty for nothing. */
  text: string;
}

/**
 * The browser's one live region, mounted with it and never busy: the folder loading (visible),
 * then the open folder, its entry and page counts, or the filter's match count (hidden text).
 */
function BrowserStatus({ loading, text }: Readonly<StatusProps>) {
  const { t } = useTranslation();
  return (
    <output className="dlb-status" aria-live="polite">
      {loading ? (
        <span className="dlb-loading">
          <span className="spinner-small" aria-hidden="true" /> {t("dlna.browser.loading")}
        </span>
      ) : (
        text && <span className="visually-hidden">{text}</span>
      )}
    </output>
  );
}

interface StatusTextArgs {
  title: string;
  count: number;
  pages: number;
  hasNextPage: boolean;
  pageFailed: boolean;
  fetchingNextPage: boolean;
  needle: string;
  matches: number;
}

/** Announcement of a shown folder: the filter's matches, or the folder with its counts. */
function folderStatusText(t: TFunction, a: StatusTextArgs): string {
  // The filter loads every page first: the count is announced once it is final.
  const pagesPending = a.fetchingNextPage || (a.hasNextPage && !a.pageFailed);
  if (a.needle && a.count > 0) {
    return pagesPending
      ? t("dlna.browser.status.loadingMore")
      : t("dlna.browser.status.matches", { count: a.matches });
  }
  if (a.fetchingNextPage) return t("dlna.browser.status.loadingMore");
  const folder = t("dlna.browser.status.folder", { title: a.title, count: a.count });
  let pages = "";
  if (a.hasNextPage) pages = t("dlna.browser.status.pagesMore", { pages: a.pages });
  else if (a.pages > 1) pages = t("dlna.browser.status.pagesAll", { pages: a.pages });
  return [folder, pages].filter(Boolean).join(" ");
}

function RetryAlert({ title, onRetry }: Readonly<{ title: string; onRetry: () => void }>) {
  const { t } = useTranslation();
  return (
    <div className="wz-status wz-status--error" role="alert">
      <div className="wz-status-body">
        <span className="wz-status-title">{title}</span>
      </div>
      <button type="button" className="btn btn-secondary" onClick={onRetry}>
        {t("dlna.browser.retry")}
      </button>
    </div>
  );
}

/** One row of a search result. */
function SearchRow({ item, ctx }: Readonly<{ item: DlnaItem; ctx: RowCtx }>) {
  // The response names no parent folder: artist and album place the result.
  const where = [item.artist, item.album].filter(Boolean).join(" · ");
  return (
    <li className="dlb-row" data-play={ctx.rowPlay(item.id)}>
      <Cover url={item.album_art_url} />
      <span className="dlb-title">
        <span className="dlb-line">
          {item.is_container && Icon.Folder(18)} {item.title}
        </span>
        <RowBadge ctx={ctx} id={item.id} />
        {where && <small className="dlb-line dlb-artist">{where}</small>}
        <Unplayable item={item} />
      </span>
      <RowAction ctx={ctx} id={item.id} title={item.title} args={[item, item.parent_id]} />
    </li>
  );
}

interface FolderRowProps {
  item: DlnaItem;
  ctx: RowCtx;
  objectId: string;
  index: number;
  focused: boolean;
  /** Going up: a focused folder row focuses its open control, not its play or select action. */
  focusOpen: boolean;
  go: () => void;
}

// Stable, so it runs once when the row mounts, not on every render.
function focusRow(el: HTMLButtonElement | null) {
  el?.focus({ preventScroll: true });
  el?.scrollIntoView({ block: "center" });
}

/** One row of the open folder: a folder to open or an item to select. */
function FolderRow({
  item,
  ctx,
  objectId,
  index,
  focused,
  focusOpen,
  go,
}: Readonly<FolderRowProps>) {
  const { t } = useTranslation();
  const onOpen = focused && focusOpen && item.is_container;
  return (
    <li className="dlb-row" data-play={ctx.rowPlay(item.id)}>
      <Cover url={item.album_art_url} />
      {item.is_container ? (
        <button
          type="button"
          className="btn btn-ghost dlb-title"
          aria-label={t("dlna.browser.openLabel", { title: item.title })}
          ref={onOpen ? focusRow : undefined}
          onClick={go}
        >
          {Icon.Folder(18)} {item.title}
        </button>
      ) : (
        <span className="dlb-title">
          <span className="dlb-line">{item.title}</span>
          <RowBadge ctx={ctx} id={item.id} />
          {item.artist && <small className="dlb-line dlb-artist">{item.artist}</small>}
          <Unplayable item={item} />
        </span>
      )}
      <RowAction
        ctx={ctx}
        id={item.id}
        title={item.title}
        args={[item, objectId, index]}
        rowRef={focused && !onOpen ? focusRow : undefined}
      />
    </li>
  );
}

interface NavProps {
  serverId: string;
  serverName: string;
  path: Crumb[];
  objectId: string;
  navTarget?: HTMLElement | null;
  onAllServers?: () => void;
  go: (next: Crumb[]) => void;
  openFolder: (id: string) => void;
  onBusyChange: (busy: boolean) => void;
  onError: (error: unknown) => void;
  /** The current crumb: the open folder's heading, focused after a step down. */
  headingRef: RefObject<HTMLSpanElement | null>;
}

/** One row: up, the path (never wraps), the album view. Narrow screens hide the middle crumbs. */
function BrowserNav({
  serverId,
  serverName,
  path,
  objectId,
  navTarget,
  onAllServers,
  go,
  openFolder,
  onBusyChange,
  onError,
  headingRef,
}: Readonly<NavProps>) {
  const { t } = useTranslation();
  const crumbs = [{ object_id: "0", title: serverName }, ...path];
  const allServers = onAllServers && t("dlna.pane.allServers");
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
                  ref={headingRef}
                  className="dlb-crumb dlb-crumb--current"
                  aria-current="location"
                  title={c.title}
                  tabIndex={-1}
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
        onBusyChange={onBusyChange}
        onError={onError}
      />
    </nav>
  );
  if (navTarget) return createPortal(nav, navTarget);
  return navTarget === undefined ? nav : null;
}

function AlbumError({ error }: Readonly<{ error: unknown }>) {
  const { t } = useTranslation();
  if (error == null) return null;
  return (
    <p className="ui-small" role="alert">
      {errorText(t, errorCode(error), "dlna.browser.error")}
    </p>
  );
}

interface ScopeProps {
  scope: (typeof SCOPES)[number];
  setScope: (scope: (typeof SCOPES)[number]) => void;
  unsupported: boolean;
  noteId: string;
}

function ScopeSwitch({ scope, setScope, unsupported, noteId }: Readonly<ScopeProps>) {
  const { t } = useTranslation();
  const scopeId = useId();
  return (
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
  );
}

interface NoteProps {
  cannotSearch: boolean;
  status: SearchStatus;
  serverId: string;
  noteId: string;
}

function UnsupportedNote({ cannotSearch, status, serverId, noteId }: Readonly<NoteProps>) {
  const { t, i18n } = useTranslation();
  // Why the library search is off: the stored state, or "runtime" for a search that just failed.
  const offReason = () => {
    const state = status && !status.enabled ? status.state : "runtime";
    const key = OFF_KEYS[state] ?? "runtime";
    return t(`dlna.search.off.${key}`, {
      seconds: status?.timeout_seconds,
      date: formatDay(status?.failed_at ?? status?.probed_at, i18n.language),
    });
  };
  return (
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
  );
}

interface FilterProps {
  serverId: string;
  field: SearchField;
}

/**
 * The filter/search input with its scope switch and, when the search is off, the note why.
 * One visible label for both scopes: the scope switch beside it says where the field looks.
 */
function FilterSection({ serverId, field }: Readonly<FilterProps>) {
  const { t } = useTranslation();
  const noteId = useId();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const { filter, setFilter, unsupported, cannotSearch } = field;
  return (
    <>
      <div className="dlb-filter">
        <label htmlFor={inputId} className="ui-label dlb-filter-label">
          {t("dlna.browser.findLabel")}
        </label>
        <div className="ls-field">
          <input
            id={inputId}
            ref={inputRef}
            type="search"
            className="ui-input"
            // Without a scope switch, the note says that the field filters the open folder.
            aria-describedby={unsupported ? noteId : undefined}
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
                inputRef.current?.focus();
              }}
            >
              <span className="ls-clear-dot">{Icon.X(18)}</span>
            </button>
          )}
        </div>
        {!cannotSearch && (
          <ScopeSwitch
            scope={field.scope}
            setScope={field.setScope}
            unsupported={unsupported}
            noteId={noteId}
          />
        )}
      </div>
      {unsupported && (
        <UnsupportedNote
          cannotSearch={cannotSearch}
          status={field.status}
          serverId={serverId}
          noteId={noteId}
        />
      )}
    </>
  );
}

function ObjectGoneNote() {
  const { t } = useTranslation();
  return (
    <output className="wz-status wz-status--warning">
      <span className="wz-icon" aria-hidden="true">
        {Icon.Info(18)}
      </span>
      <span className="wz-status-body">
        <span className="wz-status-text">{t("dlna.browser.objectGone")}</span>
      </span>
    </output>
  );
}

type SearchQuery = ReturnType<typeof useDlnaSearch>;

/** What the search's live region announces: too short, searching, no hits or the hit count. */
function SearchStatusText({
  tooShort,
  search,
}: Readonly<{ tooShort: boolean; search: SearchQuery }>) {
  const { t } = useTranslation();
  const count = search.data?.items.length ?? 0;
  if (tooShort) return <span className="dlb-empty">{t("dlna.search.minLength")}</span>;
  if (search.isFetching) {
    return (
      <span className="dlb-loading">
        <span className="spinner-small" aria-hidden="true" /> {t("dlna.search.searching")}
      </span>
    );
  }
  if (search.data && count === 0) {
    return <span className="dlb-empty">{t("dlna.search.noResults")}</span>;
  }
  return (
    count > 0 && <span className="visually-hidden">{t("dlna.search.results", { count })}</span>
  );
}

interface SearchViewProps {
  field: SearchField;
  ctx: RowCtx;
}

/** The server-side library search: status, error, hits and the "more hits" hints. */
function SearchView({ field, ctx }: Readonly<SearchViewProps>) {
  const { t } = useTranslation();
  const { search, tooShort, unsupported, searchCode } = field;
  const found = search.data?.items ?? [];
  return (
    <>
      <output>
        <SearchStatusText tooShort={tooShort} search={search} />
      </output>
      {!tooShort && search.isError && !search.data && !unsupported && (
        <RetryAlert
          title={errorText(t, searchCode, "dlna.search.error")}
          onRetry={() => void search.refetch()}
        />
      )}
      {!tooShort && found.length > 0 && (
        <ul
          className={`dlb-list${search.isPlaceholderData ? " dlb-list--stale" : ""}`}
          inert={search.isPlaceholderData}
        >
          {found.map((item) => (
            <SearchRow key={item.id} item={item} ctx={ctx} />
          ))}
        </ul>
      )}
      {!tooShort && search.data?.more_hits && (
        <p className="ui-small">{t("dlna.search.moreHits")}</p>
      )}
      {!tooShort && search.data?.partial && <p className="ui-small">{t("dlna.search.partial")}</p>}
    </>
  );
}

interface WholeFolderProps {
  current: Crumb;
  wholeFolder: DlnaItem;
  path: Crumb[];
  contentsId: string;
  ctx: RowCtx;
}

/** A folder with tracks can be saved itself, without going back up to its parent. */
function WholeFolder({ current, wholeFolder, path, contentsId, ctx }: Readonly<WholeFolderProps>) {
  const { t } = useTranslation();
  const parentId = path.at(-2)?.object_id ?? "0";
  return (
    <>
      <div className="dlb-row dlb-row--folder" data-play={ctx.rowPlay(current.object_id)}>
        <Cover url={wholeFolder.album_art_url} />
        <span className="dlb-title">
          <span className="dlb-line">{current.title}</span>
          <small className="dlb-line dlb-artist">
            {t(ctx.playMode ? "dlna.browser.wholeFolderPlay" : "dlna.browser.wholeFolder")}
          </small>
          <RowBadge ctx={ctx} id={current.object_id} />
        </span>
        <RowAction
          ctx={ctx}
          id={current.object_id}
          title={current.title}
          args={[
            {
              id: current.object_id,
              parent_id: parentId,
              title: current.title,
              is_container: true,
              album_art_url: wholeFolder.album_art_url,
            },
            parentId,
          ]}
          folderEntry
        />
      </div>
      <span id={contentsId} className="dlb-section">
        {t("dlna.browser.folderContents")}
      </span>
    </>
  );
}

interface FolderViewProps {
  folder: FolderQuery;
  gone: boolean;
  code?: string;
  list: DlnaItem[];
  shown: DlnaItem[];
  current?: Crumb;
  wholeFolder?: DlnaItem;
  path: Crumb[];
  objectId: string;
  stale: boolean;
  hasNextPage: boolean;
  pageFailed: boolean;
  focusId?: string;
  focusOpen: boolean;
  go: (next: Crumb[]) => void;
  ctx: RowCtx;
}

/** The open folder: loading, error, empty and no-match states, the whole-folder row and the list. */
function FolderView({
  folder,
  gone,
  code,
  list,
  shown,
  current,
  wholeFolder,
  path,
  objectId,
  stale,
  hasNextPage,
  pageFailed,
  focusId,
  focusOpen,
  go,
  ctx,
}: Readonly<FolderViewProps>) {
  const { t } = useTranslation();
  const contentsId = useId();
  return (
    <>
      {folder.isError && !folder.data && !gone && (
        <RetryAlert
          title={errorText(t, code, "dlna.browser.error")}
          onRetry={() => void folder.refetch()}
        />
      )}
      {folder.data && list.length === 0 && <p className="dlb-empty">{t("dlna.browser.empty")}</p>}
      {current && wholeFolder && (
        <WholeFolder
          current={current}
          wholeFolder={wholeFolder}
          path={path}
          contentsId={contentsId}
          ctx={ctx}
        />
      )}
      {list.length > 0 && shown.length === 0 && (!hasNextPage || pageFailed) && (
        <p className="dlb-empty">{t("dlna.browser.noMatches")}</p>
      )}
      {shown.length > 0 && (
        <ul
          className={`dlb-list${stale ? " dlb-list--stale" : ""}`}
          inert={stale}
          aria-labelledby={wholeFolder ? contentsId : undefined}
        >
          {shown.map((item) => (
            <FolderRow
              key={item.id}
              item={item}
              ctx={ctx}
              objectId={objectId}
              index={list.indexOf(item)}
              focused={item.id === focusId}
              focusOpen={focusOpen}
              go={() => go([...path, { object_id: item.id, title: item.title }])}
            />
          ))}
        </ul>
      )}
    </>
  );
}

interface PagerProps {
  paging: FolderPaging;
  fetchNextPage: () => void;
  /** Retry of a failed next page; the browser hands the focus on once it answers. */
  retryNextPage: () => void;
  isFetchingNextPage: boolean;
}

/**
 * Below the list: the next page's progress, its failure and the way to load more. A failed page
 * keeps the loaded entries; its alert stays mounted and empty while the retry runs, so a second
 * failure is announced again.
 */
function Pager({ paging, fetchNextPage, retryNextPage, isFetchingNextPage }: Readonly<PagerProps>) {
  const { t } = useTranslation();
  const { hasNextPage, pageFailed, canObserve, sentinelRef } = paging;
  const sentinel = canObserve && !pageFailed;
  // One button for "Load more" and "Retry": the pressed one keeps its focus (aria-disabled).
  const retry = pageFailed;
  const onMore = retry ? retryNextPage : fetchNextPage;
  return (
    <>
      {isFetchingNextPage && <LoadingMore />}
      {pageFailed && (
        <p className="ui-small dlb-page-error" role="alert">
          {!isFetchingNextPage && t("dlna.browser.moreError")}
        </p>
      )}
      {hasNextPage && sentinel && <div ref={sentinelRef} aria-hidden="true" />}
      {hasNextPage && !sentinel && (
        <button
          type="button"
          className="btn btn-secondary"
          aria-disabled={isFetchingNextPage || undefined}
          aria-busy={isFetchingNextPage || undefined}
          onClick={isFetchingNextPage ? undefined : onMore}
        >
          {t(retry ? "dlna.browser.retry" : "dlna.browser.loadMore")}
        </button>
      )}
    </>
  );
}

/** Items of all loaded pages; a library change between pages can repeat one, the id keeps it once. */
function uniqueItems(pages: ReadonlyArray<{ items: DlnaItem[] }> = []): DlnaItem[] {
  const items = new Map<string, DlnaItem>();
  for (const it of pages.flatMap((page) => page.items)) items.set(it.id, it);
  return [...items.values()];
}

function matchItems(list: DlnaItem[], needle: string): DlnaItem[] {
  if (!needle) return list;
  return list.filter((it) => [it.title, it.artist].some((v) => v?.toLowerCase().includes(needle)));
}

/** The term the search runs with: set once typing pauses, "" below the minimum length. */
function useDebouncedQuery(term: string, disabled: boolean) {
  const [query, setQuery] = useState("");
  const delay = term ? SEARCH_DELAY_MS : 0;
  useEffect(() => {
    if (disabled) return;
    const timer = window.setTimeout(
      () => setQuery(term.length >= SEARCH_MIN_LENGTH ? term : ""),
      delay
    );
    return () => window.clearTimeout(timer);
  }, [term, delay, disabled]);
  return query;
}

/** The filter field and the library search behind it. */
function useSearchField(serverId: string) {
  const [filter, setFilter] = useState("");
  const [scope, setScope] = useState<(typeof SCOPES)[number]>("folder");
  // Learnt from a failed search (NO_SEARCH_CODES): the field then only filters the open folder.
  const { noSearch, status, markNoSearch } = useDlnaNoSearch(serverId);
  const [failed, setFailed] = useState(false);
  const unsupported = noSearch || failed;
  const term = filter.trim();
  // Only the whole library is searched on the server; "this folder" filters the loaded folder.
  const filtering = unsupported || scope === "folder";
  const searchMode = !filtering && term !== "";
  const query = useDebouncedQuery(term, unsupported);
  // A superseded search is aborted by the query's signal when its key changes.
  const search = useDlnaSearch(serverId, searchMode ? query : "");
  const searchCode = errorCode(search.error);
  if (searchCode && NO_SEARCH_CODES.has(searchCode) && !failed) setFailed(true);
  useEffect(() => {
    if (failed) markNoSearch();
  }, [failed, markNoSearch]);
  return {
    filter,
    setFilter,
    scope,
    setScope,
    status,
    unsupported,
    // A server without any search has no scope group; one with its search off keeps it, disabled.
    cannotSearch: status?.state === "unsupported",
    term,
    filtering,
    searchMode,
    // Below the minimum length the last results hide.
    tooShort: searchMode && term.length < SEARCH_MIN_LENGTH,
    search,
    searchCode,
  };
}
type SearchField = ReturnType<typeof useSearchField>;

interface NavOptions {
  serverId: string;
  startObjectId?: string;
  focusObjectId?: string;
  onPathChange?: (objectId: string) => void;
}

/** Where the browser is: start folder, breadcrumb stack, the open folder's query and moves. */
function useFolderNav({ serverId, startObjectId, focusObjectId, onPathChange }: NavOptions) {
  // Opens at startObjectId (editing a saved preset), else at the root.
  const [start, setStart] = useState(startObjectId ?? "0");
  // null = the start folder's ancestors are still being resolved
  const [stack, setStack] = useState<Crumb[] | null>(start === "0" ? [] : null);
  const [notice, setNotice] = useState(false);
  const [albumError, setAlbumError] = useState<unknown>(null);
  // The saved object on arrival, after going up the folder the user came from.
  const [focusId, setFocusId] = useState(focusObjectId);
  // Set by going up: the folder the way back started from takes focus on its open control.
  const [focusOpen, setFocusOpen] = useState(false);
  // Going down starts the next folder at the top, once its first page replaces the dimmed list.
  const toTopRef = useRef(false);
  // Going down moves focus to the new folder's heading once its breadcrumb is known.
  const focusHeadingRef = useRef(false);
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
  const code = errorCode(folder.error);
  const pathGone = errorCode(startPath.error) === "dlna_object_not_found";
  const gone = pathGone || (code === "dlna_object_not_found" && objectId !== "0");
  useEffect(() => {
    if (!gone) return;
    setStack([]);
    setNotice(true);
    onPathChange?.("0");
  }, [gone, onPathChange]);

  // Going up focuses the folder the way back started from; going down focuses nothing.
  const go = (next: Crumb[]) => {
    const back = path[next.length]?.object_id;
    setStack(next);
    setNotice(false);
    setAlbumError(null);
    setFocusId(back);
    setFocusOpen(!!back);
    toTopRef.current = !back;
    focusHeadingRef.current = !back;
    onPathChange?.(next.at(-1)?.object_id ?? "0");
  };

  // A folder with an unknown breadcrumb (the album view): its ancestors are resolved.
  const openFolder = (id: string) => {
    setStart(id);
    setStack(null);
    setNotice(false);
    setAlbumError(null);
    setFocusId(undefined);
    setFocusOpen(false);
    toTopRef.current = true;
    focusHeadingRef.current = true;
    onPathChange?.(id);
  };

  return {
    startPath,
    path,
    objectId,
    folder,
    code,
    gone,
    notice,
    albumError,
    setAlbumError,
    focusId,
    focusOpen,
    toTopRef,
    focusHeadingRef,
    // The album view's breadcrumb is still being resolved: its heading is not final yet.
    resolving: stack === null && startPath.isLoading,
    go,
    openFolder,
  };
}

/** After a step down the pressed control is gone or inert: the new folder's heading takes focus. */
function useFocusHeading(
  headingRef: RefObject<HTMLSpanElement | null>,
  focusHeadingRef: RefObject<boolean>,
  resolving: boolean
) {
  useEffect(() => {
    if (!focusHeadingRef.current || resolving || !headingRef.current) return;
    focusHeadingRef.current = false;
    headingRef.current.focus({ preventScroll: true });
  });
}

/** Scrolls the dialog back to the top once the next folder's first page has replaced the old one. */
function useScrollToTop(
  rootRef: RefObject<HTMLDivElement | null>,
  toTopRef: RefObject<boolean>,
  stale: boolean,
  data: FolderQuery["data"]
) {
  useLayoutEffect(() => {
    if (stale || !data || !toTopRef.current) return;
    toTopRef.current = false;
    let el = rootRef.current?.parentElement;
    while (el && !/auto|scroll/.test(getComputedStyle(el).overflowY)) el = el.parentElement;
    if (el) el.scrollTop = 0;
  }, [stale, data, rootRef, toTopRef]);
}

interface PagingOptions {
  searchMode: boolean;
  stale: boolean;
  needle: string;
  focusId?: string;
}

/** Automatic paging: the filter or a saved object loads every page; the sentinel loads on scroll. */
function useFolderPaging(
  folder: FolderQuery,
  { searchMode, stale, needle, focusId }: PagingOptions
) {
  // The search answers one page: paging belongs to the folder only.
  const hasNextPage = !searchMode && folder.hasNextPage && !stale;
  const { isFetchingNextPage, fetchNextPage } = folder;
  // A failed next page stops the auto-load: the button below retries it on demand.
  const pageFailed = !searchMode && folder.isFetchNextPageError;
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
  return { hasNextPage, pageFailed, canObserve, sentinelRef };
}
type FolderPaging = ReturnType<typeof useFolderPaging>;

/**
 * Retry of a failed next page. When the pressed button goes away with the answer (the page loaded
 * the last entries, or scrolling takes over again), the first newly shown row takes the focus.
 */
function useRetryNextPage(
  rootRef: RefObject<HTMLDivElement | null>,
  folder: FolderQuery,
  pageFailed: boolean,
  shownCount: number
) {
  // Number of rows shown when the retry started; null = no retry waits for its answer.
  const fromRef = useRef<number | null>(null);
  const { isFetchingNextPage, fetchNextPage } = folder;
  useEffect(() => {
    const from = fromRef.current;
    if (from === null || isFetchingNextPage) return;
    fromRef.current = null;
    if (pageFailed) return;
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) return;
    const rows = rootRef.current?.querySelectorAll<HTMLLIElement>(".dlb-list > li");
    const row = rows?.[Math.min(from, rows.length - 1)];
    row?.querySelector<HTMLButtonElement>("button")?.focus();
  });
  return () => {
    fromRef.current = shownCount;
    void fetchNextPage();
  };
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
  checking,
  onAllServers,
  navTarget,
  playMode = false,
  playMark,
}: Readonly<Props>) {
  // A running play start locks every action; the started row shows its progress.
  const locked = busy || playMark?.state === "starting";
  const rowPlay = (id: string) => (playMark?.id === id ? playMark.state : undefined);
  const { t } = useTranslation();
  const ctx: RowCtx = { playMode, busy, locked, checking, rowPlay, onSelect, onSaveAs };
  // A pending album lookup is the latest action: the folder's loading state hides meanwhile.
  const [albumBusy, setAlbumBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLSpanElement>(null);
  const nav = useFolderNav({ serverId, startObjectId, focusObjectId, onPathChange });
  useFocusHeading(headingRef, nav.focusHeadingRef, nav.resolving);
  const { folder, path, objectId } = nav;
  // The previous folder stays visible but inert until the new one answers.
  const stale = folder.isPlaceholderData;
  const field = useSearchField(serverId);
  const { setFilter, searchMode } = field;
  const [filterFolder, setFilterFolder] = useState(objectId);
  // Cleared once the next folder shows: the dimmed previous list keeps its filter meanwhile.
  if (!stale && filterFolder !== objectId) {
    setFilterFolder(objectId);
    setFilter("");
  }
  const needle = field.filtering ? field.term.toLowerCase() : "";
  const paging = useFolderPaging(folder, { searchMode, stale, needle, focusId: nav.focusId });
  useScrollToTop(rootRef, nav.toTopRef, stale, folder.data);

  const list = uniqueItems(folder.data?.pages);
  const shown = matchItems(list, needle);
  const retryNextPage = useRetryNextPage(rootRef, folder, paging.pageFailed, shown.length);
  const current = path.at(-1);
  const wholeFolder =
    current && current.object_id === objectId && !stale && !needle
      ? list.find((it) => !it.is_container)
      : undefined;
  // A pending album lookup is the latest action: its button shows the progress instead.
  const loading =
    !searchMode && !albumBusy && (folder.isLoading || nav.startPath.isLoading || stale);
  const shownFolder = !searchMode && !!folder.data && !stale && !nav.resolving;
  const statusText = shownFolder
    ? folderStatusText(t, {
        title: current?.title ?? serverName,
        count: list.length,
        pages: folder.data?.pages.length ?? 0,
        hasNextPage: paging.hasNextPage,
        pageFailed: paging.pageFailed,
        fetchingNextPage: folder.isFetchingNextPage,
        needle,
        matches: shown.length,
      })
    : "";
  return (
    <div className="dlb" ref={rootRef}>
      <BrowserNav
        serverId={serverId}
        serverName={serverName}
        path={path}
        objectId={objectId}
        navTarget={navTarget}
        onAllServers={onAllServers}
        go={nav.go}
        openFolder={nav.openFolder}
        onBusyChange={setAlbumBusy}
        onError={nav.setAlbumError}
        headingRef={headingRef}
      />
      <AlbumError error={nav.albumError} />
      {/* Shown for every folder with entries, not only for paged ones (DS: more than one page):
       * the field is also the way into the library search, which a short folder needs as well. */}
      {list.length > 0 && <FilterSection serverId={serverId} field={field} />}
      {nav.notice && <ObjectGoneNote />}
      <BrowserStatus loading={loading} text={statusText} />
      {searchMode ? (
        <SearchView field={field} ctx={ctx} />
      ) : (
        <FolderView
          folder={folder}
          gone={nav.gone}
          code={nav.code}
          list={list}
          shown={shown}
          current={current}
          wholeFolder={wholeFolder}
          path={path}
          objectId={objectId}
          stale={stale}
          hasNextPage={paging.hasNextPage}
          pageFailed={paging.pageFailed}
          focusId={nav.focusId}
          focusOpen={nav.focusOpen}
          go={nav.go}
          ctx={ctx}
        />
      )}
      <Pager
        paging={paging}
        fetchNextPage={() => void folder.fetchNextPage()}
        retryNextPage={retryNextPage}
        isFetchingNextPage={folder.isFetchingNextPage}
      />
    </div>
  );
}
