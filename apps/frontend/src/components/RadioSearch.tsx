import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { useQueryClient } from "@tanstack/react-query";
import { HAS_TUNEIN_SUPPORT } from "../config/capabilities";
import { getErrorMessage, isApiErrorInstance, parseApiError } from "../api/types";
import { getAvatarColor, getStationInitials } from "../utils/stationAvatar";
import StationDetail from "./StationDetail";
import ConfirmDialog from "./ConfirmDialog";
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

/** Play mode's "Save as preset": six slots; the native modal dialog traps the focus, Esc cancels. */
function SlotPicker({
  title,
  presets,
  onPick,
  onCancel,
}: Readonly<{
  title: string;
  presets: RadioSearchProps["presets"];
  onPick: (presetNumber: number) => void;
  onCancel: () => void;
}>) {
  const { t } = useTranslation();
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
      <ul className="pn-slots">
        {SLOTS.map((n) => {
          const name = presets?.[n]?.station_name;
          const state = t(name ? "browse.slotOverwrite" : "browse.slotEmpty");
          const slotName = t("player.dlna.preset", { number: n });
          return (
            <li key={n}>
              <button
                type="button"
                className="pn-slot"
                aria-label={[slotName, name, state].filter(Boolean).join(", ")}
                data-autofocus={n === 1 || undefined}
                onClick={() => onPick(n)}
              >
                <span className="pn-slot-no">{n}</span>
                <span className="pn-slot-name">
                  <span>{name ?? slotName}</span>
                  <span className={name ? "ui-small pn-slot-warn" : "ui-small"}>{state}</span>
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

/** Stream URL tab fields of a radio preset, so the user sees where it plays from; null for DLNA. */
function getManualPresetFields(preset: RadioSearchProps["existingPreset"]) {
  if (!preset || preset.dlna) return null;
  return {
    url: preset.station_url ?? "",
    name: preset.station_name,
    favicon: preset.station_favicon ?? "",
  };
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
  readonly onOpenDetail: (stationUuid: string) => void;
  readonly onLoadMore: () => void;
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
  onOpenDetail,
  onLoadMore,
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
  useEffect(() => {
    const el = sentinelRef.current;
    // shortcut: browsers without IntersectionObserver get no further pages, add a fallback if one is supported
    if (!el || !autoLoad || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onLoadMore();
      },
      { root: listRef.current, rootMargin: "200px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [autoLoad, onLoadMore]);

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
        </div>
      )}
      {loading && (
        <output className="rs-note">
          <span className="spinner-small rs-spinner" aria-hidden="true" />
          {t("presets.searchLoading")}
        </output>
      )}
      {!loading && !error && results.length === 0 && !query.trim() && (
        <div className="rs-note rs-note--hint">
          {Icon.Search(20)}
          <span>{t("presets.searchHint")}</span>
        </div>
      )}
      {!loading && !error && results.length === 0 && query && (
        <output className="rs-note">{t("presets.searchEmpty")}</output>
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
              onClick={() => onOpenDetail(station.stationuuid)}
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
            onClick={() => onOpenDetail(station.stationuuid)}
          >
            {face}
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

export default function RadioSearch({
  onStationSelect,
  isOpen,
  onClose,
  onDelete,
  presetNumber: _presetNumber,
  hasExistingPreset,
  existingPreset: livePreset,
  deviceId,
  onDlnaSave,
  playOn,
  nowPlaying,
  sourceError,
  onPlayStarted,
  presets,
}: Readonly<RadioSearchProps>) {
  const { t } = useTranslation();
  // The preset as it was when the dialog opened: a refetched or pushed preset list hands in a
  // new object, which must not reset the user's tab and input. The DLNA tab gets the live
  // preset: it only reacts to a changed location (a preset that loaded after the dialog opened).
  const [opened, setOpened] = useState<{ preset: typeof livePreset } | null>(null);
  if (isOpen && !opened) setOpened({ preset: livePreset });
  if (!isOpen && opened) setOpened(null);
  const existingPreset = opened ? opened.preset : livePreset;
  // The dialog sets a slot from a station search, a stream URL or DLNA, not just a search
  const title = _presetNumber
    ? t("presets.dialogTitle", { number: _presetNumber })
    : t("presets.searchTitle");
  const [searchMode, setSearchMode] = useState<SearchMode>("provider");
  const [query, setQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [manualUrl, setManualUrl] = useState("");
  const [manualName, setManualName] = useState("");
  const [manualFavicon, setManualFavicon] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [results, setResults] = useState<RadioStation[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchType, setSearchType] = useState<SearchType>("name");
  const [radioProvider, setRadioProvider] = useState<RadioProviderType>(
    HAS_TUNEIN_SUPPORT ? "tunein" : "radiobrowser"
  );
  const [detailUuid, setDetailUuid] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [play, setPlay] = useState<PlayStatus | null>(null);
  // Play mode's "Save as preset": what the slot picker saves, through the preset mode's paths.
  const [pick, setPick] = useState<{ title: string; save: (presetNumber: number) => void } | null>(
    null
  );
  // Accepted is not audible: "playing" waits for the speaker's PLAY_STATE of the requested item.
  if (play?.state === "starting") {
    const buffered = play.buffered || nowPlaying?.state === "BUFFERING_STATE";
    if (play.name && buffered && speakerPlays(play, nowPlaying))
      setPlay({ state: "playing", key: play.key, name: play.name });
    else if (buffered && !play.buffered) setPlay({ ...play, buffered });
  }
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
  // The last start, for "Retry": its row, its request and the button that started it.
  const lastStartRef = useRef<{
    key: string;
    request: () => PlayRequest | Promise<PlayRequest>;
    trigger: Element | null;
  } | null>(null);
  // Head slot the DLNA browser renders its folder navigation into.
  const [navSlot, setNavSlot] = useState<HTMLDivElement | null>(null);
  const debounceRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    const manualFields = getManualPresetFields(existingPreset);

    setQuery("");
    setResults([]);
    setError(null);
    setSaveError(null);
    setDetailUuid(null);
    setOffset(0);
    setHasMore(false);
    setPageError(null);
    setPlay(null);
    setPick(null);

    let mode: SearchMode = "provider";
    if (isStreamPreset(existingPreset)) mode = "manual";
    else if (existingPreset?.dlna) mode = "dlna";
    setSearchMode(mode);
    setManualUrl(manualFields?.url ?? "");
    setManualName(manualFields?.name ?? "");
    setManualFavicon(manualFields?.favicon ?? "");

    // A preset saved from a provider reopens there with its name searched
    const provider = PROVIDERS.find((p) => p.value === existingPreset?.source_tab)?.value;
    if (existingPreset && provider) {
      setRadioProvider(provider);
      setSearchType("name");
      searchRef.current(existingPreset.station_name, provider, "name");
    }

    // TuneIn presets store no stream URL: resolve it once per opening (one request)
    if (existingPreset?.source_tab !== "tunein" || existingPreset.station_url) return;
    const controller = new AbortController();
    void resolveTuneinStreamUrl(existingPreset.station_uuid ?? "", controller.signal).then(
      (url) => {
        if (url) setManualUrl((current) => current || url);
      }
    );
    return () => controller.abort();
  }, [isOpen, existingPreset, playOn]);

  const handleSearch = (
    searchQuery: string,
    provider: RadioProviderType = radioProvider,
    type: SearchType = searchType
  ) => {
    setQuery(searchQuery);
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

      try {
        const page = await fetchStationPage(searchQuery, type, provider, 0, controller.signal);
        if (!page.ok) {
          setError(page.message ?? t("presets.searchFailed"));
          setResults([]);
          setHasMore(false);
          return;
        }

        setResults(page.stations);
        setHasMore(page.hasMore);
        setError(null);
      } catch (err) {
        if (isAbortError(err)) return;
        setResults([]);
        setHasMore(false);
        setError(userErrorMessage(err));
        console.error("Radio search error:", err);
      } finally {
        setLoading(false);
      }
    }, 500);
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

    try {
      const page = await fetchStationPage(
        query,
        searchType,
        radioProvider,
        newOffset,
        controller.signal
      );
      if (!page.ok) {
        setPageError(page.message ?? t("presets.searchFailed"));
        return;
      }

      setResults((prev) => [...prev, ...page.stations]);
      setOffset(newOffset);
      setHasMore(page.hasMore);
    } catch (err) {
      if (isAbortError(err)) return;
      setPageError(userErrorMessage(err));
      console.error("Radio load more error:", err);
    } finally {
      setLoadingMore(false);
    }
  };

  // The slot is passed on only when picked: the preset mode's call keeps its two arguments.
  const handleSelect = async (station: RadioStation, ...target: [PresetSourceTab, number?]) => {
    setError(null);
    setSaveError(null);

    try {
      await onStationSelect(station, ...target);
      setQuery("");
      setResults([]);
      setDetailUuid(null);
      onClose?.();
    } catch (err) {
      const message = getErrorMessage(err);
      setSaveError(
        message === "Stream URL is not reachable"
          ? t("presets.manualStreamUnreachable")
          : t("presets.manualStreamSaveFailed")
      );
      console.error("Failed to save station:", err);
    }
  };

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
      setPlay((p) => (p?.state === "starting" ? { ...p, key, name: item.name, location } : p));
      onPlayStarted?.();
    } catch (err) {
      setPlay({
        state: "failed",
        key,
        message: withSetUpHint(
          getDeviceActionError(t, err, "browse.failedText"),
          t,
          isApiErrorInstance(err) && err.code === "speaker_not_set_up"
        ),
      });
    }
  };

  // Focus rule: the retried row's button takes the focus back, the retry button leaves.
  const retryPlay = () => {
    const last = lastStartRef.current;
    if (!last) return;
    if (last.trigger instanceof HTMLElement && last.trigger.isConnected) last.trigger.focus();
    void startPlay(last.key, last.request, last.trigger);
  };

  /** `streamUrl` may still resolve (TuneIn); null means the station has no playable URL. */
  const handlePlay = (
    key: string,
    name: string,
    streamUrl: () => string | null | Promise<string | null>,
    logo?: string
  ) =>
    void startPlay(key, async (): Promise<PlayRequest> => {
      const url = await streamUrl();
      if (!url) throw new Error("No stream URL");
      return { kind: "radio", name, stream_url: url, ...(logo ? { logo_url: logo } : {}) };
    });

  const playStation = (station: RadioStation) =>
    handlePlay(
      station.stationuuid,
      station.name,
      () =>
        station.url ||
        (radioProvider === "tunein"
          ? resolveTuneinStreamUrl(station.stationuuid, new AbortController().signal)
          : null),
      station.favicon
    );

  const saveStation = (station: RadioStation, sourceTab: PresetSourceTab) =>
    setPick({ title: station.name, save: (n) => void handleSelect(station, sourceTab, n) });

  const urlInvalid = isInvalidUrlInput(manualUrl);
  const faviconInvalid = isInvalidUrlInput(manualFavicon);
  const manualFormIncomplete = !manualName.trim() || !isValidHttpUrl(manualUrl) || faviconInvalid;
  const dlnaOpen = searchMode === "dlna" && !!deviceId && (!!_presetNumber || !!playOn);
  const playMark = playMarkOf(play);
  const playDock = playOn && <PlayDock device={playOn} play={play} onRetry={retryPlay} />;

  return (
    <Modal
      open={isOpen}
      onClose={() => onClose?.()}
      size="lg"
      labelledBy="rs-title"
      describedBy={dlnaOpen && !detailUuid && _presetNumber ? "rs-dlna-hint" : undefined}
    >
      {isOpen && deviceId && (_presetNumber || playOn) ? (
        <PrefetchDlnaServers deviceId={deviceId} />
      ) : null}
      <ConfirmDialog
        open={saveError !== null}
        title={t("presets.manualStreamErrorTitle")}
        message={saveError ?? ""}
        confirmLabel={t("presets.manualStreamErrorOk")}
        showCancelButton={false}
        onConfirm={() => setSaveError(null)}
        onCancel={() => setSaveError(null)}
      />

      {detailUuid ? (
        <>
          <div className="rs-head rs-head--detail">
            <h2 id="rs-title" className="dlg-title">
              {title}
            </h2>
            <button
              className="btn btn-ghost btn-icon dlg-close"
              onClick={onClose}
              aria-label={t("presets.searchClose")}
              title={t("presets.searchClose")}
            >
              {Icon.X(22)}
            </button>
          </div>
          <StationDetail
            stationUuid={detailUuid}
            provider={radioProvider}
            onBack={() => setDetailUuid(null)}
            selectLabel={playOn ? t("browse.play") : undefined}
            busy={playStarting}
            onSelect={(s) =>
              playOn
                ? playStation({
                    stationuuid: s.uuid,
                    name: s.name,
                    country: s.country,
                    url: s.url,
                    favicon: s.favicon ?? undefined,
                  })
                : handleSelect(
                    {
                      stationuuid: s.uuid,
                      name: s.name,
                      country: s.country,
                      url: s.url,
                      homepage: s.homepage ?? undefined,
                      favicon: s.favicon ?? undefined,
                    },
                    radioProvider
                  )
            }
          />
          {playDock}
        </>
      ) : (
        <>
          <div className="rs-head">
            {playOn ? (
              <div className="rs-head-main">
                <span className="rs-mode" aria-hidden="true">
                  {Icon.Play(16)}
                </span>
                <div>
                  <h2 id="rs-title" className="dlg-title">
                    {t("presets.browseTitle", { device: playOn })}
                  </h2>
                  <p className="dlg-sub">{t("presets.browseSub")}</p>
                </div>
              </div>
            ) : (
              <h2 id="rs-title" className="dlg-title">
                {title}
              </h2>
            )}
            <button
              className="btn btn-ghost btn-icon dlg-close rs-close"
              onClick={onClose}
              aria-label={t("presets.searchClose")}
              title={t("presets.searchClose")}
            >
              {Icon.X(22)}
            </button>
          </div>

          <div className="rs-bar">
            <SourceSwitch
              query={query}
              searchType={searchType}
              searchMode={searchMode}
              radioProvider={radioProvider}
              onSearch={handleSearch}
              onModeChange={setSearchMode}
              onProviderChange={setRadioProvider}
              onManualMode={() => {
                // Keep the query and its results: switching back to a provider shows them again
                setSearchMode("manual");
                setError(null);
                setDetailUuid(null);
              }}
              onDlnaMode={
                deviceId && (_presetNumber || playOn)
                  ? () => {
                      setSearchMode("dlna");
                      setError(null);
                    }
                  : undefined
              }
            />
            {searchMode === "provider" && (
              <div className="rs-ctx">
                <SearchTypeTabs
                  searchType={searchType}
                  onChange={(type) => {
                    setSearchType(type);
                    if (query.trim().length >= 2) handleSearch(query, radioProvider, type);
                  }}
                />
                <div className="ls-field">
                  <input
                    ref={searchInputRef}
                    type="search"
                    className="ui-input rs-search"
                    placeholder={t(`presets.searchPlaceholder.${searchType}`)}
                    aria-label={t("presets.searchTitle")}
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
                        searchInputRef.current?.focus();
                      }}
                    >
                      <span className="ls-clear-dot">{Icon.X(18)}</span>
                    </button>
                  )}
                </div>
              </div>
            )}
            {searchMode === "manual" && (
              <div className="rs-ctx rs-url-field">
                <input
                  type="url"
                  className="ui-input"
                  placeholder={t("presets.manualStreamUrlPlaceholder")}
                  value={manualUrl}
                  onChange={(e) => setManualUrl(e.target.value)}
                  aria-label={t("presets.manualStreamUrlPlaceholder")}
                  data-test="manual-stream-url"
                  aria-describedby={
                    urlInvalid
                      ? "manual-stream-url-help manual-stream-url-error"
                      : "manual-stream-url-help"
                  }
                  aria-invalid={urlInvalid ? true : undefined}
                  data-autofocus
                />
                <div id="manual-stream-url-help" className="ui-field-hint">
                  {t("presets.manualStreamUrlHelp")}
                </div>
                {urlInvalid && (
                  <div id="manual-stream-url-error" className="ui-field-error">
                    {Icon.CircleX(16)}
                    <span>{t("presets.manualInvalidUrl")}</span>
                  </div>
                )}
              </div>
            )}
            {dlnaOpen && <div className="rs-ctx" ref={setNavSlot} />}
          </div>

          {dlnaOpen && deviceId ? (
            <section
              className="rs-scroll rs-dlna"
              tabIndex={0} // NOSONAR(S6845): scrollable region must be keyboard-focusable (WCAG 2.1.1)
              aria-label={t("dlna.pane.tab")}
            >
              {_presetNumber ? (
                <p id="rs-dlna-hint" className="visually-hidden">
                  {t("dlna.pane.hint", { number: _presetNumber })}
                </p>
              ) : null}
              {playOn ? (
                <DlnaPane
                  navTarget={navSlot}
                  deviceId={deviceId}
                  onPlay={(request) => void startPlay(request.object_id, () => request)}
                  onSaveAs={(request, itemTitle) =>
                    setPick({
                      title: itemTitle,
                      save: (n) => {
                        onDlnaSave?.({ ...request, preset_number: n });
                        onClose?.();
                      },
                    })
                  }
                  playMark={playMark}
                />
              ) : (
                <DlnaPane
                  navTarget={navSlot}
                  deviceId={deviceId}
                  presetNumber={_presetNumber ?? undefined}
                  existingPreset={livePreset}
                  onSave={(request) => {
                    onDlnaSave?.(request);
                    onClose?.();
                  }}
                />
              )}
            </section>
          ) : null}

          {playOn && searchMode === "manual" && (
            <section className="rs-manual rs-scroll" aria-label={t("presets.manualStreamMode")}>
              <div className="ui-field">
                <input
                  type="text"
                  className="ui-input"
                  placeholder={t("presets.manualStationNamePlaceholder")}
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  aria-label={t("presets.manualStationNamePlaceholder")}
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
                  handlePlay("manual", new URL(url).hostname, () => url);
                }}
              >
                {Icon.Play(18)}
                {t("browse.play")}
              </button>
              <button
                className="btn btn-secondary btn-block-phone rs-submit"
                disabled={!manualName.trim() || !isValidHttpUrl(manualUrl) || playStarting}
                onClick={() =>
                  saveStation(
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
          )}

          {searchMode === "manual" && !playOn && (
            <section
              className="rs-manual rs-scroll"
              tabIndex={0} // NOSONAR(S6845): scrollable region must be keyboard-focusable (WCAG 2.1.1)
              aria-label={t("presets.manualStreamMode")}
            >
              <div className="ui-field">
                <input
                  type="text"
                  className="ui-input"
                  placeholder={t("presets.manualStationNamePlaceholder")}
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  aria-label={t("presets.manualStationNamePlaceholder")}
                  data-test="manual-station-name"
                  aria-describedby="manual-station-name-help"
                />
                <div id="manual-station-name-help" className="ui-field-hint">
                  {t("presets.manualStationNameHelp")}
                </div>
              </div>

              <div className="ui-field">
                <input
                  type="url"
                  className="ui-input"
                  placeholder={t("presets.manualFaviconPlaceholder")}
                  value={manualFavicon}
                  onChange={(e) => setManualFavicon(e.target.value)}
                  aria-label={t("presets.manualFaviconPlaceholder")}
                  data-test="manual-favicon-url"
                  aria-describedby={
                    faviconInvalid
                      ? "manual-favicon-help manual-favicon-error"
                      : "manual-favicon-help"
                  }
                  aria-invalid={faviconInvalid ? true : undefined}
                />
                <div id="manual-favicon-help" className="ui-field-hint">
                  {t("presets.manualFaviconHelp")}
                </div>
                {faviconInvalid && (
                  <div id="manual-favicon-error" className="ui-field-error">
                    {Icon.CircleX(16)}
                    <span>{t("presets.manualInvalidUrl")}</span>
                  </div>
                )}
              </div>
              <button
                className="btn btn-primary btn-block-phone rs-submit"
                disabled={manualFormIncomplete}
                onClick={() =>
                  handleSelect(
                    {
                      stationuuid: getManualStationUuid(existingPreset),
                      name: manualName.trim(),
                      country: "",
                      url: manualUrl.trim(),
                      favicon: manualFavicon.trim() || undefined,
                    },
                    "stream"
                  )
                }
              >
                {t("presets.manualUseStation")}
              </button>
            </section>
          )}

          {searchMode === "provider" && (
            <SearchResults
              error={error}
              loading={loading}
              results={results}
              query={query}
              hasMore={hasMore}
              loadingMore={loadingMore}
              pageError={pageError}
              savedStation={existingPreset}
              onOpenDetail={setDetailUuid}
              onLoadMore={handleLoadMore}
              onPlay={playOn ? playStation : undefined}
              onSave={playOn ? (station) => saveStation(station, radioProvider) : undefined}
              playMark={playMark}
            />
          )}

          {playDock}

          {pick && (
            <SlotPicker
              title={pick.title}
              presets={presets}
              onPick={pick.save}
              onCancel={() => setPick(null)}
            />
          )}

          {hasExistingPreset && onDelete && (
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
          )}
        </>
      )}
    </Modal>
  );
}
