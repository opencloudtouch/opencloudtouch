import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { useQueryClient } from "@tanstack/react-query";
import { HAS_TUNEIN_SUPPORT } from "../config/capabilities";
import { getErrorMessage, isApiErrorInstance, parseApiError } from "../api/types";
import { getAvatarColor, getStationInitials } from "../utils/stationAvatar";
import StationDetail, { type StationDetailData } from "./StationDetail";
import Modal from "./Modal";
import DlnaPane from "./dlna/DlnaPane";
import { PlayingBadge, type PlayMark } from "./dlna/DlnaBrowser";
import type { DlnaSaveRequest } from "../api/dlna";
import type { PresetSourceTab } from "../api/presets";
import { nativeServersQuery } from "../hooks/useDlna";
import { Icon } from "./Icon";
import "./RadioSearch.css";
import { userErrorMessage } from "../utils/errorMessages";
import { playItem, type NowPlayingState } from "../api/devices";
import { START_TIMEOUT_MS } from "../hooks/useSettledPresetState";
import { getDeviceActionError } from "../utils/apiErrors";

export interface RadioStation {
  stationuuid: string;
  name: string;
  country: string;
  url?: string;
  homepage?: string;
  favicon?: string;
  // Add other station properties as needed
}

interface RawStationData {
  uuid: string;
  name: string;
  country: string;
  url?: string;
  homepage?: string;
  favicon?: string;
}

interface ExistingPreset {
  station_uuid?: string;
  station_name: string;
  station_url?: string;
  station_favicon?: string;
  source_account?: string | null;
  dlna?: boolean;
  source_tab?: PresetSourceTab;
}

interface RadioSearchProps {
  /** Gets the station and the tab it was picked in, so the edit button reopens that tab.
   * presetNumber: the slot picked in play mode ("Save as preset"); absent in preset mode. */
  onStationSelect: (
    station: RadioStation,
    sourceTab: PresetSourceTab,
    presetNumber?: number
  ) => void | Promise<void>;
  isOpen: boolean;
  onClose?: () => void;
  onDelete?: () => void | Promise<void>;
  presetNumber?: number | null;
  hasExistingPreset?: boolean;
  existingPreset?: ExistingPreset | null;
  /** Enables the DLNA tab; onDlnaSave gets the selection and the dialog closes (the page saves). */
  deviceId?: string;
  onDlnaSave?: (request: DlnaSaveRequest) => void;
  /** Name of the speaker to play on: opens the play mode, which plays at once and writes no preset. */
  playOn?: string | null;
  /** The speaker's live report: a play start shows "playing" only once the speaker plays the item. */
  nowPlaying?: NowPlayingState | null;
  /** The speaker's latest source error; a new one ends a play start as failed (`notSetUp` adds a hint). */
  sourceError?: unknown;
  /** Called when the speaker accepted a play request, to read its state at once. */
  onPlayStarted?: () => void;
  /** The speaker's presets by slot: the play mode's slot picker warns before replacing one. */
  presets?: Readonly<Record<number, { station_name: string } | undefined>>;
}

const SLOTS = [1, 2, 3, 4, 5, 6];

/** A failed save next to the action that started it: what failed, that the preset stays, Retry. */
function SaveError({ message, onRetry }: Readonly<{ message: string; onRetry?: () => void }>) {
  const { t } = useTranslation();
  return (
    <div className="wz-status wz-status--error rs-save-error" role="alert">
      <span className="wz-icon" aria-hidden="true">
        {Icon.CircleX(20)}
      </span>
      <div className="wz-status-body">
        <span className="wz-status-text">{message}</span>
      </div>
      {onRetry && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>
          {Icon.Rotate(16)} {t("common.retry")}
        </button>
      )}
    </div>
  );
}

/** Play mode's "Save as preset": six slots; the native modal dialog traps the focus, Esc cancels. */
function SlotPicker({
  title,
  presets,
  onPick,
  onCancel,
  saving = false,
  error,
  onRetry,
}: Readonly<{
  title: string;
  presets: RadioSearchProps["presets"];
  onPick: (presetNumber: number) => void;
  onCancel: () => void;
  /** A save runs: the pressed slot shows the progress, every slot ignores further presses. */
  saving?: boolean;
  /** The save failed: shown inline above the slots, with Retry. */
  error?: string | null;
  onRetry?: () => void;
}>) {
  const { t } = useTranslation();
  const [pressed, setPressed] = useState<number | null>(null);
  return (
    <Modal
      open
      onClose={onCancel}
      size="sm"
      labelledBy="pn-sheet-t"
      panelData={{ "data-sheet": "" }}
    >
      <div className="pn-sheet-head">
        <div>
          <h3 id="pn-sheet-t" className="dlg-title">
            {t("browse.pickSlot")}
          </h3>
          <p className="dlg-sub">{title}</p>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-icon dlg-close"
          aria-label={t("common.cancel")}
          onClick={onCancel}
        >
          {Icon.X(22)}
        </button>
      </div>
      {error && <SaveError message={error} onRetry={onRetry} />}
      <ul className="pn-slots">
        {SLOTS.map((n) => {
          const name = presets?.[n]?.station_name;
          const state = t(name ? "browse.slotOverwrite" : "browse.slotEmpty");
          const slotName = t("player.dlna.preset", { number: n });
          const busy = saving && pressed === n;
          return (
            <li key={n}>
              <button
                type="button"
                className="pn-slot"
                aria-label={[slotName, name, busy ? t("presets.saving") : state]
                  .filter(Boolean)
                  .join(", ")}
                aria-busy={busy || undefined}
                // Locked but focusable while a save runs: the focus stays on the pressed slot.
                aria-disabled={saving || undefined}
                data-autofocus={n === 1 || undefined}
                onClick={() => {
                  if (saving) return;
                  setPressed(n);
                  onPick(n);
                }}
              >
                <span className="pn-slot-no">
                  {busy ? <span className="spinner-small" aria-hidden="true" /> : n}
                </span>
                <span className="pn-slot-name">
                  <span>{name ?? slotName}</span>
                  <span className={name ? "ui-small pn-slot-warn" : "ui-small"}>
                    {busy ? t("presets.saving") : state}
                  </span>
                </span>
                {name && (
                  <span className="pn-slot-warn" aria-hidden="true">
                    {Icon.Alert(20)}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}

type PlayRequest = Parameters<typeof playItem>[1];

type PlayStatus =
  /** `key` names the started row. `name` is set once the speaker accepted the item: the name it
   * reports while playing it; a DLNA item is matched by its `location` instead, like preset rows.
   * `buffered`: the speaker reported BUFFERING since the click. Only a PLAY_STATE after it counts:
   * before it the speaker still reports the old item (a restart of the playing station), and a DLNA
   * start sends an early PLAY_STATE before its BUFFERING (measured on an ST10, 2026-12-09). */
  | { state: "starting"; key: string; name?: string; location?: string; buffered?: boolean }
  | { state: "playing"; key: string; name: string }
  | { state: "failed"; key: string; message: string };

/** The speaker plays the accepted item: a DLNA item by its location, a station by its name. */
function speakerPlays(play: PlayStatus | null, np: NowPlayingState | null | undefined): boolean {
  if (play?.state !== "starting" || !play.name || np?.state !== "PLAY_STATE") return false;
  return play.location ? !!np.dlna && np.location === play.location : np.station_name === play.name;
}

function playMarkOf(play: PlayStatus | null): PlayMark | undefined {
  if (play?.state === "starting") return { id: play.key, state: "starting" };
  if (play?.state === "playing") return { id: play.key, state: "now" };
  if (play?.state === "failed") return { id: play.key, state: "failed" };
  return undefined;
}

/** Ends a running start as failed: a DLNA item (matched by location) gets the format limit. */
function failedStart(play: PlayStatus | null, t: TFunction, notSetUp = false): PlayStatus | null {
  if (play?.state !== "starting") return play;
  const message = t(play.location ? "browse.failedFormat" : "browse.failedText");
  return { state: "failed", key: play.key, message: withSetUpHint(message, t, notSetUp) };
}

/** A speaker whose margeURL is not this OCT cannot play OCT's items: say how to fix it. */
function withSetUpHint(message: string, t: TFunction, notSetUp: boolean): string {
  return notSetUp ? `${message} ${t("browse.notSetUp")}` : message;
}

/** The speaker accepted the item: the row keeps "starting" until the speaker reports it. */
function startedPlay(
  p: PlayStatus | null,
  key: string,
  name: string,
  location: string | undefined
): PlayStatus | null {
  return p?.state === "starting" ? { ...p, key, name, location } : p;
}

function failedPlay(t: TFunction, err: unknown, key: string): PlayStatus {
  const notSetUp = isApiErrorInstance(err) && err.code === "speaker_not_set_up";
  const message = getDeviceActionError(t, err, "browse.failedText");
  return { state: "failed", key, message: withSetUpHint(message, t, notSetUp) };
}

/** Accepted is not audible: "playing" waits for the speaker's PLAY_STATE of the requested item. */
function settlePlay(play: PlayStatus | null, np: NowPlayingState | null | undefined) {
  if (play?.state !== "starting") return play;
  const buffered = play.buffered || np?.state === "BUFFERING_STATE";
  if (play.name && buffered && speakerPlays(play, np))
    return { state: "playing" as const, key: play.key, name: play.name };
  return buffered && !play.buffered ? { ...play, buffered } : play;
}

/** `streamUrl` may still resolve (TuneIn); null means the station has no playable URL. */
async function radioRequest(
  name: string,
  streamUrl: () => string | null | Promise<string | null>,
  logo?: string
): Promise<PlayRequest> {
  const url = await streamUrl();
  if (!url) throw new Error("No stream URL");
  return { kind: "radio", name, stream_url: url, ...(logo ? { logo_url: logo } : {}) };
}

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "";

function getApiBaseUrl(): string {
  if (typeof window !== "undefined") {
    const cypress = (window as { Cypress?: { expose?: (key: string) => unknown } }).Cypress;
    const apiUrl = cypress?.expose?.("apiUrl");
    if (typeof apiUrl === "string" && apiUrl.length > 0) {
      return apiUrl.replace(/\/api\/?$/, "");
    }
  }

  return API_BASE_URL;
}

type SearchType = "name" | "country" | "tag";
type RadioProviderType = "radiobrowser" | "tunein";
type SearchMode = "provider" | "manual" | "dlna";

function isValidHttpUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

const RESULTS_PER_PAGE = 10;

const SEARCH_TYPES: { value: SearchType }[] = [
  { value: "name" },
  { value: "country" },
  { value: "tag" },
];

const ALL_PROVIDERS: { value: RadioProviderType; label: string }[] = [
  { value: "tunein", label: "TuneIn" },
  { value: "radiobrowser", label: "RadioBrowser" },
];

const PROVIDERS = HAS_TUNEIN_SUPPORT
  ? ALL_PROVIDERS
  : ALL_PROVIDERS.filter((p) => p.value !== "tunein");

function normalizeStations(data: { stations?: unknown } | null | undefined): RadioStation[] {
  const stations: RawStationData[] = Array.isArray(data?.stations) ? data.stations : [];
  return stations.map((station) => ({
    stationuuid: station.uuid,
    name: station.name,
    country: station.country,
    url: station.url,
    homepage: station.homepage,
    favicon: station.favicon,
  }));
}

/** Drops the pending debounce timer and aborts the in-flight search request. */
function cancelPendingSearch(
  debounceRef: { current: number | null },
  abortRef: { current: AbortController | null }
) {
  if (debounceRef.current !== null) {
    window.clearTimeout(debounceRef.current);
  }
  abortRef.current?.abort();
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

type StationPage =
  | { ok: true; stations: RadioStation[]; hasMore: boolean }
  | { ok: false; message: string | null };

/** Fetches one page of search results; a failed response yields the user-facing API error message, if any. */
async function fetchStationPage(
  searchQuery: string,
  type: SearchType,
  provider: RadioProviderType,
  offset: number,
  signal: AbortSignal
): Promise<StationPage> {
  const response = await fetch(
    `${getApiBaseUrl()}/api/radio/search?q=${encodeURIComponent(searchQuery)}&search_type=${type}&limit=${RESULTS_PER_PAGE}&offset=${offset}&provider=${provider}`,
    { signal }
  );

  if (!response.ok) {
    // Parse standardized error response (RFC 7807)
    const apiError = await parseApiError(response);
    console.error("Radio search failed:", apiError || response);
    return { ok: false, message: apiError ? getErrorMessage(apiError) : null };
  }

  const data = await response.json();
  return { ok: true, stations: normalizeStations(data), hasMore: data?.has_more === true };
}

/** One page for the list: a failure yields its message; null when a newer search aborted it. */
async function loadPage(
  t: TFunction,
  label: string,
  ...args: Parameters<typeof fetchStationPage>
): Promise<StationPage | null> {
  try {
    const page = await fetchStationPage(...args);
    return page.ok ? page : { ok: false, message: page.message ?? t("presets.searchFailed") };
  } catch (err) {
    if (isAbortError(err)) return null;
    console.error(label, err);
    return { ok: false, message: userErrorMessage(err) };
  }
}

/** True for a non-empty value that is not a valid http(s) URL. */
function isInvalidUrlInput(value: string): boolean {
  return value.trim() !== "" && !isValidHttpUrl(value);
}

/** Keeps the id of an existing manual preset so editing it replaces the entry instead of adding one. */
function getManualStationUuid(preset: RadioSearchProps["existingPreset"]): string {
  return preset?.station_uuid?.startsWith("manual-") ? preset.station_uuid : `manual-${Date.now()}`;
}

/** True for a preset entered as stream URL; it reopens in the stream URL tab. */
function isStreamPreset(preset: RadioSearchProps["existingPreset"]): boolean {
  return preset?.source_tab === "stream" || !!preset?.station_uuid?.startsWith("manual-");
}

/** Stream URL tab fields of a radio preset, so the user sees where it plays from; empty for none or DLNA. */
function getManualPresetFields(preset: RadioSearchProps["existingPreset"]) {
  if (!preset || preset.dlna) return { url: "", name: "", favicon: "" };
  return {
    url: preset.station_url ?? "",
    name: preset.station_name,
    favicon: preset.station_favicon ?? "",
  };
}

/** The tab a preset reopens in: its stream URL, DLNA, else the providers. */
function presetMode(preset: RadioSearchProps["existingPreset"]): SearchMode {
  if (isStreamPreset(preset)) return "manual";
  return preset?.dlna ? "dlna" : "provider";
}

/** The provider a preset was saved from, if it still exists. */
function presetProvider(preset: RadioSearchProps["existingPreset"]): RadioProviderType | undefined {
  return PROVIDERS.find((p) => p.value === preset?.source_tab)?.value;
}

/** Stream URL the speaker would play for a TuneIn station, or null when it cannot be resolved. */
async function resolveTuneinStreamUrl(
  stationId: string,
  signal: AbortSignal
): Promise<string | null> {
  if (!stationId) return null;
  try {
    const response = await fetch(
      `${getApiBaseUrl()}/bmx/tunein/v1/playback/station/${encodeURIComponent(stationId)}`,
      { signal }
    );
    if (!response.ok) return null;
    const data: { audio?: { streamUrl?: unknown } } | null = await response.json();
    const url = data?.audio?.streamUrl;
    return typeof url === "string" && url ? url : null;
  } catch {
    return null;
  }
}

/** Stream URL the speaker plays for a station: its own, else a TuneIn one resolved on demand. */
function stationStreamUrl(station: RadioStation, provider: RadioProviderType) {
  if (station.url) return station.url;
  return provider === "tunein"
    ? resolveTuneinStreamUrl(station.stationuuid, new AbortController().signal)
    : null;
}

function saveErrorKey(err: unknown): string {
  return getErrorMessage(err) === "Stream URL is not reachable"
    ? "presets.manualStreamUnreachable"
    : "presets.manualStreamSaveFailed";
}

interface SourceSwitchProps {
  readonly query: string;
  readonly searchType: SearchType;
  readonly searchMode: SearchMode;
  readonly radioProvider: RadioProviderType;
  readonly onSearch: (query: string, provider: RadioProviderType, type: SearchType) => void;
  readonly onModeChange: (mode: SearchMode) => void;
  readonly onProviderChange: (provider: RadioProviderType) => void;
  readonly onManualMode: () => void;
  readonly onDlnaMode?: () => void;
}

/** The primary switch: one joined segmented control for the providers, the stream URL and DLNA. */
function SourceSwitch({
  query,
  searchType,
  searchMode,
  radioProvider,
  onSearch,
  onModeChange,
  onProviderChange,
  onManualMode,
  onDlnaMode,
}: Readonly<SourceSwitchProps>) {
  const { t } = useTranslation();
  const canSearch = query.trim().length >= 2;

  return (
    <fieldset className="rs-src" aria-label={t("presets.providerGroup")}>
      {PROVIDERS.map((p) => (
        <button
          key={p.value}
          type="button"
          aria-pressed={searchMode === "provider" && radioProvider === p.value}
          onClick={() => {
            onModeChange("provider");
            onProviderChange(p.value);
            if (canSearch) onSearch(query, p.value, searchType);
          }}
        >
          {p.label}
        </button>
      ))}
      <button
        type="button"
        data-test="manual-stream-mode"
        aria-pressed={searchMode === "manual"}
        onClick={onManualMode}
      >
        {t("presets.manualStreamMode")}
      </button>
      {onDlnaMode && (
        <button
          type="button"
          data-test="dlna-mode"
          aria-pressed={searchMode === "dlna"}
          onClick={onDlnaMode}
        >
          {t("dlna.pane.tab")}
        </button>
      )}
    </fieldset>
  );
}

interface SearchTypeTabsProps {
  readonly searchType: SearchType;
  readonly onChange: (type: SearchType) => void;
}

/** Name / country / genre as underlined text tabs; only the providers search this way. */
function SearchTypeTabs({ searchType, onChange }: Readonly<SearchTypeTabsProps>) {
  const { t } = useTranslation();
  const labelId = useId();

  return (
    <div className="rs-sub">
      <span id={labelId} className="rs-sub-label">
        {t("presets.searchTypeGroup")}
      </span>
      <fieldset className="rs-sub-seg" aria-labelledby={labelId}>
        {SEARCH_TYPES.map((st) => (
          <button
            key={st.value}
            type="button"
            aria-pressed={searchType === st.value}
            onClick={() => onChange(st.value)}
          >
            {t(`presets.searchTypeLabel.${st.value}`)}
          </button>
        ))}
      </fieldset>
    </div>
  );
}

interface SearchResultsProps {
  readonly error: string | null;
  readonly loading: boolean;
  readonly results: RadioStation[];
  readonly query: string;
  readonly hasMore: boolean;
  readonly loadingMore: boolean;
  readonly pageError: string | null;
  readonly savedStation?: ExistingPreset | null;
  /** The slot the edited preset is in, named on the saved station's marker. */
  readonly savedPresetNumber?: number | null;
  /** Opens a station's detail; `scrollTop` is the list's position, restored on the way back. */
  readonly onOpenDetail: (stationUuid: string, scrollTop: number) => void;
  /** The row to return to after the detail view: its station and the list's scroll position. */
  readonly returnTo?: ReturnTarget | null;
  readonly onReturned?: () => void;
  readonly onLoadMore: () => void;
  /** Runs the failed first page again. */
  readonly onRetry: () => void;
  /** Play mode: each row gets a Play button; the name still opens the detail view. */
  readonly onPlay?: (station: RadioStation) => void;
  /** Play mode: "Save as preset" next to Play. */
  readonly onSave?: (station: RadioStation) => void;
  readonly playMark?: PlayMark;
}

/** True for the result the edited preset was saved from: same uuid or same stream URL, never by name alone. */
function isSavedStation(station: RadioStation, preset: ExistingPreset | null | undefined): boolean {
  if (!preset || preset.dlna) return false;
  return (
    station.stationuuid === preset.station_uuid ||
    (!!station.url && station.url === preset.station_url)
  );
}

interface ReturnTarget {
  uuid: string;
  scrollTop: number;
}

/** The element itself or its nearest ancestor that scrolls vertically; null for the viewport. */
function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let node = el; node; node = node.parentElement) {
    if (/(auto|scroll|overlay)/.test(getComputedStyle(node).overflowY)) return node;
  }
  return null;
}

const scrollIntoList = (el: HTMLButtonElement | null) => el?.scrollIntoView({ block: "nearest" });

/** Scrollable result list with loading, error and empty states. */
function SearchResults({
  error,
  loading,
  results,
  query,
  hasMore,
  loadingMore,
  pageError,
  savedStation,
  savedPresetNumber,
  onOpenDetail,
  returnTo,
  onReturned,
  onLoadMore,
  onRetry,
  onPlay,
  onSave,
  playMark,
}: Readonly<SearchResultsProps>) {
  const { t } = useTranslation();
  const listRef = useRef<HTMLElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  // A failed page stops the auto-load: the retry button below loads it on demand.
  const autoLoad = hasMore && !loadingMore && !pageError;
  const savedUuid = results.find((s) => isSavedStation(s, savedStation))?.stationuuid;
  // The latest callback, so a re-render does not start a new observer (each one reports at once).
  const loadMoreRef = useRef(onLoadMore);
  useEffect(() => {
    loadMoreRef.current = onLoadMore;
  }, [onLoadMore]);
  useEffect(() => {
    const el = sentinelRef.current;
    // shortcut: browsers without IntersectionObserver get no further pages, add a fallback if one is supported
    if (!el || !autoLoad || typeof IntersectionObserver === "undefined") return;
    let fired = false;
    const io = new IntersectionObserver(
      (entries) => {
        // One page per intersection: the next observer starts once that page has loaded.
        if (fired || !entries.some((e) => e.isIntersecting)) return;
        fired = true;
        io.disconnect();
        loadMoreRef.current();
      },
      // On short screens the list does not scroll (the dialog does): observe the element that scrolls.
      { root: scrollParent(listRef.current), rootMargin: "200px" }
    );
    io.observe(el);
    return () => io.disconnect();
    // A new page (more rows) starts a new observer, even when loadingMore flipped within one render.
  }, [autoLoad, results.length]);

  // Back from a detail view: the list remounts, so restore its scroll position and focus the row
  // that opened the detail (its open button), or the list when that row is gone.
  const returnRef = useRef(returnTo);
  useLayoutEffect(() => {
    const target = returnRef.current;
    const list = listRef.current;
    if (!target || !list) return;
    returnRef.current = null;
    list.scrollTop = target.scrollTop;
    const row = Array.from(list.querySelectorAll<HTMLElement>("[data-uuid]")).find(
      (el) => el.dataset.uuid === target.uuid
    );
    (row ?? list).focus({ preventScroll: true });
    onReturned?.();
  }, [onReturned]);

  const openDetail = (uuid: string) => onOpenDetail(uuid, listRef.current?.scrollTop ?? 0);
  const searchable = query.trim().length >= 2;
  const savedMarker = savedPresetNumber
    ? t("presets.savedRowMarker", { number: savedPresetNumber })
    : t("presets.savedRowMarkerNoNumber");

  return (
    <section
      ref={listRef}
      className="rs-results rs-scroll"
      tabIndex={0} // NOSONAR(S6845): scrollable region must be keyboard-focusable (WCAG 2.1.1)
      aria-label={t("presets.searchResults")}
    >
      {error && (
        <div className="wz-status wz-status--error" role="alert">
          <span className="wz-icon" aria-hidden="true">
            {Icon.CircleX(20)}
          </span>
          <div className="wz-status-body">
            <p className="search-error">{error}</p>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              // The button leaves with the retry: keep the focus in the list.
              listRef.current?.focus({ preventScroll: true });
              onRetry();
            }}
          >
            {Icon.Rotate(16)} {t("common.retry")}
          </button>
        </div>
      )}
      {/* No live region here: the dialog's persistent status announces the settled result. */}
      {loading && (
        <div className="rs-note">
          <span className="spinner-small rs-spinner" aria-hidden="true" />
          {t("presets.searchLoading")}
        </div>
      )}
      {/* Below 2 characters (spaces do not count) nothing is searched: the hint, never "no stations". */}
      {!loading && !error && results.length === 0 && !searchable && (
        <div className="rs-note rs-note--hint">
          {Icon.Search(20)}
          <span>{t("presets.searchHint")}</span>
        </div>
      )}
      {!loading && !error && results.length === 0 && searchable && (
        <div className="rs-note">{t("presets.searchEmpty")}</div>
      )}
      {results.map((station) => {
        const face = (
          <>
            <div className="rs-logo">
              {station.favicon ? (
                <img
                  src={station.favicon}
                  alt=""
                  className="rs-favicon"
                  onError={(e) => {
                    (e.target as HTMLImageElement).style.display = "none";
                    const parent = (e.target as HTMLImageElement).parentElement;
                    if (parent) {
                      const fb = parent.querySelector(".rs-avatar") as HTMLElement;
                      if (fb) fb.style.display = "flex";
                    }
                  }}
                />
              ) : null}
              <span
                className="rs-avatar"
                style={{
                  backgroundColor: getAvatarColor(station.name),
                  display: station.favicon ? "none" : "flex",
                }}
              >
                {getStationInitials(station.name)}
              </span>
            </div>
            <div className="rs-info">
              <div className="rs-name">{station.name}</div>
              {playMark?.id === station.stationuuid && <PlayingBadge state={playMark.state} />}
              <div className="rs-country">{station.country}</div>
            </div>
          </>
        );
        const starting = playMark?.state === "starting";
        const mark = playMark?.id === station.stationuuid ? playMark.state : undefined;
        return onPlay ? (
          <div key={station.stationuuid} className="rs-item rs-item--play" data-play={mark}>
            <button
              type="button"
              className="rs-open"
              data-uuid={station.stationuuid}
              onClick={() => openDetail(station.stationuuid)}
            >
              {face}
            </button>
            <span className="dlb-acts">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                aria-label={t("browse.playLabel", { title: station.name })}
                aria-busy={mark === "starting" || undefined}
                // The started button stays focusable (aria-disabled): the focus remains on it.
                aria-disabled={mark === "starting" || undefined}
                disabled={starting && mark !== "starting"}
                onClick={mark === "starting" ? undefined : () => onPlay(station)}
              >
                {mark === "starting" ? (
                  <span className="spinner-small" aria-hidden="true" />
                ) : (
                  Icon.Play(18)
                )}
                <span className="dlb-lbl">{t("browse.play")}</span>
              </button>
              {onSave && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  aria-label={t("browse.saveLabel", { title: station.name })}
                  disabled={starting}
                  onClick={() => onSave(station)}
                >
                  {Icon.Save(18)}
                  <span className="dlb-lbl">{t("browse.saveAsPreset")}</span>
                </button>
              )}
            </span>
          </div>
        ) : (
          <button
            key={station.stationuuid}
            className="rs-item"
            aria-current={station.stationuuid === savedUuid ? "true" : undefined}
            ref={station.stationuuid === savedUuid ? scrollIntoList : undefined}
            data-uuid={station.stationuuid}
            onClick={() => openDetail(station.stationuuid)}
          >
            {face}
            {station.stationuuid === savedUuid && (
              <span className="ui-badge ui-badge--info ui-badge--small rs-saved">
                <span className="ui-badge-icon" aria-hidden="true">
                  {Icon.Check(14)}
                </span>
                {savedMarker}
              </span>
            )}
            <span className="rs-chevron" aria-hidden="true">
              {Icon.ChevronRight(20)}
            </span>
          </button>
        );
      })}
      {loadingMore && (
        <div className="rs-note" role="status" aria-live="polite">
          <span className="spinner-small rs-spinner" aria-hidden="true" />
          {t("presets.loadingMore")}
        </div>
      )}
      {pageError && (
        <div className="rs-note rs-note--retry" role="alert">
          <span>{pageError}</span>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              // The button leaves with the retry: keep the focus in the list.
              listRef.current?.focus({ preventScroll: true });
              onLoadMore();
            }}
          >
            {Icon.Rotate(16)} {t("common.retry")}
          </button>
        </div>
      )}
      {hasMore && !pageError && <div ref={sentinelRef} aria-hidden="true" />}
    </section>
  );
}

/** Fixed status area of the play mode: the content above never moves when the state changes. */
function PlayDock({
  device,
  play,
  onRetry,
}: Readonly<{ device: string; play: PlayStatus | null; onRetry: () => void }>) {
  const { t } = useTranslation();
  if (play?.state === "failed") {
    return (
      <div className="rs-dock">
        <div className="wz-status wz-status--error" role="alert">
          <span className="wz-icon" aria-hidden="true">
            {Icon.CircleX(22)}
          </span>
          <div className="wz-status-body">
            <span className="wz-status-title">{t("browse.failedTitle")}</span>
            <span className="wz-status-text">{play.message}</span>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>
            {Icon.Rotate(16)} {t("common.retry")}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="rs-dock" role="status" aria-live="polite">
      {play?.state === "playing" ? (
        <div className="wz-status wz-status--success">
          <span className="wz-icon" aria-hidden="true">
            {Icon.Check(22)}
          </span>
          <div className="wz-status-body">
            <span className="wz-status-title">{t("browse.nowPlayingOn", { device })}</span>
            <span className="wz-status-text">{play.name}</span>
          </div>
        </div>
      ) : (
        <div className="rs-dock-line">
          {play ? (
            <span className="wz-spinner" aria-hidden="true" />
          ) : (
            <span className="rs-dock-info" aria-hidden="true">
              {Icon.Info(20)}
            </span>
          )}
          <span className={play ? "rs-dock-title" : "ui-small"}>
            {play ? t("browse.starting", { device }) : t("browse.idleHint")}
          </span>
        </div>
      )}
    </div>
  );
}

/** Loads the quick media server list while the dialog is open, so the DLNA tab shows it at once. */
function PrefetchDlnaServers({ deviceId }: Readonly<{ deviceId: string }>) {
  const queryClient = useQueryClient();
  useEffect(() => {
    void queryClient.prefetchQuery(nativeServersQuery(deviceId, false));
  }, [queryClient, deviceId]);
  return null;
}

/** The preset as it was when the dialog opened: a refetched or pushed preset list hands in a
 * new object, which must not reset the user's tab and input. */
function useOpenedPreset(isOpen: boolean, livePreset: RadioSearchProps["existingPreset"]) {
  const [opened, setOpened] = useState<{ preset: typeof livePreset } | null>(null);
  if (isOpen && !opened) setOpened({ preset: livePreset });
  if (!isOpen && opened) setOpened(null);
  return opened ? opened.preset : livePreset;
}

/** The play start's status: "playing" waits for the speaker; a timeout or source error fails it. */
function usePlayStatus(nowPlaying: NowPlayingState | null | undefined, sourceError: unknown) {
  const { t } = useTranslation();
  const [play, setPlay] = useState<PlayStatus | null>(null);
  const settled = settlePlay(play, nowPlaying);
  if (settled !== play) setPlay(settled);
  const playStarting = play?.state === "starting";
  useEffect(() => {
    if (!playStarting) return;
    const timer = setTimeout(() => setPlay((p) => failedStart(p, t)), START_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [playStarting, t]);
  // Only a new source error ends a start; one already shown before the click does not.
  useEffect(() => {
    if (!sourceError) return;
    const notSetUp = (sourceError as { notSetUp?: boolean }).notSetUp === true;
    setPlay((p) => failedStart(p, t, notSetUp));
  }, [sourceError, t]);
  return { play, setPlay, playStarting };
}

interface PlayStartOptions {
  deviceId?: string;
  setPlay: Dispatch<SetStateAction<PlayStatus | null>>;
  onPlayStarted?: () => void;
}

/** Starts a play request on the speaker and retries the last one. */
function usePlayStart({ deviceId, setPlay, onPlayStarted }: PlayStartOptions) {
  const { t } = useTranslation();
  // The last start, for "Retry": its row, its request and the button that started it.
  const lastStartRef = useRef<{
    key: string;
    request: () => PlayRequest | Promise<PlayRequest>;
    trigger: Element | null;
  } | null>(null);

  /** `key` names the started row; the request may still resolve (a TuneIn stream URL). */
  const startPlay = async (
    key: string,
    request: () => PlayRequest | Promise<PlayRequest>,
    trigger = document.activeElement
  ) => {
    if (!deviceId) return;
    lastStartRef.current = { key, request, trigger };
    setPlay({ state: "starting", key });
    try {
      const body = await request();
      const item = await playItem(deviceId, body);
      const location = body.kind === "dlna" ? item.location : undefined;
      setPlay((p) => startedPlay(p, key, item.name, location));
      onPlayStarted?.();
    } catch (err) {
      setPlay(failedPlay(t, err, key));
    }
  };

  // Focus rule: the retried row's button takes the focus back, the retry button leaves.
  const retryPlay = () => {
    const last = lastStartRef.current;
    if (!last) return;
    if (last.trigger instanceof HTMLElement && last.trigger.isConnected) last.trigger.focus();
    void startPlay(last.key, last.request, last.trigger);
  };

  const handlePlay = (
    key: string,
    name: string,
    streamUrl: () => string | null | Promise<string | null>,
    logo?: string
  ) => void startPlay(key, () => radioRequest(name, streamUrl, logo));

  return { startPlay, retryPlay, handlePlay };
}

/** The result count for the live region; with more pages the count is a lower bound. */
function countText(t: TFunction, count: number, hasMore: boolean, query: string): string {
  const q = query.trim();
  return hasMore
    ? t("presets.searchResultCountMore", { count, query: q })
    : t("presets.searchResultCount", { count, query: q });
}

/** The provider search: query, debounced results, paging and the state of both requests. */
function useStationSearch() {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<RadioStation[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchType, setSearchType] = useState<SearchType>("name");
  const [radioProvider, setRadioProvider] = useState<RadioProviderType>(
    HAS_TUNEIN_SUPPORT ? "tunein" : "radiobrowser"
  );
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  // Text of the dialog's persistent live region: the settled result count, never per keystroke.
  const [announcement, setAnnouncement] = useState("");
  const debounceRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const handleSearch = (
    searchQuery: string,
    provider: RadioProviderType = radioProvider,
    type: SearchType = searchType,
    delay = 500
  ) => {
    setQuery(searchQuery);
    setAnnouncement("");
    setError(null);
    setPageError(null);
    setOffset(0);
    setHasMore(false);
    if (searchQuery.trim().length < 2) {
      setResults([]);
      setLoading(false);
      cancelPendingSearch(debounceRef, abortRef);
      return;
    }

    setLoading(true);
    cancelPendingSearch(debounceRef, abortRef);

    debounceRef.current = window.setTimeout(async () => {
      const controller = new AbortController();
      abortRef.current = controller;
      const page = await loadPage(
        t,
        "Radio search error:",
        searchQuery,
        type,
        provider,
        0,
        controller.signal
      );
      if (page?.ok) {
        setResults(page.stations);
        setHasMore(page.hasMore);
        setError(null);
        setAnnouncement(countText(t, page.stations.length, page.hasMore, searchQuery));
      } else if (page) {
        setError(page.message);
        setResults([]);
        setHasMore(false);
      }
      setLoading(false);
    }, delay);
  };
  const searchRef = useRef(handleSearch);
  searchRef.current = handleSearch;

  const handleLoadMore = async () => {
    const newOffset = offset + RESULTS_PER_PAGE;
    setLoadingMore(true);
    setPageError(null);

    // A new search aborts this page, so it cannot append to the new results.
    const controller = new AbortController();
    abortRef.current = controller;
    const page = await loadPage(
      t,
      "Radio load more error:",
      query,
      searchType,
      radioProvider,
      newOffset,
      controller.signal
    );
    if (page?.ok) {
      setAnnouncement(countText(t, results.length + page.stations.length, page.hasMore, query));
      setResults((prev) => [...prev, ...page.stations]);
      setOffset(newOffset);
      setHasMore(page.hasMore);
    } else if (page) {
      setPageError(page.message);
    }
    setLoadingMore(false);
  };

  /** Back to an empty search; a preset saved from a provider reopens there with its name searched. */
  const reset = useCallback((preset: RadioSearchProps["existingPreset"]) => {
    setQuery("");
    setAnnouncement("");
    setResults([]);
    setError(null);
    setOffset(0);
    setHasMore(false);
    setPageError(null);
    const provider = presetProvider(preset);
    if (preset && provider) {
      setRadioProvider(provider);
      setSearchType("name");
      searchRef.current(preset.station_name, provider, "name");
    }
  }, []);

  const clear = () => {
    setQuery("");
    setResults([]);
  };

  /** Runs the failed first page again, without the typing debounce. */
  const retry = () => handleSearch(query, radioProvider, searchType, 0);

  return {
    query,
    results,
    loading,
    error,
    setError,
    searchType,
    setSearchType,
    radioProvider,
    setRadioProvider,
    hasMore,
    loadingMore,
    pageError,
    handleSearch,
    handleLoadMore,
    reset,
    clear,
    retry,
    announcement,
  };
}

/** TuneIn presets store no stream URL: resolve it once per opening (one request). */
function useTuneinStreamUrl(
  isOpen: boolean,
  preset: RadioSearchProps["existingPreset"],
  playOn: string | null | undefined,
  setManualUrl: (update: (current: string) => string) => void
) {
  useEffect(() => {
    if (!isOpen || preset?.source_tab !== "tunein" || preset.station_url) return;
    const controller = new AbortController();
    void resolveTuneinStreamUrl(preset.station_uuid ?? "", controller.signal).then((url) => {
      if (url) setManualUrl((current) => current || url);
    });
    return () => controller.abort();
    // playOn: a switch between the preset and the play mode resolves it again, as the reset does.
  }, [isOpen, preset, playOn, setManualUrl]);
}

/** Everything the dialog's views share: the props, the tab, the manual fields, search and play. */
function useRadioDialog(props: RadioSearchProps) {
  const { onStationSelect, isOpen, onClose, deviceId, playOn, presetNumber } = props;
  const { t } = useTranslation();
  const livePreset = props.existingPreset;
  const existingPreset = useOpenedPreset(isOpen, livePreset);
  const [searchMode, setSearchMode] = useState<SearchMode>("provider");
  const [manualUrl, setManualUrl] = useState("");
  const [manualName, setManualName] = useState("");
  const [manualFavicon, setManualFavicon] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [detailUuid, setDetailUuid] = useState<string | null>(null);
  // The row a detail view was opened from: Back focuses it again at the same scroll position.
  const [returnTo, setReturnTo] = useState<ReturnTarget | null>(null);
  // A save (preset mode, or a slot in the play mode) runs: its control shows the progress.
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  // The last save, for "Retry": run it again and give the focus back to the control that started it.
  const lastSaveRef = useRef<{ run: () => Promise<void>; trigger: Element | null } | null>(null);
  // Play mode's "Save as preset": what the slot picker saves, through the preset mode's paths.
  const [pick, setPick] = useState<{ title: string; save: (presetNumber: number) => void } | null>(
    null
  );
  // Head slot the DLNA browser renders its folder navigation into.
  const [navSlot, setNavSlot] = useState<HTMLDivElement | null>(null);
  const search = useStationSearch();
  const { reset: resetSearch } = search;
  const { play, setPlay, playStarting } = usePlayStatus(props.nowPlaying, props.sourceError);
  const playStart = usePlayStart({ deviceId, setPlay, onPlayStarted: props.onPlayStarted });

  useEffect(() => {
    if (!isOpen) return;
    const manualFields = getManualPresetFields(existingPreset);
    resetSearch(existingPreset);
    setSaveError(null);
    setDetailUuid(null);
    setReturnTo(null);
    setPlay(null);
    setPick(null);
    setSearchMode(presetMode(existingPreset));
    setManualUrl(manualFields.url);
    setManualName(manualFields.name);
    setManualFavicon(manualFields.favicon);
  }, [isOpen, existingPreset, playOn, resetSearch, setPlay]);
  useTuneinStreamUrl(isOpen, existingPreset, playOn, setManualUrl);

  // The slot is passed on only when picked: the preset mode's call keeps its two arguments.
  // A running save ignores further presses (busy pattern): one save, one request.
  const handleSelect = async (station: RadioStation, ...target: [PresetSourceTab, number?]) => {
    if (savingRef.current) return;
    savingRef.current = true;
    lastSaveRef.current = {
      run: () => handleSelect(station, ...target),
      trigger: document.activeElement,
    };
    setSaving(true);
    search.setError(null);
    setSaveError(null);

    try {
      await onStationSelect(station, ...target);
      search.clear();
      setDetailUuid(null);
      onClose?.();
    } catch (err) {
      setSaveError(`${t(saveErrorKey(err))} ${t("presets.saveUnchanged")}`);
      console.error("Failed to save station:", err);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  // Focus rule: the Retry button leaves with the error, the control that saved takes the focus.
  const retrySave = () => {
    const last = lastSaveRef.current;
    if (!last) return;
    if (last.trigger instanceof HTMLElement && last.trigger.isConnected) last.trigger.focus();
    void last.run();
  };

  const openDetail = (uuid: string, scrollTop: number) => {
    setSaveError(null);
    setReturnTo({ uuid, scrollTop });
    setDetailUuid(uuid);
  };

  const clearReturnTo = useCallback(() => setReturnTo(null), []);

  const closeDetail = () => {
    setSaveError(null);
    setDetailUuid(null);
  };

  const playStation = (station: RadioStation) =>
    playStart.handlePlay(
      station.stationuuid,
      station.name,
      () => stationStreamUrl(station, search.radioProvider),
      station.favicon
    );

  const saveStation = (station: RadioStation, sourceTab: PresetSourceTab) =>
    setPick({ title: station.name, save: (n) => void handleSelect(station, sourceTab, n) });

  const dlnaTab = !!deviceId && (!!presetNumber || !!playOn);
  return {
    ...props,
    ...playStart,
    search,
    existingPreset,
    livePreset,
    title: presetNumber
      ? t("presets.dialogTitle", { number: presetNumber })
      : t("presets.searchTitle"),
    searchMode,
    setSearchMode,
    manualUrl,
    setManualUrl,
    manualName,
    setManualName,
    manualFavicon,
    setManualFavicon,
    saveError,
    setSaveError,
    detailUuid,
    setDetailUuid,
    openDetail,
    closeDetail,
    returnTo,
    clearReturnTo,
    saving,
    retrySave,
    pick,
    setPick,
    navSlot,
    setNavSlot,
    play,
    playStarting,
    playMark: playMarkOf(play),
    handleSelect,
    playStation,
    saveStation,
    urlInvalid: isInvalidUrlInput(manualUrl),
    faviconInvalid: isInvalidUrlInput(manualFavicon),
    dlnaTab,
    dlnaOpen: searchMode === "dlna" && dlnaTab,
  };
}
type Dialog = ReturnType<typeof useRadioDialog>;

function CloseButton({
  onClose,
  className,
}: Readonly<{ onClose?: () => void; className: string }>) {
  const { t } = useTranslation();
  return (
    <button
      className={className}
      onClick={onClose}
      aria-label={t("presets.searchClose")}
      title={t("presets.searchClose")}
    >
      {Icon.X(22)}
    </button>
  );
}

function DialogDock({ d }: Readonly<{ d: Dialog }>) {
  if (!d.playOn) return null;
  return <PlayDock device={d.playOn} play={d.play} onRetry={d.retryPlay} />;
}

/** The detail view of one station: back to the list, play or select it. */
function DetailView({ d, uuid }: Readonly<{ d: Dialog; uuid: string }>) {
  const { t } = useTranslation();
  const { playOn, playStation, handleSelect } = d;
  const select = (s: StationDetailData) => {
    const station = {
      stationuuid: s.uuid,
      name: s.name,
      country: s.country,
      url: s.url,
      favicon: s.favicon ?? undefined,
    };
    if (playOn) return playStation(station);
    return handleSelect({ ...station, homepage: s.homepage ?? undefined }, d.search.radioProvider);
  };
  return (
    <>
      <div className="rs-head rs-head--detail">
        <h2 id="rs-title" className="dlg-title">
          {d.title}
        </h2>
        <CloseButton className="btn btn-ghost btn-icon dlg-close" onClose={d.onClose} />
      </div>
      <StationDetail
        stationUuid={uuid}
        provider={d.search.radioProvider}
        onBack={d.closeDetail}
        selectLabel={playOn ? t("browse.play") : undefined}
        busy={d.playStarting || d.saving}
        busyLabel={playOn ? undefined : t("presets.saving")}
        selectError={playOn ? null : d.saveError}
        onRetrySelect={d.retrySave}
        onSelect={select}
      />
      <DialogDock d={d} />
    </>
  );
}

function BrowseHead({ d }: Readonly<{ d: Dialog }>) {
  const { t } = useTranslation();
  return (
    <div className="rs-head">
      {d.playOn ? (
        <div className="rs-head-main">
          <span className="rs-mode" aria-hidden="true">
            {Icon.Play(16)}
          </span>
          <div>
            <h2 id="rs-title" className="dlg-title">
              {t("presets.browseTitle", { device: d.playOn })}
            </h2>
            <p className="dlg-sub">{t("presets.browseSub")}</p>
          </div>
        </div>
      ) : (
        <h2 id="rs-title" className="dlg-title">
          {d.title}
        </h2>
      )}
      <CloseButton className="btn btn-ghost btn-icon dlg-close rs-close" onClose={d.onClose} />
    </div>
  );
}

/** The provider tab's search type tabs and search field. */
function ProviderSearchBar({ d }: Readonly<{ d: Dialog }>) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const { query, searchType, radioProvider, handleSearch } = d.search;
  return (
    <div className="rs-ctx">
      <SearchTypeTabs
        searchType={searchType}
        onChange={(type) => {
          d.search.setSearchType(type);
          if (query.trim().length >= 2) handleSearch(query, radioProvider, type);
        }}
      />
      <div className="ui-field">
        <label htmlFor="rs-search-input" className="ui-label">
          {t(`presets.searchFieldLabel.${searchType}`)}
        </label>
        <div className="ls-field">
          <input
            id="rs-search-input"
            ref={inputRef}
            type="search"
            className="ui-input rs-search"
            placeholder={t(`presets.searchPlaceholder.${searchType}`)}
            value={query}
            onChange={(e) => handleSearch(e.target.value)}
            data-autofocus
          />
          {query !== "" && (
            <button
              type="button"
              className="ls-clear"
              aria-label={t("dlna.search.clear")}
              onClick={() => {
                handleSearch("");
                inputRef.current?.focus();
              }}
            >
              <span className="ls-clear-dot">{Icon.X(18)}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** The error line under an invalid URL input. */
function UrlInvalidHint({ id }: Readonly<{ id: string }>) {
  const { t } = useTranslation();
  return (
    <div id={id} className="ui-field-error">
      {Icon.CircleX(16)}
      <span>{t("presets.manualInvalidUrl")}</span>
    </div>
  );
}

/** The stream URL field at the top of the manual tab. */
function ManualUrlBar({ d }: Readonly<{ d: Dialog }>) {
  const { t } = useTranslation();
  const { urlInvalid } = d;
  return (
    <div className="rs-ctx rs-url-field">
      <label htmlFor="manual-stream-url" className="ui-label">
        {t("presets.manualStreamUrlLabel")}
      </label>
      <input
        id="manual-stream-url"
        type="url"
        className="ui-input"
        placeholder={t("presets.manualStreamUrlPlaceholder")}
        value={d.manualUrl}
        onChange={(e) => d.setManualUrl(e.target.value)}
        data-test="manual-stream-url"
        aria-describedby={
          urlInvalid ? "manual-stream-url-help manual-stream-url-error" : "manual-stream-url-help"
        }
        aria-invalid={urlInvalid ? true : undefined}
        data-autofocus
      />
      <div id="manual-stream-url-help" className="ui-field-hint">
        {t("presets.manualStreamUrlHelp")}
      </div>
      {urlInvalid && <UrlInvalidHint id="manual-stream-url-error" />}
    </div>
  );
}

/** Source switch and the tab's own bar: search field, stream URL or the DLNA navigation slot. */
function BrowseBar({ d }: Readonly<{ d: Dialog }>) {
  const { searchMode } = d;
  const { query, searchType, radioProvider, handleSearch } = d.search;
  return (
    <div className="rs-bar">
      <SourceSwitch
        query={query}
        searchType={searchType}
        searchMode={searchMode}
        radioProvider={radioProvider}
        onSearch={handleSearch}
        onModeChange={d.setSearchMode}
        onProviderChange={d.search.setRadioProvider}
        onManualMode={() => {
          // Keep the query and its results: switching back to a provider shows them again
          d.setSearchMode("manual");
          d.search.setError(null);
          d.setDetailUuid(null);
        }}
        onDlnaMode={
          d.dlnaTab
            ? () => {
                d.setSearchMode("dlna");
                d.search.setError(null);
              }
            : undefined
        }
      />
      {searchMode === "provider" && <ProviderSearchBar d={d} />}
      {searchMode === "manual" && <ManualUrlBar d={d} />}
      {d.dlnaOpen && <div className="rs-ctx" ref={d.setNavSlot} />}
    </div>
  );
}

/** The DLNA tab: the play mode plays and saves into a picked slot, the preset mode selects. */
function DlnaSection({ d, deviceId }: Readonly<{ d: Dialog; deviceId: string }>) {
  const { t } = useTranslation();
  const { presetNumber, playOn, onClose } = d;
  return (
    <section
      className="rs-scroll rs-dlna"
      tabIndex={0} // NOSONAR(S6845): scrollable region must be keyboard-focusable (WCAG 2.1.1)
      aria-label={t("dlna.pane.tab")}
    >
      {presetNumber ? (
        <p id="rs-dlna-hint" className="visually-hidden">
          {t("dlna.pane.hint", { number: presetNumber })}
        </p>
      ) : null}
      {playOn ? (
        <DlnaPane
          navTarget={d.navSlot}
          deviceId={deviceId}
          onPlay={(request) => void d.startPlay(request.object_id, () => request)}
          onSaveAs={(request, itemTitle) =>
            d.setPick({
              title: itemTitle,
              save: (n) => {
                d.onDlnaSave?.({ ...request, preset_number: n });
                onClose?.();
              },
            })
          }
          playMark={d.playMark}
        />
      ) : (
        <DlnaPane
          navTarget={d.navSlot}
          deviceId={deviceId}
          presetNumber={presetNumber ?? undefined}
          existingPreset={d.livePreset}
          onSave={(request) => {
            d.onDlnaSave?.(request);
            onClose?.();
          }}
        />
      )}
    </section>
  );
}

/** Play mode's stream URL tab: play the URL or save it into a picked slot. */
function ManualPlaySection({ d }: Readonly<{ d: Dialog }>) {
  const { t } = useTranslation();
  const { manualName, manualUrl, playStarting } = d;
  return (
    <section className="rs-manual rs-scroll" aria-label={t("presets.manualStreamMode")}>
      <div className="ui-field">
        <label htmlFor="manual-station-name" className="ui-label">
          {t("presets.manualStationNameLabel")}
        </label>
        <input
          id="manual-station-name"
          type="text"
          className="ui-input"
          placeholder={t("presets.manualStationNamePlaceholder")}
          value={manualName}
          onChange={(e) => d.setManualName(e.target.value)}
          data-test="manual-station-name"
          aria-describedby="manual-station-name-help"
        />
        <div id="manual-station-name-help" className="ui-field-hint">
          {t("browse.streamNameHint")}
        </div>
      </div>
      <button
        className="btn btn-primary btn-block-phone rs-submit"
        disabled={!isValidHttpUrl(manualUrl)}
        aria-busy={playStarting}
        // Locked but focusable during a start: the focus remains on it.
        aria-disabled={playStarting || undefined}
        onClick={() => {
          if (playStarting) return;
          const url = manualUrl.trim();
          d.handlePlay("manual", new URL(url).hostname, () => url);
        }}
      >
        {Icon.Play(18)}
        {t("browse.play")}
      </button>
      <button
        className="btn btn-secondary btn-block-phone rs-submit"
        disabled={!manualName.trim() || !isValidHttpUrl(manualUrl) || playStarting}
        onClick={() =>
          d.saveStation(
            {
              stationuuid: getManualStationUuid(null),
              name: manualName.trim(),
              country: "",
              url: manualUrl.trim(),
            },
            "stream"
          )
        }
      >
        {Icon.Save(18)}
        {t("browse.saveAsPreset")}
      </button>
    </section>
  );
}

/** Preset mode's stream URL tab: name, favicon and the button that uses the station. */
function ManualPresetSection({ d }: Readonly<{ d: Dialog }>) {
  const { t } = useTranslation();
  const { manualName, manualUrl, manualFavicon, faviconInvalid, saving, saveError } = d;
  const incomplete = !manualName.trim() || !isValidHttpUrl(manualUrl) || faviconInvalid;
  return (
    <section
      className="rs-manual rs-scroll"
      tabIndex={0} // NOSONAR(S6845): scrollable region must be keyboard-focusable (WCAG 2.1.1)
      aria-label={t("presets.manualStreamMode")}
    >
      <div className="ui-field">
        <label htmlFor="manual-station-name" className="ui-label">
          {t("presets.manualStationNameLabel")}
        </label>
        <input
          id="manual-station-name"
          type="text"
          className="ui-input"
          placeholder={t("presets.manualStationNamePlaceholder")}
          value={manualName}
          onChange={(e) => d.setManualName(e.target.value)}
          data-test="manual-station-name"
          aria-describedby="manual-station-name-help"
        />
        <div id="manual-station-name-help" className="ui-field-hint">
          {t("presets.manualStationNameHelp")}
        </div>
      </div>

      <div className="ui-field">
        <label htmlFor="manual-favicon-url" className="ui-label">
          {t("presets.manualFaviconLabel")}
        </label>
        <input
          id="manual-favicon-url"
          type="url"
          className="ui-input"
          placeholder={t("presets.manualFaviconPlaceholder")}
          value={manualFavicon}
          onChange={(e) => d.setManualFavicon(e.target.value)}
          data-test="manual-favicon-url"
          aria-describedby={
            faviconInvalid ? "manual-favicon-help manual-favicon-error" : "manual-favicon-help"
          }
          aria-invalid={faviconInvalid ? true : undefined}
        />
        <div id="manual-favicon-help" className="ui-field-hint">
          {t("presets.manualFaviconHelp")}
        </div>
        {faviconInvalid && <UrlInvalidHint id="manual-favicon-error" />}
      </div>
      {saveError && <SaveError message={saveError} onRetry={d.retrySave} />}
      <button
        className="btn btn-primary btn-block-phone rs-submit"
        disabled={incomplete && !saving}
        aria-busy={saving || undefined}
        // Locked but focusable while it saves: the focus remains on it.
        aria-disabled={saving || undefined}
        onClick={() => {
          if (saving) return;
          void d.handleSelect(
            {
              stationuuid: getManualStationUuid(d.existingPreset),
              name: manualName.trim(),
              country: "",
              url: manualUrl.trim(),
              favicon: manualFavicon.trim() || undefined,
            },
            "stream"
          );
        }}
      >
        {saving && <span className="spinner-small" aria-hidden="true" />}
        {saving ? t("presets.saving") : t("presets.manualUseStation")}
      </button>
    </section>
  );
}

function ProviderResults({ d }: Readonly<{ d: Dialog }>) {
  const { playOn, saveStation } = d;
  const { radioProvider } = d.search;
  return (
    <SearchResults
      error={d.search.error}
      loading={d.search.loading}
      results={d.search.results}
      query={d.search.query}
      hasMore={d.search.hasMore}
      loadingMore={d.search.loadingMore}
      pageError={d.search.pageError}
      savedStation={d.existingPreset}
      savedPresetNumber={d.presetNumber}
      onOpenDetail={d.openDetail}
      returnTo={d.returnTo}
      onReturned={d.clearReturnTo}
      onLoadMore={d.search.handleLoadMore}
      onRetry={d.search.retry}
      onPlay={playOn ? d.playStation : undefined}
      onSave={playOn ? (station) => saveStation(station, radioProvider) : undefined}
      playMark={d.playMark}
    />
  );
}

function DeleteFooter({ onDelete }: Readonly<{ onDelete: () => void | Promise<void> }>) {
  const { t } = useTranslation();
  return (
    <div className="rs-foot">
      <button
        className="btn btn-danger-outline rs-delete-btn"
        onClick={onDelete}
        aria-label={t("presets.deletePreset")}
        title={t("presets.deletePreset")}
      >
        {Icon.Trash(18)} {t("presets.deletePreset")}
      </button>
    </div>
  );
}

/** The dialog without a station detail: head, source bar, the tab's body, dock, slots, delete. */
function BrowseView({ d }: Readonly<{ d: Dialog }>) {
  const { searchMode, playOn, deviceId, pick } = d;
  return (
    <>
      <BrowseHead d={d} />
      <BrowseBar d={d} />
      {d.dlnaOpen && deviceId ? <DlnaSection d={d} deviceId={deviceId} /> : null}
      {playOn && searchMode === "manual" && <ManualPlaySection d={d} />}
      {searchMode === "manual" && !playOn && <ManualPresetSection d={d} />}
      {searchMode === "provider" && <ProviderResults d={d} />}
      <DialogDock d={d} />
      {pick && (
        <SlotPicker
          title={pick.title}
          presets={d.presets}
          onPick={pick.save}
          onCancel={() => {
            d.setPick(null);
            d.setSaveError(null);
          }}
          saving={d.saving}
          error={d.saveError}
          onRetry={d.retrySave}
        />
      )}
      {d.hasExistingPreset && d.onDelete && <DeleteFooter onDelete={d.onDelete} />}
    </>
  );
}

export default function RadioSearch(props: Readonly<RadioSearchProps>) {
  const d = useRadioDialog(props);
  const { detailUuid, deviceId } = d;
  const hint = d.dlnaOpen && !detailUuid && d.presetNumber;
  return (
    <Modal
      open={d.isOpen}
      onClose={() => d.onClose?.()}
      size="lg"
      labelledBy="rs-title"
      describedBy={hint ? "rs-dlna-hint" : undefined}
    >
      {d.isOpen && d.dlnaTab && deviceId ? <PrefetchDlnaServers deviceId={deviceId} /> : null}
      {/* Mounted empty with the dialog: announces each settled search's result count. */}
      <div
        className="visually-hidden"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-test="rs-search-status"
      >
        {d.search.announcement}
      </div>
      {detailUuid ? <DetailView d={d} uuid={detailUuid} /> : <BrowseView d={d} />}
    </Modal>
  );
}
