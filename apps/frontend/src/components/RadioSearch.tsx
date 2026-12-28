import {
  type Dispatch,
  type ReactElement,
  type RefObject,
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
import { Link } from "react-router";
import { HAS_TUNEIN_SUPPORT } from "../config/capabilities";
import { getErrorMessage, isApiErrorInstance, parseApiError } from "../api/types";
import { getAvatarColor, getStationInitials } from "../utils/stationAvatar";
import StationDetail, { type StationDetailData } from "./StationDetail";
import EmptyNotice from "./EmptyNotice";
import Loading from "./Loading";
import LoadError from "./LoadError";
import Modal from "./Modal";
import DlnaPane from "./dlna/DlnaPane";
import { PlayingBadge, type PlayMark } from "./dlna/DlnaBrowser";
import { getStartFailure, type DlnaSaveRequest } from "../api/dlna";
import type { PresetSourceTab } from "../api/presets";
import { nativeServersQuery } from "../hooks/useDlna";
import { Icon } from "./Icon";
import "./RadioSearch.css";
import { busyProps } from "../utils/busy";
import { userErrorMessage } from "../utils/errorMessages";
import { playItem, type NowPlayingState } from "../api/devices";
import { DLNA_START_TIMEOUT_MS, START_TIMEOUT_MS } from "../hooks/useSettledPresetState";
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

/** "Save as preset" (play mode, Recently played): six slots; the native modal dialog traps the
 * focus, Esc cancels. The first pick locks the slots and the way out until its save has ended: that end closes the
 * picker, which must not be the one of the next station by then. */
export function SlotPicker({
  title,
  presets,
  onPick,
  onCancel,
}: Readonly<{
  title: string;
  presets: RadioSearchProps["presets"];
  onPick: (presetNumber: number) => void | Promise<void>;
  onCancel: () => void;
}>) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState<number | null>(null);
  // The focus starts where one key press replaces nothing.
  const firstEmpty = SLOTS.find((n) => !presets?.[n]);
  const pick = async (n: number) => {
    if (saving !== null) return;
    setSaving(n);
    try {
      await onPick(n);
    } finally {
      setSaving(null);
    }
  };
  return (
  const cancel = () => {
    if (saving === null) onCancel();
  };
    <Modal open onClose={cancel} size="sm" labelledBy="pn-sheet-t" panelData={{ "data-sheet": "" }}>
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
          title={t("common.cancel")}
          data-autofocus={firstEmpty === undefined || undefined}
          aria-disabled={saving !== null || undefined}
          onClick={cancel}
        >
          {Icon.X(22)}
        </button>
      </div>
      <ul className="pn-slots">
        {SLOTS.map((n) => {
          const name = presets?.[n]?.station_name;
          const busy = saving === n;
          const state = busy
            ? t("dlna.save.saving", { number: n })
            : t(name ? "browse.slotOverwrite" : "browse.slotEmpty");
          const slotName = t("player.dlna.preset", { number: n });
          return (
            <li key={n}>
              <button
                type="button"
                className="pn-slot"
                aria-label={[slotName, name, state].filter(Boolean).join(", ")}
                data-autofocus={n === firstEmpty || undefined}
                aria-disabled={saving !== null || undefined}
                aria-busy={busy || undefined}
                onClick={() => void pick(n)}
              >
                <span className="pn-slot-no">
                  {busy ? <span className="spinner-small" aria-hidden="true" /> : n}
                </span>
                <span className="pn-slot-name">
                  <span title={name ?? slotName}>{name ?? slotName}</span>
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
  | {
      state: "starting";
      key: string;
      name?: string;
      location?: string;
      buffered?: boolean;
      dlna?: DlnaStart;
    }
  | { state: "playing"; key: string; name: string }
  /** `check`: a DLNA start without a known cause; OCT asks the server why, then drops it.
   * `notSetUp`: only the setup of the speaker helps, so the dock leads there. */
  | { state: "failed"; key: string; message: string; check?: DlnaStart; notSetUp?: boolean };

/** The DLNA object a start asked for: OCT asks the server about it after a failure. */
interface DlnaStart {
  serverId: string;
  objectId: string;
  isContainer: boolean;
}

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

/** Speaker codes that name the format as the cause: it cannot decode the file (T26). */
const FORMAT_CODES = new Set([1604, 1652, 3102]);

/** The message for a failed start: the format limit only when the speaker named the format.
 * A bare INVALID_SOURCE or a timeout names no cause (e.g. a server answer the speaker
 * cannot parse). */
function failedStartKey(play: { location?: string }, code: number | undefined): string {
  if (code !== undefined && FORMAT_CODES.has(code)) return "browse.failedFormat";
  return play.location ? "browse.failedDlna" : "browse.failedText";
}

/** Ends a running start as failed, with the cause the speaker reported (`code`), if any. */
function failedStart(
  play: PlayStatus | null,
  t: TFunction,
  notSetUp = false,
  code?: number
): PlayStatus | null {
  if (play?.state !== "starting") return play;
  const message = withSetUpHint(t(failedStartKey(play, code)), t, notSetUp);
  const known = notSetUp || (code !== undefined && FORMAT_CODES.has(code));
  const check = known ? undefined : play.dlna;
  return { state: "failed", key: play.key, message, notSetUp, ...(check ? { check } : {}) };
}

/** The message for a cause found after the failure; null keeps the plain one. */
const CAUSE_KEYS: Record<string, string | undefined> = {
  unreadable_listing: "browse.failedServerData",
  unsupported_flac: "browse.failedFormat",
};

/** A speaker whose margeURL is not this OCT cannot play OCT's items: say how to fix it. */
function withSetUpHint(message: string, t: TFunction, notSetUp: boolean): string {
  return notSetUp ? `${message} ${t("browse.notSetUp")}` : message;
}

/** The speaker accepted the item: the row keeps "starting" until the speaker reports it. */
function startedPlay(
  p: PlayStatus | null,
  key: string,
  name: string,
  location: string | undefined,
  dlna: DlnaStart | undefined
): PlayStatus | null {
  return p?.state === "starting" ? { ...p, key, name, location, ...(dlna ? { dlna } : {}) } : p;
}

function failedPlay(t: TFunction, err: unknown, key: string): PlayStatus {
  return {
    state: "failed",
    key,
    message: getDeviceActionError(t, err, "browse.failedText"),
    notSetUp: isApiErrorInstance(err) && err.code === "speaker_not_set_up",
  };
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
const SEARCH_MIN_LENGTH = 2;

const SEARCH_TYPES: { value: SearchType }[] = [
  { value: "name" },
  { value: "country" },
  { value: "tag" },
];

const ALL_PROVIDERS: { value: RadioProviderType; label: string }[] = [
  { value: "tunein", label: "TuneIn" },
  { value: "radiobrowser", label: "Radio-Browser" },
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

/** The provider or the way to it is down: the answer of the gateway says nothing to a user. */
const PROVIDER_DOWN = new Set([502, 503, 504]);

/** Fetches one page of search results; a failed response yields the user-facing API error message, if any. */
async function fetchStationPage(
  t: TFunction,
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
    if (PROVIDER_DOWN.has(response.status)) {
      return { ok: false, message: t("presets.searchUnavailable") };
    }
    return { ok: false, message: apiError ? getErrorMessage(apiError) : null };
  }

  const data = await response.json();
  return { ok: true, stations: normalizeStations(data), hasMore: data?.has_more === true };
}

type Tail<T extends unknown[]> = T extends [unknown, ...infer R] ? R : never;

/** One page for the list: a failure yields its message; null when a newer search aborted it. */
async function loadPage(
  t: TFunction,
  label: string,
  ...args: Tail<Parameters<typeof fetchStationPage>>
): Promise<StationPage | null> {
  try {
    const page = await fetchStationPage(t, ...args);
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

/** A failed save. `atUrl`: the stream itself is the cause, so the text belongs under its field. */
interface SaveError {
  text: string;
  atUrl: boolean;
}

function toSaveError(t: TFunction, err: unknown): SaveError {
  // the backend has no code for it yet (UA-149)
  if (getErrorMessage(err) === "Stream URL is not reachable")
    return { text: t("presets.manualStreamUnreachable"), atUrl: true };
  return {
    text: getDeviceActionError(t, err, "presets.manualStreamSaveFailed"),
    atUrl: false,
  };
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

type SourceValue = RadioProviderType | "manual" | "dlna";

interface SourceOption {
  value: SourceValue;
  label: string;
  icon: (size?: number) => ReactElement;
  test: string;
}

/** The primary switch: one row of icon + label segments (native radios: one tab stop, arrow keys). */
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
  const groupId = useId();
  const canSearch = query.trim().length >= SEARCH_MIN_LENGTH;
  const current: SourceValue = searchMode === "provider" ? radioProvider : searchMode;
  const options: SourceOption[] = [
    ...PROVIDERS.map((p) => ({
      value: p.value,
      label: p.label,
      icon: Icon.Radio,
      test: `source-${p.value}`,
    })),
    {
      value: "manual",
      label: t("presets.sourceStream"),
      icon: Icon.AudioLines,
      test: "manual-stream-mode",
    },
    ...(onDlnaMode
      ? [
          {
            value: "dlna" as const,
            label: t("dlna.pane.tab"),
            icon: Icon.Server,
            test: "dlna-mode",
          },
        ]
      : []),
  ];
  const choose = (value: SourceValue) => {
    if (value === "manual") return onManualMode();
    if (value === "dlna") return onDlnaMode?.();
    onModeChange("provider");
    onProviderChange(value);
    if (canSearch) onSearch(query, value, searchType);
  };

  return (
    <fieldset className="rs-src">
      <legend className="visually-hidden">{t("presets.providerGroup")}</legend>
      {options.map((o) => {
        const id = `${groupId}-${o.value}`;
        return (
          <span key={o.value} className="rs-src-opt">
            <input
              type="radio"
              id={id}
              name={groupId}
              value={o.value}
              data-test={o.test}
              checked={current === o.value}
              onChange={() => choose(o.value)}
            />
            <label htmlFor={id}>
              <span className="rs-src-ic" aria-hidden="true">
                {o.icon(20)}
              </span>
              <span className="rs-src-t">{o.label}</span>
            </label>
          </span>
        );
      })}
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
  readonly search: StationSearch;
  readonly savedStation?: ExistingPreset | null;
  /** `top`: how far the list was scrolled, for the way back. */
  readonly onOpenDetail: (stationUuid: string, top: number) => void;
  /** The row whose detail was just closed: it takes the focus once, at the old scroll position. */
  readonly returnToRef: RefObject<ReturnRow | null>;
  /** Jumps behind the list; absent when nothing follows it. */
  readonly onSkip?: () => void;
  /** Play mode: each row gets a Play button; the name opens the optional detail view. */
  readonly onPlay?: (station: RadioStation) => void;
  /** Every row's save button: into the slot of the preset mode, or into a picked slot. */
  readonly onSave: (station: RadioStation) => void;
  /** Accessible name of the save button, with its target. */
  readonly saveLabel: (name: string) => string;
  /** A save runs: the save buttons are locked. */
  readonly savingId?: string | null;
  readonly playMark?: PlayMark;
}

interface ReturnRow {
  uuid: string;
  top: number;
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
  search,
  savedStation,
  onOpenDetail,
  returnToRef,
  onSkip,
  onPlay,
  onSave,
  saveLabel,
  savingId,
  playMark,
}: Readonly<SearchResultsProps>) {
  const { t } = useTranslation();
  const { error, loading, results, query, answered, hasMore, loadingMore, pageError } = search;
  const onLoadMore = search.handleLoadMore;
  const listRef = useRef<HTMLElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  // A failed page stops the auto-load: the retry button below loads it on demand.
  const autoLoad = hasMore && !loadingMore && !pageError;
  const savedUuid = results.find((s) => isSavedStation(s, savedStation))?.stationuuid;
  useLayoutEffect(() => {
    const list = listRef.current;
    const back = returnToRef.current;
    if (!list || !back) return;
    returnToRef.current = null;
    list.scrollTop = back.top;
    const rows = [...list.querySelectorAll<HTMLElement>(".rs-open")];
    const row = rows.find((el) => el.dataset.uuid === back.uuid);
    (row ?? list).focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
  }, [returnToRef]);
  // The retry button leaves with its error: keep the focus in the list.
  const retry = (load: () => void | Promise<void>) => () => {
    listRef.current?.focus({ preventScroll: true });
    void load();
  };
  useEffect(() => {
    const el = sentinelRef.current;
    // shortcut: browsers without IntersectionObserver get no further pages, add a fallback if one is supported
    if (!el || !autoLoad || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void onLoadMore();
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
      {/* Always mounted, so that a screen reader hears the number when the answer arrives. */}
      <output className="visually-hidden">
        {answered && !loading && t("presets.searchCount", { count: results.length })}
      </output>
      {onSkip && results.length > 0 && (
        <a
          className="ui-link rs-skip"
          href="#rs-after"
          onClick={(e) => {
            e.preventDefault();
            onSkip();
          }}
        >
          {t("presets.searchSkip")}
        </a>
      )}
      {error && (
        <div className="search-error">
          <LoadError variant="inline" message={error} onRetry={retry(search.retry)} />
        </div>
      )}
      {loading && (
        <div className="rs-note">
          <Loading label={t("presets.searchLoading")} />
        </div>
      )}
      {!loading && !error && query.trim().length < SEARCH_MIN_LENGTH && (
        <div className="rs-note rs-note--hint">
          {Icon.Search(20)}
          <span>{t("presets.searchHint")}</span>
        </div>
      )}
      {answered && !loading && results.length === 0 && (
        <div className="rs-note rs-note--state">
          <EmptyNotice
            plain
            icon={Icon.Search(32)}
            text={t("presets.searchEmpty")}
            action={
              <button type="button" className="btn btn-outline" onClick={search.clearInput}>
                {t("presets.searchClear")}
              </button>
            }
          />
        </div>
      )}
      <ul className="rs-list">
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
                <div className="rs-name" title={station.name}>
                  {station.name}
                </div>
                {playMark?.id === station.stationuuid && <PlayingBadge state={playMark.state} />}
                {/* cut off with an ellipsis: the tooltip holds the whole name and country */}
                <div className="rs-country" title={station.country || undefined}>
                  {station.country}
                </div>
              </div>
            </>
          );
          const starting = playMark?.state === "starting";
          const mark = playMark?.id === station.stationuuid ? playMark.state : undefined;
          const saved = station.stationuuid === savedUuid;
          const save = saveLabel(station.name);
          const saving = savingId === station.stationuuid;
          return (
            <li key={station.stationuuid} className="rs-item rs-item--play" data-play={mark}>
              <button
                type="button"
                className="rs-open"
                data-uuid={station.stationuuid}
                aria-current={saved ? "true" : undefined}
                ref={saved ? scrollIntoList : undefined}
                onClick={() => onOpenDetail(station.stationuuid, listRef.current?.scrollTop ?? 0)}
              >
                {face}
              </button>
              <span className="dlb-acts">
                {onPlay && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm rs-act-play"
                    aria-label={t("browse.playLabel", { title: station.name })}
                    title={t("browse.playLabel", { title: station.name })}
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
                )}
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  aria-label={save}
                  title={save}
                  disabled={starting || (!!savingId && !saving)}
                  {...busyProps(saving)}
                  onClick={() => {
                    if (!saving) onSave(station);
                  }}
                >
                  {saving ? <span className="spinner-small" aria-hidden="true" /> : Icon.Save(18)}
                  <span className="dlb-lbl">{t("browse.save")}</span>
                </button>
              </span>
            </li>
          );
        })}
      </ul>
      {loadingMore && (
        <div className="rs-note">
          <Loading label={t("presets.loadingMore")} />
        </div>
      )}
      {pageError && (
        <div className="rs-note--retry">
          <LoadError variant="inline" message={pageError} onRetry={retry(onLoadMore)} />
        </div>
      )}
      {hasMore && !pageError && <div ref={sentinelRef} aria-hidden="true" />}
    </section>
  );
}

function dockText(play: PlayStatus | null, t: TFunction, device: string): string {
  if (!play) return t("browse.idleHint");
  return t(play.state === "starting" && play.buffered ? "browse.buffering" : "browse.starting", {
    device,
  });
}

/** Icon of the dock line: buffered stream, starting playback or a plain hint. The spinner of a
 * start is in the button that was pressed. */
function DockIcon({ play }: Readonly<{ play: PlayStatus | null }>) {
  let icon = Icon.Info(20);
  if (play) icon = play.state === "starting" && play.buffered ? Icon.Equalizer(20) : Icon.Play(20);
  return (
    <span className="rs-dock-info" aria-hidden="true">
      {icon}
    </span>
  );
}

interface PlayDockProps {
  device: string;
  play: PlayStatus | null;
  onRetry: () => void;
  /** The setup wizard of this speaker, for a speaker that is not set up */
  setupPath: string;
  /** Called when the user leaves the dialog for the setup */
  onLeave?: () => void;
}

/** Fixed status area of the play mode: the content above never moves when the state changes. */
function PlayDock({ device, play, onRetry, setupPath, onLeave }: Readonly<PlayDockProps>) {
  const { t } = useTranslation();
  if (play?.state === "failed") {
    return (
      <div className="rs-dock">
        <LoadError
          variant="inline"
          title={t("browse.failedTitle")}
          message={play.message}
          onRetry={onRetry}
        />
        {play.notSetUp && (
          <Link className="ui-link rs-dock-setup" to={setupPath} onClick={onLeave}>
            {t("browse.startSetup")}
          </Link>
        )}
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
          <DockIcon play={play} />
          <span className={play ? "rs-dock-title" : "ui-small"}>{dockText(play, t, device)}</span>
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
  // A DLNA start fails sooner: the speaker gives up on a folder within seconds, silently.
  const dlnaStarting = playStarting && !!play.dlna;
  useEffect(() => {
    if (!playStarting) return;
    const wait = dlnaStarting ? DLNA_START_TIMEOUT_MS : START_TIMEOUT_MS;
    const timer = setTimeout(() => setPlay((p) => failedStart(p, t)), wait);
    return () => clearTimeout(timer);
  }, [playStarting, dlnaStarting, t]);
  useStartFailureCause(play, setPlay);
  // Only a new source error ends a start; one already shown before the click does not.
  useEffect(() => {
    if (!sourceError) return;
    const { notSetUp, code } = sourceError as { notSetUp?: boolean; code?: number };
    setPlay((p) => failedStart(p, t, notSetUp === true, code));
  }, [sourceError, t]);
  return { play, setPlay, playStarting };
}

/** After a DLNA start failed without a known cause, asks the server why and names it. */
function useStartFailureCause(
  play: PlayStatus | null,
  setPlay: Dispatch<SetStateAction<PlayStatus | null>>
) {
  const { t } = useTranslation();
  const check = play?.state === "failed" ? play.check : undefined;
  useEffect(() => {
    if (!check) return;
    let live = true;
    const settle = (causeKey: string | undefined) => {
      if (!live) return;
      setPlay((p) =>
        p?.state === "failed" && p.check === check
          ? { state: "failed", key: p.key, message: causeKey ? t(causeKey) : p.message }
          : p
      );
    };
    Promise.resolve()
      .then(() => getStartFailure(check.serverId, check.objectId, check.isContainer))
      .then(
        (r) => settle(CAUSE_KEYS[r?.cause ?? ""]),
        () => settle(undefined)
      );
    return () => {
      live = false;
    };
  }, [check, setPlay, t]);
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
      const dlna =
        body.kind === "dlna"
          ? { serverId: body.server_id, objectId: body.object_id, isContainer: body.is_container }
          : undefined;
      const location = dlna ? item.location : undefined;
      setPlay((p) => startedPlay(p, key, item.name, location, dlna));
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
  // The shown results (or their absence) are the answer to the query, not a leftover or a guess.
  const [answered, setAnswered] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const handleSearch = (
    searchQuery: string,
    provider: RadioProviderType = radioProvider,
    type: SearchType = searchType
  ) => {
    setQuery(searchQuery);
    setAnswered(false);
    setError(null);
    setPageError(null);
    setOffset(0);
    setHasMore(false);
    if (searchQuery.trim().length < SEARCH_MIN_LENGTH) {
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
      // Aborted by a newer search: that one ends the loading state.
      if (!page) return;
      if (page.ok) {
        setResults(page.stations);
        setAnswered(true);
        setHasMore(page.hasMore);
        setError(null);
      } else {
        setError(page.message);
        setResults([]);
        setHasMore(false);
      }
      setLoading(false);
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
    setResults([]);
    setAnswered(false);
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
    setAnswered(false);
  };

  return {
    query,
    results,
    answered,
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
    /** The failed search again, unchanged. */
    retry: () => handleSearch(query),
    reset,
    clear,
    inputRef,
    clearInput: () => {
      handleSearch("");
      inputRef.current?.focus();
    },
  };
}
type StationSearch = ReturnType<typeof useStationSearch>;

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
  const [saveError, setSaveError] = useState<SaveError | null>(null);
  // The id of the station being saved: its button shows the progress.
  const [savingId, setSavingId] = useState<string | null>(null);
  const [detailUuid, setDetailUuid] = useState<string | null>(null);
  const returnToRef = useRef<ReturnRow | null>(null);
  const detailRowRef = useRef<ReturnRow | null>(null);
  // Play mode's "Save": what the slot picker saves, through the preset mode's paths.
  const [pick, setPick] = useState<{
    title: string;
    save: (presetNumber: number) => void | Promise<void>;
  } | null>(null);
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
    setSavingId(null);
    setDetailUuid(null);
    setPlay(null);
    setPick(null);
    setSearchMode(presetMode(existingPreset));
    setManualUrl(manualFields.url);
    setManualName(manualFields.name);
    setManualFavicon(manualFields.favicon);
  }, [isOpen, existingPreset, playOn, resetSearch, setPlay]);
  useTuneinStreamUrl(isOpen, existingPreset, playOn, setManualUrl);

  // The slot is passed on only when picked: the preset mode's call keeps its two arguments.
  const handleSelect = async (station: RadioStation, ...target: [PresetSourceTab, number?]) => {
    search.setError(null);
    setSaveError(null);
    setSavingId(station.stationuuid);

    try {
      await onStationSelect(station, ...target);
      search.clear();
      setDetailUuid(null);
      onClose?.();
    } catch (err) {
      setSaveError(toSaveError(t, err));
      console.error("Failed to save station:", err);
    } finally {
      setSavingId(null);
      setPick(null);
    }
  };

  const playStation = (station: RadioStation) =>
    playStart.handlePlay(
      station.stationuuid,
      station.name,
      () => stationStreamUrl(station, search.radioProvider),
      station.favicon
    );

  /** Preset mode saves into its own slot at once; play mode asks for the slot first. */
  const saveStation = (station: RadioStation, sourceTab: PresetSourceTab) => {
    if (!playOn) return void handleSelect(station, sourceTab);
    setPick({ title: station.name, save: (n) => handleSelect(station, sourceTab, n) });
  };

  /** Accessible name of a save button: the target slot, or "as preset" when one is picked next. */
  const saveLabel = (name: string) =>
    presetNumber
      ? t("browse.saveToLabel", { title: name, number: presetNumber })
      : t("browse.saveLabel", { title: name });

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
    savingId,
    saving: savingId !== null,
    detailUuid,
    setDetailUuid,
    returnToRef,
    openDetail: (uuid: string, top: number) => {
      detailRowRef.current = { uuid, top };
      setSaveError(null);
      setDetailUuid(uuid);
    },
    /** Back to the list: the row that opened the detail takes the focus. */
    closeDetail: () => {
      returnToRef.current = detailRowRef.current;
      setSaveError(null);
      setDetailUuid(null);
    },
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
    saveLabel,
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

/** The page behind "Start setup". */
const setupWizardPath = (deviceId = "") =>
  `/setup-wizard?deviceId=${encodeURIComponent(deviceId)}&mode=setup`;

function DialogDock({ d }: Readonly<{ d: Dialog }>) {
  if (!d.playOn) return null;
  return (
    <PlayDock
      device={d.playOn}
      play={d.play}
      onRetry={d.retryPlay}
      setupPath={setupWizardPath(d.deviceId)}
      onLeave={d.onClose}
    />
  );
}

/** Why the last save failed, next to the buttons that save. */
function SaveErrorBox({ error }: Readonly<{ error: SaveError }>) {
  return (
    <div className="wz-status wz-status--error" role="alert">
      <span className="wz-icon" aria-hidden="true">
        {Icon.CircleX(22)}
      </span>
      <div className="wz-status-body">
        <span className="wz-status-text">{error.text}</span>
      </div>
    </div>
  );
}

/** The optional detail of one station: back to the list, and the row's own actions. */
function DetailView({ d, uuid }: Readonly<{ d: Dialog; uuid: string }>) {
  const { playOn, playStation, saveStation } = d;
  const station = (s: StationDetailData): RadioStation => ({
    stationuuid: s.uuid,
    name: s.name,
    country: s.country,
    url: s.url,
    favicon: s.favicon ?? undefined,
    homepage: s.homepage ?? undefined,
  });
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
        saveLabel={d.saveLabel}
        saving={d.saving}
        notice={d.saveError && <SaveErrorBox error={d.saveError} />}
        busy={d.playStarting}
        onPlay={playOn ? (s) => playStation(station(s)) : undefined}
        onSelect={(s) => saveStation(station(s), d.search.radioProvider)}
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
  const inputId = useId();
  const { query, searchType, radioProvider, handleSearch, inputRef, clearInput } = d.search;
  return (
    <div className="rs-ctx">
      <SearchTypeTabs
        searchType={searchType}
        onChange={(type) => {
          d.search.setSearchType(type);
          if (query.trim().length >= SEARCH_MIN_LENGTH) handleSearch(query, radioProvider, type);
        }}
      />
      <div className="ui-field">
        <label className="ui-label" htmlFor={inputId}>
          {t("presets.searchLabel")}
        </label>
        <div className="ls-field">
          <input
            ref={inputRef}
            id={inputId}
            type="search"
            className="ui-input rs-search"
            placeholder={t(`presets.searchPlaceholder.${searchType}`)}
            value={query}
            onChange={(e) => {
              d.setSaveError(null);
              handleSearch(e.target.value);
            }}
            data-autofocus
          />
          {query !== "" && (
            <button
              type="button"
              className="ls-clear"
              aria-label={t("dlna.search.clear")}
              title={t("dlna.search.clear")}
              onClick={clearInput}
            >
              <span className="ls-clear-dot">{Icon.X(18)}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

interface ManualFieldProps {
  /** Prefix of the ids of the field and its lines */
  id: string;
  dataTest: string;
  label: string;
  type: "text" | "url";
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  help: string;
  /** Shown while the field is empty: why the action is locked */
  required?: string;
  error?: string | null;
  /** The error came back from the save: read it out */
  errorIsNew?: boolean;
  readOnly: boolean;
  autoFocus?: boolean;
}

/** Text field of the stream tab: label, field, format hint, then what is missing or wrong. */
function ManualField({
  id,
  dataTest,
  label,
  type,
  value,
  onChange,
  placeholder,
  help,
  required,
  error,
  errorIsNew,
  readOnly,
  autoFocus,
}: Readonly<ManualFieldProps>) {
  const missing = !!required && value.trim() === "";
  const lines = [`${id}-help`, missing && `${id}-required`, error && `${id}-error`];
  return (
    <div className="ui-field">
      <label className="ui-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        type={type}
        className="ui-input"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        readOnly={readOnly}
        data-test={dataTest}
        aria-describedby={lines.filter(Boolean).join(" ")}
        aria-invalid={error ? true : undefined}
        data-autofocus={autoFocus || undefined}
      />
      <div id={`${id}-help`} className="ui-field-hint">
        {help}
      </div>
      {missing && (
        <div id={`${id}-required`} className="ui-field-hint">
          {required}
        </div>
      )}
      {error && (
        <div id={`${id}-error`} className="ui-field-error" role={errorIsNew ? "alert" : undefined}>
          {Icon.CircleX(16)}
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}

/** Ids of the lines that say why an action of the stream tab is locked. */
function lockReasons(d: Dialog, { name }: { name: boolean }): string | undefined {
  const ids = [
    !d.manualUrl.trim() && "manual-stream-url-required",
    d.urlInvalid && "manual-stream-url-error",
    name &&
      !d.manualName.trim() &&
      // the play mode's hint of the name field already is the reason
      (d.playOn ? "manual-station-name-help" : "manual-station-name-required"),
    name && !d.playOn && d.faviconInvalid && "manual-favicon-error",
  ].filter(Boolean);
  return ids.length ? ids.join(" ") : undefined;
}

/** The stream URL field at the top of the manual tab. */
function ManualUrlBar({ d }: Readonly<{ d: Dialog }>) {
  const { t } = useTranslation();
  const unreachable = d.saveError?.atUrl ? d.saveError.text : null;
  return (
    <div className="rs-ctx">
      <ManualField
        id="manual-stream-url"
        dataTest="manual-stream-url"
        label={t("presets.manualStreamMode")}
        type="url"
        placeholder={t("presets.manualStreamUrlPlaceholder")}
        value={d.manualUrl}
        onChange={(value) => {
          d.setManualUrl(value);
          d.setSaveError(null);
        }}
        help={t("presets.manualStreamUrlHelp")}
        required={t("presets.manualUrlRequired")}
        error={d.urlInvalid ? t("presets.manualInvalidUrl") : unreachable}
        errorIsNew={!!unreachable}
        readOnly={d.saving}
        autoFocus
      />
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
        onModeChange={(mode) => {
          d.setSearchMode(mode);
          d.setSaveError(null);
        }}
        onProviderChange={d.search.setRadioProvider}
        onManualMode={() => {
          // Keep the query and its results: switching back to a provider shows them again
          d.setSearchMode("manual");
          d.setSaveError(null);
          d.search.setError(null);
          d.setDetailUuid(null);
        }}
        onDlnaMode={
          d.dlnaTab
            ? () => {
                d.setSearchMode("dlna");
                d.setSaveError(null);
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
          onLeave={onClose}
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
          onLeave={onClose}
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
      <ManualField
        id="manual-station-name"
        dataTest="manual-station-name"
        label={t("presets.manualStationNameLabel")}
        type="text"
        value={manualName}
        onChange={d.setManualName}
        help={t("browse.streamNameHint")}
        readOnly={d.saving}
      />
      {d.saveError && !d.saveError.atUrl && <SaveErrorBox error={d.saveError} />}
      <button
        className="btn btn-primary btn-block-phone rs-submit"
        disabled={!isValidHttpUrl(manualUrl)}
        aria-describedby={lockReasons(d, { name: false })}
        {...busyProps(playStarting)}
        onClick={() => {
          if (playStarting) return;
          const url = manualUrl.trim();
          d.handlePlay("manual", new URL(url).hostname, () => url);
        }}
      >
        {playStarting ? <span className="spinner-small" aria-hidden="true" /> : Icon.Play(18)}
        {t("browse.play")}
      </button>
      <button
        className="btn btn-secondary btn-block-phone rs-submit"
        aria-label={manualName.trim() ? d.saveLabel(manualName.trim()) : undefined}
        aria-describedby={lockReasons(d, { name: true })}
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
        {t("browse.save")}
      </button>
    </section>
  );
}

/** Preset mode's stream URL tab: name, favicon and the button that uses the station. */
function ManualPresetSection({ d }: Readonly<{ d: Dialog }>) {
  const { t } = useTranslation();
  const { manualName, manualUrl, manualFavicon, faviconInvalid } = d;
  const incomplete = !manualName.trim() || !isValidHttpUrl(manualUrl) || faviconInvalid;
  return (
    <section
      className="rs-manual rs-scroll"
      tabIndex={0} // NOSONAR(S6845): scrollable region must be keyboard-focusable (WCAG 2.1.1)
      aria-label={t("presets.manualStreamMode")}
    >
      <ManualField
        id="manual-station-name"
        dataTest="manual-station-name"
        label={t("presets.manualStationNameLabel")}
        type="text"
        value={manualName}
        onChange={d.setManualName}
        help={t("presets.manualStationNameHelp")}
        required={t("presets.manualNameRequired")}
        readOnly={d.saving}
      />
      <ManualField
        id="manual-favicon"
        dataTest="manual-favicon-url"
        label={t("presets.manualFaviconLabel")}
        type="url"
        value={manualFavicon}
        onChange={d.setManualFavicon}
        help={t("presets.manualFaviconHelp")}
        error={faviconInvalid ? t("presets.manualInvalidUrl") : null}
        readOnly={d.saving}
      />
      {d.saveError && !d.saveError.atUrl && <SaveErrorBox error={d.saveError} />}
      <button
        className="btn btn-primary btn-block-phone rs-submit"
        aria-label={manualName.trim() ? d.saveLabel(manualName.trim()) : undefined}
        aria-describedby={lockReasons(d, { name: true })}
        disabled={incomplete}
        {...busyProps(d.saving)}
        onClick={() => {
          if (d.saving) return;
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
        {d.saving ? <span className="spinner-small" aria-hidden="true" /> : Icon.Save(18)}
        {t("browse.save")}
      </button>
    </section>
  );
}

function ProviderResults({ d, onSkip }: Readonly<{ d: Dialog; onSkip?: () => void }>) {
  return (
    <SearchResults
      search={d.search}
      savedStation={d.existingPreset}
      onOpenDetail={d.openDetail}
      returnToRef={d.returnToRef}
      onSkip={onSkip}
      onPlay={d.playOn ? d.playStation : undefined}
      onSave={(station) => d.saveStation(station, d.search.radioProvider)}
      saveLabel={d.saveLabel}
      savingId={d.savingId}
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

/** The dialog without a station detail: head, source bar, the tab's body, dock, delete. */
function BrowseView({ d }: Readonly<{ d: Dialog }>) {
  const { searchMode, playOn, deviceId } = d;
  const afterRef = useRef<HTMLDivElement>(null);
  const deletable = d.hasExistingPreset && d.onDelete;
  return (
    <>
      <BrowseHead d={d} />
      <BrowseBar d={d} />
      {d.dlnaOpen && deviceId ? <DlnaSection d={d} deviceId={deviceId} /> : null}
      {playOn && searchMode === "manual" && <ManualPlaySection d={d} />}
      {searchMode === "manual" && !playOn && <ManualPresetSection d={d} />}
      {searchMode === "provider" && (
        <ProviderResults
          d={d}
          onSkip={playOn || deletable ? () => afterRef.current?.focus() : undefined}
        />
      )}
      {searchMode === "provider" && d.saveError && (
        <div className="rs-save-error">
          <SaveErrorBox error={d.saveError} />
        </div>
      )}
      <div ref={afterRef} id="rs-after" className="rs-after" tabIndex={-1}>
        <DialogDock d={d} />
        {deletable && <DeleteFooter onDelete={deletable} />}
      </div>
    </>
  );
}

export default function RadioSearch(props: Readonly<RadioSearchProps>) {
  const d = useRadioDialog(props);
  const { detailUuid, deviceId, pick } = d;
  const hint = d.dlnaOpen && !detailUuid && d.presetNumber;
  return (
    <>
      <Modal
        open={d.isOpen}
        onClose={() => d.onClose?.()}
        size="lg"
        labelledBy="rs-title"
        describedBy={hint ? "rs-dlna-hint" : undefined}
      >
        {d.isOpen && d.dlnaTab && deviceId ? <PrefetchDlnaServers deviceId={deviceId} /> : null}
        {detailUuid ? <DetailView d={d} uuid={detailUuid} /> : <BrowseView d={d} />}
      </Modal>
      {/* beside the dialog, not in it: the rules of the large dialog do not reach the small one */}
      {d.isOpen && pick && (
        <SlotPicker
          title={pick.title}
          presets={d.presets}
          onPick={pick.save}
          onCancel={() => d.setPick(null)}
        />
      )}
    </>
  );
}
