import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { HAS_TUNEIN_SUPPORT } from "../config/capabilities";
import { getErrorMessage, parseApiError } from "../api/types";
import {
  Alert,
  Avatar,
  Button,
  DialogActions,
  DialogHeader,
  Field,
  Icon,
  ResultList,
  SearchField,
  SegmentedControl,
  StateBox,
  TextInput,
  type ResultItem,
  type SegmentedOption,
} from "../ui";
import { applyHooks } from "../utils/testHooks";
import StationDetail from "./StationDetail";
import ConfirmDialog from "./ConfirmDialog";
import Modal from "./Modal";
import "./RadioSearch.css";
import { userErrorMessage } from "../utils/errorMessages";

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
}

interface RadioSearchProps {
  onStationSelect: (station: RadioStation) => void | Promise<void>;
  isOpen: boolean;
  onClose?: () => void;
  onDelete?: () => void | Promise<void>;
  presetNumber?: number | null;
  hasExistingPreset?: boolean;
  existingPreset?: ExistingPreset | null;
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
type SearchMode = "provider" | "manual";

function isValidHttpUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

const RESULTS_PER_PAGE = 10;
const MAX_RESULTS = 200;

const TITLE_ID = "rs-title";
const MANUAL_REASON_ID = "rs-manual-reason";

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

/** Returns the editable fields of a manually entered preset, or null for provider stations. */
function getManualPresetFields(preset: RadioSearchProps["existingPreset"]) {
  if (!preset?.station_uuid?.startsWith("manual-")) return null;
  return {
    url: preset.station_url ?? "",
    name: preset.station_name,
    favicon: preset.station_favicon ?? "",
  };
}

interface SearchControlsProps {
  readonly query: string;
  readonly searchType: SearchType;
  readonly searchMode: SearchMode;
  readonly radioProvider: RadioProviderType;
  readonly onSearch: (query: string, provider: RadioProviderType, type: SearchType) => void;
  readonly onSearchTypeChange: (type: SearchType) => void;
  readonly onModeChange: (mode: SearchMode) => void;
  readonly onProviderChange: (provider: RadioProviderType) => void;
  readonly onManualMode: () => void;
}

/** Search type and source (provider or own stream URL) above the result list: two single-choice groups. */
function SearchControls({
  query,
  searchType,
  searchMode,
  radioProvider,
  onSearch,
  onSearchTypeChange,
  onModeChange,
  onProviderChange,
  onManualMode,
}: SearchControlsProps) {
  const { t } = useTranslation();
  const canSearch = query.trim().length >= 2;
  const manual = searchMode === "manual";

  const typeOptions: SegmentedOption[] = SEARCH_TYPES.map((st) => ({
    value: st.value,
    label: t(`presets.searchTypeLabel.${st.value}`),
    disabled: manual,
  }));
  const sourceOptions: SegmentedOption[] = [
    ...PROVIDERS.map((p) => ({ value: p.value, label: p.label })),
    { value: "manual", label: t("presets.manualStreamMode") },
  ];

  const chooseSource = (value: string) => {
    if (value === "manual") {
      onManualMode();
      return;
    }
    const provider = value as RadioProviderType;
    onModeChange("provider");
    onProviderChange(provider);
    if (canSearch) onSearch(query, provider, searchType);
  };

  return (
    <div
      className="rs-chips"
      ref={(el) =>
        applyHooks(el, [
          {
            selector: ".ui-seg [role=radio]",
            nth: SEARCH_TYPES.length + PROVIDERS.length,
            attrs: { "data-test": "manual-stream-mode" },
          },
        ])
      }
    >
      <div className="rs-ctl">
        <span className="ui-label" aria-hidden="true">
          {t("presets.searchTypeGroup")}
        </span>
        <SegmentedControl
          variant="text"
          block
          label={t("presets.searchTypeGroup")}
          options={typeOptions}
          value={searchType}
          onChange={(value) => {
            onSearchTypeChange(value as SearchType);
            if (canSearch) onSearch(query, radioProvider, value as SearchType);
          }}
        />
      </div>
      <div className="rs-ctl">
        <span className="ui-label" aria-hidden="true">
          {t("presets.providerGroup")}
        </span>
        <SegmentedControl
          variant="text"
          block
          label={t("presets.providerGroup")}
          options={sourceOptions}
          value={manual ? "manual" : radioProvider}
          onChange={chooseSource}
        />
      </div>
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
  readonly onOpenDetail: (stationUuid: string) => void;
  readonly onLoadMore: () => void;
}

/** Result list with loading, error and empty states. */
function SearchResults({
  error,
  loading,
  results,
  query,
  hasMore,
  loadingMore,
  onOpenDetail,
  onLoadMore,
}: SearchResultsProps) {
  const { t } = useTranslation();
  const items: ResultItem[] = results.map((station) => ({
    key: station.stationuuid,
    title: station.name,
    sub: station.country || undefined,
    avatar: <Avatar size={44} name={station.name} src={station.favicon} />,
    onSelect: () => onOpenDetail(station.stationuuid),
  }));
  const canLoadMore = hasMore && results.length < MAX_RESULTS;

  return (
    <div className="rs-results">
      {error && <Alert variant="error">{error}</Alert>}
      {loading && (
        <ResultList
          label={t("presets.searchResults")}
          items={[]}
          loading
          loadingLabel={t("presets.searchLoading")}
        />
      )}
      {!loading && !error && results.length === 0 && !query.trim() && (
        <StateBox
          className="rs-note rs-note--hint"
          variant="default"
          inline
          compact
          icon={Icon.Search(24)}
          headingLevel={3}
          title={t("presets.searchHint")}
        />
      )}
      {!loading && !error && results.length === 0 && query.trim() && (
        <StateBox
          className="rs-note"
          variant="empty"
          inline
          compact
          icon={Icon.Search(24)}
          headingLevel={3}
          title={t("presets.searchEmpty")}
        />
      )}
      {!loading && results.length > 0 && (
        <ResultList
          label={t("presets.searchResults")}
          items={items}
          onLoadMore={canLoadMore ? onLoadMore : undefined}
          loadMoreLabel={loadingMore ? t("presets.loadingMore") : t("presets.loadMore")}
          loadingMore={loadingMore}
          status={t("presets.resultsShown", "Stations shown: {{count}}", { count: results.length })}
        />
      )}
      {results.length >= MAX_RESULTS && (
        <Alert variant="info" size="sm" emphasis="calm" className="rs-note rs-note--max">
          {t("presets.maxReached", { count: MAX_RESULTS })}
        </Alert>
      )}
    </div>
  );
}

export default function RadioSearch({
  onStationSelect,
  isOpen,
  onClose,
  onDelete,
  presetNumber: _presetNumber,
  hasExistingPreset,
  existingPreset,
}: RadioSearchProps) {
  const { t } = useTranslation();
  const [searchMode, setSearchMode] = useState<SearchMode>("provider");
  const [query, setQuery] = useState("");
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

    setSearchMode(manualFields ? "manual" : "provider");
    setManualUrl(manualFields?.url ?? "");
    setManualName(manualFields?.name ?? "");
    setManualFavicon(manualFields?.favicon ?? "");
  }, [isOpen, existingPreset]);

  // Test hooks of the established Cypress specs: the library renders the field, the rows and the buttons itself
  useEffect(() => {
    if (!isOpen) return;
    const title = document.getElementById(TITLE_ID);
    applyHooks(title?.closest(".dlg-head") ?? null, [
      { selector: ".dlg-close", classes: ["rs-close"] },
    ]);
    applyHooks(title?.closest("dialog") ?? null, [
      { selector: ".ui-search-input", classes: ["rs-search"] },
      { selector: ".ui-search-icon .ui-spinner", classes: ["rs-spinner"] },
      { selector: ".ui-hit:not(.ui-hit--skeleton)", classes: ["rs-item"] },
    ]);
  });

  const handleSearch = async (
    searchQuery: string,
    provider: RadioProviderType = radioProvider,
    type: SearchType = searchType
  ) => {
    setQuery(searchQuery);
    setError(null);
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

  const handleLoadMore = async () => {
    const newOffset = offset + RESULTS_PER_PAGE;
    setLoadingMore(true);

    const controller = new AbortController();

    try {
      const page = await fetchStationPage(
        query,
        searchType,
        radioProvider,
        newOffset,
        controller.signal
      );
      if (!page.ok) {
        setError(page.message ?? t("presets.searchFailed"));
        return;
      }

      setResults((prev) => [...prev, ...page.stations]);
      setOffset(newOffset);
      setHasMore(page.hasMore);
      setError(null);
    } catch (err) {
      if (isAbortError(err)) return;
      setError(userErrorMessage(err));
      console.error("Radio load more error:", err);
    } finally {
      setLoadingMore(false);
    }
  };

  const handleSelect = async (station: RadioStation) => {
    setError(null);
    setSaveError(null);

    try {
      await onStationSelect(station);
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

  const urlInvalid = isInvalidUrlInput(manualUrl);
  const faviconInvalid = isInvalidUrlInput(manualFavicon);
  const manualFormIncomplete = !manualName.trim() || !isValidHttpUrl(manualUrl) || faviconInvalid;
  const showDelete = !!hasExistingPreset && !!onDelete;

  const deleteButton = showDelete ? (
    <Button
      variant="danger-outline"
      icon={Icon.Trash(18)}
      className="rs-delete-btn"
      onClick={onDelete}
      title={t("presets.deletePreset")}
    >
      {t("presets.deletePreset")}
    </Button>
  ) : undefined;
  const closeButton = (
    <Button variant="secondary" onClick={() => onClose?.()}>
      {t("common.close")}
    </Button>
  );

  return (
    <>
      <Modal open={isOpen} onClose={() => onClose?.()} size="lg" labelledBy={TITLE_ID}>
        <DialogHeader
          titleId={TITLE_ID}
          title={t("presets.searchTitle")}
          divided
          onClose={() => onClose?.()}
          closeLabel={t("presets.searchClose")}
        />

        {detailUuid ? (
          <StationDetail
            stationUuid={detailUuid}
            provider={radioProvider}
            onBack={() => setDetailUuid(null)}
            onSelect={(s) =>
              handleSelect({
                stationuuid: s.uuid,
                name: s.name,
                country: s.country,
                url: s.url,
                homepage: s.homepage ?? undefined,
                favicon: s.favicon ?? undefined,
              })
            }
          />
        ) : (
          <>
            <div className="dlg-body rs-body">
              <SearchControls
                query={query}
                searchType={searchType}
                searchMode={searchMode}
                radioProvider={radioProvider}
                onSearch={handleSearch}
                onSearchTypeChange={setSearchType}
                onModeChange={setSearchMode}
                onProviderChange={setRadioProvider}
                onManualMode={() => {
                  // Keep the query and its results: switching back to a provider shows them again
                  setSearchMode("manual");
                  setError(null);
                  setDetailUuid(null);
                }}
              />

              {searchMode === "manual" ? (
                <div className="rs-manual">
                  <Field
                    label={t("presets.manualStreamUrlLabel", "Stream URL")}
                    hint={t("presets.manualStreamUrlHelp")}
                    error={urlInvalid ? t("presets.manualInvalidUrl") : undefined}
                  >
                    <TextInput
                      type="url"
                      inputMode="url"
                      placeholder={t("presets.manualStreamUrlPlaceholder")}
                      value={manualUrl}
                      onChange={(e) => setManualUrl(e.target.value)}
                      data-test="manual-stream-url"
                      data-autofocus
                    />
                  </Field>
                  <Field
                    label={t("presets.manualStationNameLabel", "Station name")}
                    hint={t("presets.manualStationNameHelp")}
                  >
                    <TextInput
                      placeholder={t("presets.manualStationNamePlaceholder")}
                      value={manualName}
                      onChange={(e) => setManualName(e.target.value)}
                      data-test="manual-station-name"
                    />
                  </Field>
                  <Field
                    label={t("presets.manualFaviconLabel", "Logo URL (optional)")}
                    hint={t("presets.manualFaviconHelp")}
                    error={faviconInvalid ? t("presets.manualInvalidUrl") : undefined}
                  >
                    <TextInput
                      type="url"
                      inputMode="url"
                      placeholder={t("presets.manualFaviconPlaceholder")}
                      value={manualFavicon}
                      onChange={(e) => setManualFavicon(e.target.value)}
                      data-test="manual-favicon-url"
                    />
                  </Field>
                  {manualFormIncomplete && (
                    <p className="ui-field-hint" id={MANUAL_REASON_ID} role="status">
                      {t("presets.manualReason", "Enter a valid stream URL and a station name.")}
                    </p>
                  )}
                </div>
              ) : (
                <>
                  <SearchField
                    label={t("presets.searchTitle")}
                    clearLabel={t("presets.searchClear", "Clear search")}
                    value={query}
                    onChange={(value) => void handleSearch(value)}
                    minLength={2}
                    placeholder={t(`presets.searchPlaceholder.${searchType}`)}
                    hint={t("presets.searchHint")}
                    busy={loading}
                    data-autofocus
                  />
                  <SearchResults
                    error={error}
                    loading={loading}
                    results={results}
                    query={query}
                    hasMore={hasMore}
                    loadingMore={loadingMore}
                    onOpenDetail={setDetailUuid}
                    onLoadMore={handleLoadMore}
                  />
                </>
              )}
            </div>

            <DialogActions
              divided
              start={deleteButton}
              cancel={closeButton}
              primary={
                searchMode === "manual" ? (
                  <Button
                    aria-disabled={manualFormIncomplete || undefined}
                    aria-describedby={manualFormIncomplete ? MANUAL_REASON_ID : undefined}
                    onClick={() => {
                      if (manualFormIncomplete) return;
                      void handleSelect({
                        stationuuid: getManualStationUuid(existingPreset),
                        name: manualName.trim(),
                        country: "",
                        url: manualUrl.trim(),
                        favicon: manualFavicon.trim() || undefined,
                      });
                    }}
                  >
                    {t("presets.manualUseStation")}
                  </Button>
                ) : undefined
              }
            />
          </>
        )}
      </Modal>
      {/* A sibling, not a child of the dialog above: Escape on the error cancels only this one (React bubbles `cancel` through its tree) */}
      <ConfirmDialog
        open={saveError !== null}
        title={t("presets.manualStreamErrorTitle")}
        message={saveError ?? ""}
        confirmLabel={t("presets.manualStreamErrorOk")}
        showCancelButton={false}
        onConfirm={() => setSaveError(null)}
        onCancel={() => setSaveError(null)}
      />
    </>
  );
}
