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
import { Link } from "react-router";
import { busyProps } from "../../utils/busy";
import EmptyNotice from "../EmptyNotice";
import { Icon } from "../Icon";
import SharedLoading from "../Loading";
import LoadError from "../LoadError";
import { isApiErrorInstance } from "../../api/types";
import { type DlnaItem, PLAYABILITY_BATCH } from "../../api/dlna";
import { formatDay } from "../../utils/formatDay";
import {
  useDlnaFolder,
  useDlnaNoSearch,
  useFolderPlayability,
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
  /** The pressed button of that selection: it shows the progress and keeps the focus. */
  busyOn?: BusyAction;
  /** The user just opened this server: its name in the path takes the focus. */
  focusPath?: boolean;
  /** Called when a link leads out of the dialog. */
  onLeave?: () => void;
  /** Shows the server icon as the first crumb; it leads back to all media servers. */
  onAllServers?: () => void;
  /** Head slot of the dialog the navigation renders into; null = slot not mounted yet (render none),
   * undefined = no slot (the navigation heads the browser). */
  navTarget?: HTMLElement | null;
  /** Play mode: the select buttons play at once ("Abspielen"). */
  playMode?: boolean;
  /** Preset mode: the slot the save buttons write to (named in their accessible names). */
  presetNumber?: number;
  /** Row of the running play start or of the item the speaker plays. */
  playMark?: PlayMark;
}

/** A pressed row button: the item and which of its two buttons. */
export interface BusyAction {
  id: string;
  save: boolean;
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

/**
 * One media column per row: the album art if there is one, else the note (track) or folder
 * icon in the same 40 px column, so names line up whether a row has art or not.
 */
function Cover({ url, kind }: Readonly<{ url?: string | null; kind: "track" | "folder" }>) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) {
    return (
      <span className="dlb-kind" aria-hidden="true">
        {kind === "track" ? Icon.Music(20) : Icon.Folder(20)}
      </span>
    );
  }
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
  busyOn?: BusyAction;
  locked: boolean;
  rowPlay: (id: string) => PlayMark["state"] | undefined;
  presetNumber?: number;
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

/** Accessible name of a save button: the target slot in preset mode, "as preset" in play mode. */
function saveName(t: TFunction, ctx: RowCtx, title: string, folderEntry?: boolean) {
  if (ctx.presetNumber === undefined)
    return t(folderEntry ? "browse.saveFolderLabel" : "browse.saveLabel", { title });
  return t(folderEntry ? "browse.saveFolderToLabel" : "browse.saveToLabel", {
    title,
    number: ctx.presetNumber,
  });
}

const SaveIcon = ({ busy }: Readonly<{ busy: boolean }>) =>
  busy ? <span className="spinner-small" aria-hidden="true" /> : Icon.Save(18);

/** Save button of preset mode: the same button as next to Play in play mode. */
function SaveAction({ ctx, id, title, args, rowRef, folderEntry }: Readonly<ActionProps>) {
  const { t } = useTranslation();
  const saving = ctx.busyOn?.id === id;
  const label = saveName(t, ctx, title, folderEntry);
  return (
    <span className="dlb-acts">
      <button
        type="button"
        className="btn btn-secondary btn-sm dlb-select"
        aria-label={label}
        title={label}
        ref={rowRef}
        disabled={ctx.busy && !saving}
        {...busyProps(saving)}
        onClick={saving ? undefined : () => ctx.onSelect(...args)}
      >
        <SaveIcon busy={saving} />
        <span className="dlb-lbl">{t("browse.save")}</span>
      </button>
    </span>
  );
}

/** Play button and the save button of play mode. */
function PlayActions({ ctx, id, title, args, rowRef, folderEntry }: Readonly<ActionProps>) {
  const { t } = useTranslation();
  const { locked, onSelect, onSaveAs } = ctx;
  const checking = ctx.busyOn?.id === id;
  // Checked before the play or already starting: the pressed button stays focusable.
  const starting = ctx.rowPlay(id) === "starting" || (checking && !ctx.busyOn?.save);
  const saving = checking && !!ctx.busyOn?.save;
  return (
    <span className="dlb-acts">
      <button
        type="button"
        className="btn btn-secondary btn-sm rs-act-play"
        aria-label={t(folderEntry ? "browse.playFolderLabel" : "browse.playLabel", { title })}
        title={t(folderEntry ? "browse.playFolderLabel" : "browse.playLabel", { title })}
        {...busyProps(starting)}
        ref={rowRef}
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
          aria-label={saveName(t, ctx, title, folderEntry)}
          title={saveName(t, ctx, title, folderEntry)}
          disabled={locked && !saving}
          {...busyProps(saving)}
          onClick={saving ? undefined : () => onSaveAs(...args)}
        >
          <SaveIcon busy={saving} />
          <span className="dlb-lbl">{t("browse.save")}</span>
        </button>
      )}
    </span>
  );
}

/** The action of one row: select (preset mode) or play at once. */
function RowAction(props: Readonly<ActionProps>) {
  return props.ctx.playMode ? <PlayActions {...props} /> : <SaveAction {...props} />;
}

function RowBadge({ ctx, id }: Readonly<{ ctx: RowCtx; id: string }>) {
  const state = ctx.rowPlay(id);
  if (state !== "now" && state !== "failed") return null;
  return (
    <small className="dlb-badge">
      <PlayingBadge state={state} />
    </small>
  );
}

function Unplayable({ item }: Readonly<{ item: DlnaItem }>) {
  const { t } = useTranslation();
  if (!isUnsupportedFlac(item)) return null;
  return (
    <small className="dlb-sub">
      <span className="dlb-flac">
        <span className="dlb-flac-icon" aria-hidden="true">
          {Icon.Alert(14)}
        </span>
        {t("dlna.browser.unplayable")}
      </span>
    </small>
  );
}

/** Second-line tag of a folder that holds only FLAC the speaker cannot play. */
function FlacMark() {
  const { t } = useTranslation();
  return (
    <span className="dlb-flac dlb-flac--keep">
      <span className="dlb-flac-icon" aria-hidden="true">
        {Icon.Alert(14)}
      </span>
      {t("dlna.browser.onlyHiResFlac")}
    </span>
  );
}

/** Always shown below such a folder: the list scrolls on, the notice under it is never seen. */
function FlacWhy({ id }: Readonly<{ id?: string }>) {
  const { t } = useTranslation();
  return (
    <p id={id} className="dlb-why">
      {t("dlna.browser.onlyHiResFlacWhy")}
    </p>
  );
}

/** Once below a list that holds a track the speaker cannot play: why, and what to do. */
function FlacNotice({ items }: Readonly<{ items: DlnaItem[] }>) {
  const { t } = useTranslation();
  if (!items.some(isUnsupportedFlac)) return null;
  return (
    <output className="wz-status wz-status--warning">
      <span className="wz-icon" aria-hidden="true">
        {Icon.Alert(22)}
      </span>
      <span className="wz-status-body">
        <span className="wz-status-text">{t("dlna.browser.flacNotice")}</span>
      </span>
    </output>
  );
}

function Loading() {
  const { t } = useTranslation();
  return (
    <div className="dlb-loading">
      <SharedLoading label={t("dlna.browser.loading")} />
    </div>
  );
}

// Stable, so it runs once when the row mounts, not on every render.
function focusRow(el: HTMLButtonElement | null) {
  el?.focus({ preventScroll: true });
  el?.scrollIntoView({ block: "center" });
}

interface SearchRowProps {
  item: DlnaItem;
  ctx: RowCtx;
  focused: boolean;
  onOpen: (id: string) => void;
}

/** One row of a search result: a folder opens like in the list, and can be selected as a whole. */
function SearchRow({ item, ctx, focused, onOpen }: Readonly<SearchRowProps>) {
  const { t } = useTranslation();
  // The response names no parent folder: artist and album place the result.
  const where = [item.artist, item.album].filter(Boolean).join(" · ");
  return (
    <li
      className="dlb-row"
      data-play={ctx.rowPlay(item.id)}
      data-unplayable={isUnsupportedFlac(item) || undefined}
      data-last-opened={(item.is_container && focused) || undefined}
    >
      {!item.is_container && <Cover url={item.album_art_url} kind="track" />}
      {item.is_container ? (
        <button
          type="button"
          className="btn btn-ghost dlb-title"
          aria-label={t("dlna.browser.openLabel", { title: item.title })}
          ref={focused ? focusRow : undefined}
          onClick={() => onOpen(item.id)}
        >
          <Cover url={item.album_art_url} kind="folder" />
          <span className="dlb-text">
            <span className="dlb-fname" title={item.title}>
              {item.title}
            </span>
            {focused && (
              <small className="dlb-opened">
                {Icon.History(13)} {t("dlna.search.lastOpened")}
              </small>
            )}
          </span>
        </button>
      ) : (
        <span className="dlb-title">
          <span className="dlb-line" title={item.title}>
            {item.title}
          </span>
          <RowBadge ctx={ctx} id={item.id} />
          {where && (
            <small className="dlb-line dlb-artist" title={where}>
              {where}
            </small>
          )}
          <Unplayable item={item} />
        </span>
      )}
      <RowAction ctx={ctx} id={item.id} title={item.title} args={[item, item.parent_id]} />
    </li>
  );
}

interface FolderRowProps {
  item: DlnaItem;
  /** A folder whose tracks are all FLAC the speaker cannot play (checked by the backend). */
  folderOff?: boolean;
  ctx: RowCtx;
  objectId: string;
  index: number;
  focused: boolean;
  go: () => void;
}

/** One row of the open folder: a folder to open or an item to select. */
/**
 * A subfolder's size from its DIDL childCount: tracks for an album container, otherwise
 * entries (a plain folder's count includes its subfolders). Unknown count: nothing.
 */
function folderSize(t: TFunction, item: DlnaItem): string | undefined {
  const count = item.child_count;
  if (!item.is_container || count == null) return undefined;
  const album = (item.media_class ?? "").startsWith("object.container.album");
  return t(album ? "dlna.browser.trackCount" : "dlna.browser.entryCount", { count });
}

function FolderRow({
  item,
  folderOff = false,
  ctx,
  objectId,
  index,
  focused,
  go,
}: Readonly<FolderRowProps>) {
  const { t } = useTranslation();
  const sizeId = useId();
  const whyId = useId();
  const size = folderSize(t, item);
  const off = isUnsupportedFlac(item) || (item.is_container && folderOff);
  const described = [size || folderOff ? sizeId : "", folderOff ? whyId : ""].join(" ").trim();
  return (
    <li
      className={`dlb-row${folderOff ? " dlb-row--why" : ""}`}
      data-play={ctx.rowPlay(item.id)}
      data-unplayable={off || undefined}
    >
      {!item.is_container && <Cover url={item.album_art_url} kind="track" />}
      {item.is_container ? (
        <button
          type="button"
          className="btn btn-ghost dlb-title"
          aria-label={t("dlna.browser.openLabel", { title: item.title })}
          aria-describedby={described || undefined}
          onClick={go}
        >
          <Cover url={item.album_art_url} kind="folder" />
          <span className="dlb-text">
            <span className="dlb-fname" title={item.title}>
              {item.title}
            </span>
            {folderOff ? (
              <small id={sizeId} className="dlb-sub dlb-artist">
                {size && (
                  <>
                    <span>{size}</span>
                    {" · "}
                  </>
                )}
                <FlacMark />
              </small>
            ) : (
              size && (
                <small id={sizeId} className="dlb-line dlb-artist" title={size}>
                  {size}
                </small>
              )
            )}
          </span>
        </button>
      ) : (
        <span className="dlb-title">
          <span className="dlb-line" title={item.title}>
            {item.title}
          </span>
          <RowBadge ctx={ctx} id={item.id} />
          {item.artist && (
            <small className="dlb-line dlb-artist" title={item.artist}>
              {item.artist}
            </small>
          )}
          <Unplayable item={item} />
        </span>
      )}
      <RowAction
        ctx={ctx}
        id={item.id}
        title={item.title}
        args={[item, objectId, index]}
        rowRef={focused ? focusRow : undefined}
      />
      {folderOff && <FlacWhy id={whyId} />}
    </li>
  );
}

/** Whether the folder name in the path takes the focus next: always, only if nothing has it, no. */
type CrumbFocus = "now" | "if-lost" | null;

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
  onNoAlbums: () => void;
  crumbFocusRef: RefObject<CrumbFocus>;
  /** The path is not complete yet: its last name may still change. */
  pathPending: boolean;
  /** The way up sits in the search bar instead (a folder opened from the results). */
  hideUp?: boolean;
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
  onNoAlbums,
  crumbFocusRef,
  pathPending,
  hideUp,
}: Readonly<NavProps>) {
  const { t } = useTranslation();
  const currentRef = useRef<HTMLSpanElement>(null);
  // Going down removes the pressed row: the name of the new folder takes the focus and is read out.
  // No dependencies: the name can appear with any render (a new folder, its path, the head slot).
  useEffect(() => {
    const mode = crumbFocusRef.current;
    const current = currentRef.current;
    if (!mode || !current) return;
    const active = document.activeElement;
    if (mode === "now" || !active || active === document.body) {
      current.focus({ preventScroll: true });
    }
    crumbFocusRef.current = pathPending ? "if-lost" : null;
  });
  const crumbs = [{ object_id: "0", title: serverName }, ...path];
  const allServers = onAllServers && t("dlna.pane.allServers");
  const nav = (
    <nav className="rs-nav" aria-label={t("dlna.browser.breadcrumb")}>
      {path.length > 0 && !hideUp && (
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          aria-label={t("dlna.browser.up")}
          title={t("dlna.browser.up")}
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
          // The server name is usually long and least telling: it shrinks first, like the current one.
          const mid = i < crumbs.length - 2 ? " rs-mid" : "";
          const server = i === 0 ? " dlb-crumb--server" : "";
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
                  ref={currentRef}
                  tabIndex={-1}
                  className="dlb-crumb dlb-crumb--current"
                  aria-current="location"
                  title={c.title}
                >
                  {c.title}
                </span>
              ) : (
                <button
                  type="button"
                  className={`dlb-crumb${mid}${server}`}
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
        onNone={onNoAlbums}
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
  onLeave?: () => void;
}

function UnsupportedNote({ cannotSearch, status, serverId, noteId, onLeave }: Readonly<NoteProps>) {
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
        <Link
          className="ui-link ls-note-link"
          to={`/settings#st-dlna-${encodeURIComponent(serverId)}`}
          onClick={onLeave}
        >
          {t("dlna.search.off.link")}
        </Link>
      )}
    </div>
  );
}

interface FilterProps {
  serverId: string;
  field: SearchField;
  onLeave?: () => void;
}

/**
 * Keeps focused rows clear of the filter that sticks to the top: the scroll area leaves its height
 * free when the browser scrolls a row into view.
 */
function useStickyClearance(filterRef: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const filter = filterRef.current;
    if (!filter || typeof ResizeObserver === "undefined") return;
    const scroller = scrollParent(filter);
    if (!scroller) return;
    const update = () => {
      const { position, top } = getComputedStyle(filter);
      // the sticky offset counts from below the padding of the scroll area
      const padding = Number.parseFloat(getComputedStyle(scroller).paddingTop) || 0;
      const covered =
        position === "sticky" ? filter.offsetHeight + (Number.parseFloat(top) || 0) + padding : 0;
      scroller.style.scrollPaddingTop = `${covered + 8}px`;
    };
    const observer = new ResizeObserver(update);
    observer.observe(filter);
    observer.observe(scroller);
    return () => {
      observer.disconnect();
      scroller.style.scrollPaddingTop = "";
    };
  }, [filterRef]);
}

/** The filter/search input with its scope switch and, when the search is off, the note why. */
function FilterSection({ serverId, field, onLeave }: Readonly<FilterProps>) {
  const { t } = useTranslation();
  const noteId = useId();
  const inputId = useId();
  const filterRef = useRef<HTMLDivElement>(null);
  useStickyClearance(filterRef);
  const { filter, setFilter, filtering, unsupported, cannotSearch, inputRef } = field;
  const label = t(filtering ? "dlna.browser.filterLabel" : "dlna.search.label");
  return (
    <>
      <div className="dlb-filter" ref={filterRef}>
        <label className="ui-label" htmlFor={inputId}>
          {label}
        </label>
        <div className="ls-field">
          <input
            ref={inputRef}
            id={inputId}
            type="search"
            className="ui-input"
            aria-label={label}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          {filter !== "" && (
            <button
              type="button"
              className="ls-clear"
              aria-label={t("dlna.search.clear")}
              title={t("dlna.search.clear")}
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
          onLeave={onLeave}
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
  term,
}: Readonly<{ tooShort: boolean; search: SearchQuery; term: string }>) {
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
  return count > 0 && <span className="ui-small">{t("dlna.search.results", { count, term })}</span>;
}

interface SearchViewProps {
  field: SearchField;
  ctx: RowCtx;
  focusId?: string;
  onOpen: (id: string) => void;
}

/** The server-side library search: status, error, hits and the "more hits" hints. */
function SearchView({ field, ctx, focusId, onOpen }: Readonly<SearchViewProps>) {
  const { t } = useTranslation();
  const { search, tooShort, unsupported, searchCode } = field;
  const found = search.data?.items ?? [];
  return (
    <>
      <output>
        <SearchStatusText tooShort={tooShort} search={search} term={field.term} />
      </output>
      {!tooShort && search.isError && !search.data && !unsupported && (
        <LoadError
          variant="inline"
          message={errorText(t, searchCode, "dlna.search.error")}
          onRetry={() => void search.refetch()}
        />
      )}
      {!tooShort && found.length > 0 && (
        <ul
          className={`dlb-list${search.isPlaceholderData ? " dlb-list--stale" : ""}`}
          inert={search.isPlaceholderData}
        >
          {found.map((item) => (
            <SearchRow
              key={item.id}
              item={item}
              ctx={ctx}
              focused={item.id === focusId}
              onOpen={onOpen}
            />
          ))}
        </ul>
      )}
      {!tooShort && <FlacNotice items={found} />}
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
  /** Tracks in the folder, when known (all pages loaded, or a folder of tracks only). */
  trackCount?: number;
  /** Every track of the folder is FLAC the speaker cannot play. */
  folderOff?: boolean;
  path: Crumb[];
  contentsId: string;
  ctx: RowCtx;
}

/** A folder with tracks can be saved itself, without going back up to its parent. */
function WholeFolder({
  current,
  wholeFolder,
  trackCount,
  folderOff = false,
  path,
  contentsId,
  ctx,
}: Readonly<WholeFolderProps>) {
  const { t } = useTranslation();
  const parentId = path.at(-2)?.object_id ?? "0";
  const wholeLine =
    trackCount === undefined
      ? t("dlna.browser.wholeFolder")
      : `${t("dlna.browser.wholeFolder")} · ${t("dlna.browser.trackCount", { count: trackCount })}`;
  return (
    <>
      <div
        className={`dlb-row dlb-row--folder${folderOff ? " dlb-row--why" : ""}`}
        data-play={ctx.rowPlay(current.object_id)}
        data-unplayable={folderOff || undefined}
      >
        <Cover url={wholeFolder.album_art_url} kind="folder" />
        <span className="dlb-title">
          <span className="dlb-line" title={current.title}>
            {current.title}
          </span>
          {folderOff ? (
            <small className="dlb-sub dlb-artist">
              <span>{wholeLine}</span>
              {" · "}
              <FlacMark />
            </small>
          ) : (
            <small className="dlb-line dlb-artist" title={wholeLine}>
              {wholeLine}
            </small>
          )}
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
        {folderOff && <FlacWhy />}
      </div>
      <span id={contentsId} className="dlb-section">
        {t("dlna.browser.folderContents")}
      </span>
    </>
  );
}

interface FolderViewProps {
  folder: FolderQuery;
  startLoading: boolean;
  albumBusy: boolean;
  gone: boolean;
  code?: string;
  list: DlnaItem[];
  shown: DlnaItem[];
  current?: Crumb;
  wholeFolder?: DlnaItem;
  trackCount?: number;
  /** The open folder holds only FLAC the speaker cannot play. */
  currentOff: boolean;
  /** Listed folders that hold only FLAC the speaker cannot play. */
  offFolders: ReadonlySet<string>;
  path: Crumb[];
  objectId: string;
  stale: boolean;
  focusId?: string;
  go: (next: Crumb[]) => void;
  ctx: RowCtx;
}

/** The open folder: loading, error and empty states, the whole-folder row and the list. */
function FolderView({
  folder,
  startLoading,
  albumBusy,
  gone,
  code,
  list,
  shown,
  current,
  wholeFolder,
  trackCount,
  currentOff,
  offFolders,
  path,
  objectId,
  stale,
  focusId,
  go,
  ctx,
}: Readonly<FolderViewProps>) {
  const { t } = useTranslation();
  const contentsId = useId();
  return (
    <>
      {(folder.isLoading || startLoading) && !albumBusy && <Loading />}
      {folder.isError && !folder.data && !gone && (
        <LoadError
          variant="inline"
          message={errorText(t, code, "dlna.browser.error")}
          onRetry={() => void folder.refetch()}
        />
      )}
      {folder.data && list.length === 0 && (
        <div className="dlb-empty">
          <EmptyNotice
            plain
            icon={Icon.Folder(32)}
            text={t("dlna.browser.empty")}
            action={
              path.length > 0 && (
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => go(path.slice(0, -1))}
                >
                  {Icon.ArrowUp(18)} {t("dlna.search.up")}
                </button>
              )
            }
          />
        </div>
      )}
      {current && wholeFolder && (
        <WholeFolder
          current={current}
          wholeFolder={wholeFolder}
          trackCount={trackCount}
          folderOff={currentOff}
          path={path}
          contentsId={contentsId}
          ctx={ctx}
        />
      )}
      {stale && !albumBusy && <Loading />}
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
              folderOff={offFolders.has(item.id)}
              ctx={ctx}
              objectId={objectId}
              index={list.indexOf(item)}
              focused={item.id === focusId}
              go={() => go([...path, { object_id: item.id, title: item.title }])}
            />
          ))}
        </ul>
      )}
      <FlacNotice items={shown} />
    </>
  );
}

interface PagerProps {
  paging: FolderPaging;
  code?: string;
  fetchNextPage: () => void;
  isFetchingNextPage: boolean;
  loaded: number;
  total?: number | null;
}

/** Below the list: the next page's progress, its failure and the way to load more. */
function Pager({
  paging,
  code,
  fetchNextPage,
  isFetchingNextPage,
  loaded,
  total,
}: Readonly<PagerProps>) {
  const { t } = useTranslation();
  const { hasNextPage, pageFailed, canObserve, sentinelRef } = paging;
  const sentinel = canObserve && !pageFailed;
  return (
    <>
      {isFetchingNextPage && <Loading />}
      {pageFailed && (
        <p className="ui-small" role="alert">
          {errorText(t, code, "dlna.browser.error")}
        </p>
      )}
      {hasNextPage && sentinel && <div ref={sentinelRef} aria-hidden="true" />}
      {hasNextPage && !sentinel && (
        <button
          type="button"
          className="btn btn-secondary"
          {...busyProps(isFetchingNextPage)}
          onClick={isFetchingNextPage ? undefined : fetchNextPage}
        >
          {t("dlna.browser.loadMore")}
        </button>
      )}
      {hasNextPage && total ? (
        <p className="ui-small dlb-count" aria-live="polite">
          {t("dlna.browser.loaded", { loaded, total })}
        </p>
      ) : null}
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
  return [query, setQuery] as const;
}

/** The filter field and the library search behind it. */
function useSearchField(serverId: string) {
  const [filter, setFilter] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const [scope, setScope] = useState<(typeof SCOPES)[number]>("folder");
  // Learnt from a failed search (NO_SEARCH_CODES): the field then only filters the open folder.
  const { noSearch, status, markNoSearch } = useDlnaNoSearch(serverId);
  const [failed, setFailed] = useState(false);
  const unsupported = noSearch || failed;
  const term = filter.trim();
  // Only the whole library is searched on the server; "this folder" filters the loaded folder.
  const filtering = unsupported || scope === "folder";
  const searchMode = !filtering && term !== "";
  const [query, setQuery] = useDebouncedQuery(term, unsupported);
  // Term of the results behind a folder opened from them: they stay loaded (gcTime 0) for the
  // way back, so a slow server is not searched again. A new search drops them.
  const [parked, setParked] = useState<string | null>(null);
  if (parked !== null && searchMode) setParked(null);
  // A superseded search is aborted by the query's signal when its key changes.
  const search = useDlnaSearch(serverId, searchMode ? query : (parked ?? ""));
  const searchCode = errorCode(search.error);
  if (searchCode && NO_SEARCH_CODES.has(searchCode) && !failed) setFailed(true);
  useEffect(() => {
    if (failed) markNoSearch();
  }, [failed, markNoSearch]);
  return {
    filter,
    inputRef,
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
    parked,
    /** Hides the results at once and keeps them for the way back. */
    park: () => {
      setParked(query);
      setFilter("");
    },
    /** Shows the kept results again, without waiting for the debounce. */
    unpark: () => {
      if (parked === null) return;
      setScope("library");
      setFilter(parked);
      setQuery(parked);
    },
  };
}
type SearchField = ReturnType<typeof useSearchField>;

interface NavOptions {
  focusPath?: boolean;
  serverId: string;
  startObjectId?: string;
  focusObjectId?: string;
  onPathChange?: (objectId: string) => void;
}

/** Where the browser is: start folder, breadcrumb stack, the open folder's query and moves. */
function useFolderNav({
  serverId,
  startObjectId,
  focusObjectId,
  focusPath,
  onPathChange,
}: NavOptions) {
  // Opens at startObjectId (editing a saved preset), else at the root.
  const [start, setStart] = useState(startObjectId ?? "0");
  // null = the start folder's ancestors are still being resolved
  const [stack, setStack] = useState<Crumb[] | null>(start === "0" ? [] : null);
  const [notice, setNotice] = useState(false);
  const [albumError, setAlbumError] = useState<unknown>(null);
  const [noAlbums, setNoAlbums] = useState(false);
  const crumbFocusRef = useRef<CrumbFocus>(focusPath ? "now" : null);
  // The saved object on arrival, after going up the folder the user came from.
  const [focusId, setFocusId] = useState(focusObjectId);
  // Going down starts the next folder at the top, once its first page replaces the dimmed list.
  const toTopRef = useRef(false);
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
    crumbFocusRef.current = "if-lost";
    setStack([]);
    setNotice(true);
    onPathChange?.("0");
  }, [gone, onPathChange]);

  // Going up focuses the folder the way back started from; going down the new folder's name.
  const go = (next: Crumb[]) => {
    const back = path[next.length]?.object_id;
    setStack(next);
    setNotice(false);
    setAlbumError(null);
    setNoAlbums(false);
    crumbFocusRef.current = back ? null : "now";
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
    setNoAlbums(false);
    crumbFocusRef.current = "now";
    setFocusId(undefined);
    toTopRef.current = true;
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
    noAlbums,
    setNoAlbums,
    crumbFocusRef,
    pathPending: stack === null && startPath.isLoading,
    focusId,
    toTopRef,
    go,
    openFolder,
  };
}

/** The element that scrolls the browser: the dialog body, or none on a page. */
function scrollParent(root: HTMLElement | null) {
  let el = root?.parentElement;
  while (el && !/auto|scroll/.test(getComputedStyle(el).overflowY)) el = el.parentElement;
  return el;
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
    const el = scrollParent(rootRef.current);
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
 * Folders that hold only FLAC the speaker cannot play: the listed ones are asked per loaded
 * page; the open one is judged from its tracks once all are loaded, else asked as well.
 */
function useOffFolders(serverId: string, folder: FolderQuery, list: DlnaItem[], objectId: string) {
  const tracks = list.filter((it) => !it.is_container);
  const allOff = tracks.length > 0 && tracks.every(isUnsupportedFlac);
  const complete = !!folder.data && !folder.hasNextPage;
  const batches = (folder.data?.pages ?? [])
    .map((p) =>
      p.items
        .filter((it) => it.is_container)
        .map((it) => it.id)
        .slice(0, PLAYABILITY_BATCH)
    )
    .filter((ids) => ids.length > 0);
  // The loaded tracks of a long folder are all unsupported: only the backend sees the rest.
  const askCurrent = allOff && !complete && !folder.isPlaceholderData;
  if (askCurrent) batches.push([objectId]);
  const unplayable = useFolderPlayability(serverId, batches);
  return {
    listed: unplayable,
    current: complete ? allOff : askCurrent && unplayable.has(objectId),
  };
}

/** The number of titles, as far as it is known: a folder with more pages only counts when it has nothing else. */
function countTracks(loaded: DlnaItem[], more: boolean, total?: number | null): number | undefined {
  const tracks = loaded.filter((it) => !it.is_container).length;
  if (!more) return tracks;
  return tracks === loaded.length ? (total ?? undefined) : undefined;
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
  busyOn,
  focusPath,
  onLeave,
  onAllServers,
  navTarget,
  playMode = false,
  presetNumber,
  playMark,
}: Readonly<Props>) {
  const { t } = useTranslation();
  // A running play start locks every action; the started row shows its progress.
  const locked = busy || playMark?.state === "starting";
  const rowPlay = (id: string) => (playMark?.id === id ? playMark.state : undefined);
  const ctx: RowCtx = {
    playMode,
    busy,
    busyOn,
    locked,
    rowPlay,
    presetNumber,
    onSelect,
    onSaveAs,
  };
  // A pending album lookup is the latest action: the folder's loading state hides meanwhile.
  const [albumBusy, setAlbumBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const nav = useFolderNav({
    serverId,
    startObjectId,
    focusObjectId,
    focusPath,
    onPathChange,
  });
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
  // Where the search was left for a folder: its term, the opened folder and the scroll position.
  const [back, setBack] = useState<{ term: string; id: string; top: number } | null>(null);
  const [restoring, setRestoring] = useState(false);
  // The opened folder's row takes the focus once; a changed search ends that.
  if (restoring && (!searchMode || field.term !== back?.term)) setRestoring(false);
  useLayoutEffect(() => {
    const el = restoring && back ? scrollParent(rootRef.current) : null;
    if (el && back) el.scrollTop = back.top;
  }, [restoring, back]);
  const openFromSearch = (id: string) => {
    setBack({ term: field.term, id, top: scrollParent(rootRef.current)?.scrollTop ?? 0 });
    setRestoring(false);
    field.park();
    nav.openFolder(id);
  };
  const backToSearch = () => {
    field.unpark();
    // A folder still loading must not clear the restored term when it shows.
    setFilterFolder(objectId);
    setRestoring(true);
  };
  const needle = field.filtering ? field.term.toLowerCase() : "";
  const paging = useFolderPaging(folder, { searchMode, stale, needle, focusId: nav.focusId });
  useScrollToTop(rootRef, nav.toTopRef, stale, folder.data);

  // A folder opened from the search results: the way back and the way up sit side by side.
  const inOpenedFolder = field.parked !== null && !searchMode;
  const list = uniqueItems(folder.data?.pages);
  const shown = matchItems(list, needle);
  // The filter covers every page: it has no match only once all of them are loaded.
  const noMatches =
    !searchMode &&
    list.length > 0 &&
    shown.length === 0 &&
    (!paging.hasNextPage || paging.pageFailed);
  const current = path.at(-1);
  const wholeFolder =
    current?.object_id === objectId && !stale && !needle
      ? list.find((it) => !it.is_container)
      : undefined;
  const total = folder.data?.pages.at(-1)?.total_matches;
  const trackCount = countTracks(list, paging.hasNextPage, total);
  const off = useOffFolders(serverId, folder, list, objectId);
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
        onNoAlbums={() => nav.setNoAlbums(true)}
        crumbFocusRef={nav.crumbFocusRef}
        pathPending={nav.pathPending}
        hideUp={inOpenedFolder}
      />
      <AlbumError error={nav.albumError} />
      {inOpenedFolder && (
        <div className="dlb-ctx">
          <button type="button" className="btn btn-secondary dlb-ret" onClick={backToSearch}>
            {Icon.Search(18)} {t("dlna.search.back")}
          </button>
          {path.length > 0 && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => nav.go(path.slice(0, -1))}
            >
              {Icon.ArrowUp(18)} {t("dlna.search.up")}
            </button>
          )}
        </div>
      )}
      {list.length > 0 && <FilterSection serverId={serverId} field={field} onLeave={onLeave} />}
      {/* Always mounted, so that a screen reader hears its text when it appears. */}
      <output className={noMatches ? "dlb-empty" : "dlb-status ui-small"}>
        {noMatches ? t("dlna.browser.noMatches") : nav.noAlbums && t("dlna.album.none")}
      </output>
      {noMatches && !field.unsupported && (
        <button
          type="button"
          className="btn btn-outline dlb-widen"
          onClick={() => {
            // the button leaves with the switch: go on in the field
            field.inputRef.current?.focus();
            field.setScope("library");
          }}
        >
          {Icon.Search(18)} {t("dlna.search.searchLibrary")}
        </button>
      )}
      {nav.notice && <ObjectGoneNote />}
      {searchMode ? (
        <SearchView
          field={field}
          ctx={ctx}
          focusId={restoring ? back?.id : undefined}
          onOpen={openFromSearch}
        />
      ) : (
        <FolderView
          folder={folder}
          startLoading={nav.startPath.isLoading}
          albumBusy={albumBusy}
          gone={nav.gone}
          code={nav.code}
          list={list}
          shown={shown}
          current={current}
          wholeFolder={wholeFolder}
          trackCount={trackCount}
          currentOff={!!wholeFolder && off.current}
          offFolders={off.listed}
          path={path}
          objectId={objectId}
          stale={stale}
          focusId={nav.focusId}
          go={nav.go}
          ctx={ctx}
        />
      )}
      <Pager
        paging={paging}
        code={nav.code}
        fetchNextPage={() => void folder.fetchNextPage()}
        isFetchingNextPage={folder.isFetchingNextPage}
        loaded={list.length}
        total={total}
      />
    </div>
  );
}
