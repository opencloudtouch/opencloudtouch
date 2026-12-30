/**
 * Custom hook for managing device radio presets.
 *
 * Encapsulates all preset state, auto-load on device change,
 * sync from device, set and clear operations.
 */

import { useState, useEffect, useCallback } from "react";
import i18next from "i18next";
import { getDeviceActionError } from "../utils/apiErrors";
import { Preset } from "../components/PresetRow";
import { RadioStation } from "../components/RadioSearch";
import {
  setPreset as setPresetAPI,
  clearPreset as clearPresetAPI,
  getDevicePresets,
  syncPresetsFromDevice,
  type PresetResponse,
  type PresetSyncResponse,
  type PresetSourceTab,
} from "../api/presets";
import { useDeviceEventContext } from "../contexts/DeviceEventContext";
import {
  saveDlnaFromRecent,
  saveDlnaPreset,
  type DlnaRecentSaveRequest,
  type DlnaSaveRequest,
} from "../api/dlna";
import { speakerInUseMessage, userErrorMessage } from "../utils/errorMessages";
import { isApiErrorInstance } from "../api/types";
import { isDeviceOffline } from "../api/offlineDeviceStore";
import { getCachedDeviceData, setCachedDeviceData } from "../utils/deviceDataCache";
import { buildPresetsMap } from "../utils/presetsMap";
import { octDebug } from "../utils/debug";

// --------------------------------------------------------------------------
// Helpers
// --------------------------------------------------------------------------

const EMPTY_PRESETS: Record<number, Preset> = {};

/** The `presets` SSE payload: the full list in the shape of GET /api/presets/{device_id}. */
function isPresetList(value: unknown): value is PresetResponse[] {
  return (
    Array.isArray(value) &&
    value.every(
      (p) =>
        typeof p === "object" &&
        p !== null &&
        "preset_number" in p &&
        typeof p.preset_number === "number"
    )
  );
}

// --------------------------------------------------------------------------
// Hook
// --------------------------------------------------------------------------

export interface UsePresetsResult {
  presets: Record<number, Preset>;
  loading: boolean;
  syncing: boolean;
  /** A failed save, delete or sync */
  error: string | null;
  clearError: () => void;
  /** The presets could not be read; what is stored is unknown */
  loadError: string | null;
  reload: () => void;
  /** Resolves to true when the presets were synced, false when the sync failed (the error is set). */
  /** The sync answer, or null when it failed (the error state is set). */
  /** null: it failed; `refused`: why OCT did not start it (a restore works on the speaker). */
  syncPresets: () => Promise<PresetSyncResponse | { refused: string } | null>;
  assignStation: (
    presetNumber: number,
    station: RadioStation,
    deviceId: string,
    sourceTab: PresetSourceTab
  ) => Promise<void>;
  /** Resolves to true when the preset was deleted, false when it failed (the error is set). */
  removePreset: (presetNumber: number, deviceId: string) => Promise<boolean>;
  /** Resolves to true when the DLNA item was saved, false when it failed (the error is set). */
  saveDlna: (request: DlnaSaveRequest) => Promise<boolean>;
  /** "confirm": the folder does not start with a title; ask, then save with confirm: true. */
  saveDlnaRecent: (request: DlnaRecentSaveRequest) => Promise<boolean | "confirm">;
}

export function usePresets(deviceId: string | undefined): UsePresetsResult {
  // Keyed by device: after a device switch the presets of the previous device must not stay on screen; cached presets of
  // the new device (prefetch) are shown at once.
  const cachedPresets = getCachedDeviceData(deviceId)?.presets;
  const [store, setStore] = useState<{ id: string | undefined; map: Record<number, Preset> }>(
    () => ({
      id: deviceId,
      map: cachedPresets ?? {},
    })
  );
  const presets = store.id === deviceId ? store.map : (cachedPresets ?? EMPTY_PRESETS);
  const setPresets = useCallback(
    (
      value: Record<number, Preset> | ((prev: Record<number, Preset>) => Record<number, Preset>)
    ) => {
      setStore((prev) => {
        const cached = getCachedDeviceData(deviceId)?.presets;
        const base = prev.id === deviceId ? prev.map : (cached ?? {});
        return { id: deviceId, map: typeof value === "function" ? value(base) : value };
      });
    },
    [deviceId]
  );
  useEffect(() => {
    if (deviceId && store.id === deviceId) setCachedDeviceData(deviceId, { presets: store.map });
  }, [deviceId, store]);
  const [loadingFlag, setLoadingFlag] = useState(false);
  // The device whose presets have been answered (or skipped as offline) at least once
  const [loadedId, setLoadedId] = useState<string>();
  // Without presets to show, the skeleton stays from the first frame until the first answer: never
  // empty slots that could open an "empty slot" dialog (also during the debounce)
  const unanswered = !!deviceId && loadedId !== deviceId;
  // A refresh behind cached presets must not replace them with the skeleton (the page would flash on every visit)
  const loading = Object.keys(presets).length === 0 && (unanswered || loadingFlag);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadFailure, setLoadFailure] = useState<{ id: string; message: string } | null>(null);

  const loadPresets = useCallback(
    async (deviceId: string) => {
      setLoadingFlag(true);
      setLoadFailure(null);

      try {
        const devicePresets = await getDevicePresets(deviceId);

        if (!Array.isArray(devicePresets)) {
          console.error("[usePresets] getDevicePresets returned non-array:", devicePresets);
          setPresets({});
          return;
        }

        // Auto-sync from device if no presets found in database
        if (devicePresets.length === 0) {
          octDebug("usePresets", `No presets in DB for ${deviceId}, syncing from device...`);
          try {
            const syncResult = await syncPresetsFromDevice(deviceId);
            octDebug("usePresets", `Auto-sync result: ${syncResult.message}`);

            const syncedPresets = await getDevicePresets(deviceId);
            if (Array.isArray(syncedPresets)) {
              setPresets(buildPresetsMap(syncedPresets));
              return;
            }
          } catch (syncErr) {
            console.warn(`[usePresets] Auto-sync failed: ${syncErr}`);
            // Fall through: show empty presets, user can manually sync
          }
        }

        setPresets(buildPresetsMap(devicePresets));
      } catch (err) {
        console.error("[usePresets] Failed to load presets:", err);
        setLoadFailure({
          id: deviceId,
          message: getDeviceActionError(i18next.t, err, "errors.presetsLoadFailed"),
        });
      } finally {
        setLoadingFlag(false);
        setLoadedId(deviceId);
      }
    },
    [setPresets]
  );

  // ------------------------------------------------------------------
  // Load presets when device changes (debounced to avoid rapid re-sync
  // when user swipes quickly between devices)
  // ------------------------------------------------------------------
  useEffect(() => {
    setError(null); // it belongs to the speaker shown before; the load itself must not hide a failed save
    if (!deviceId) return;

    // Don't load presets for offline devices — no backend requests
    if (isDeviceOffline(deviceId)) {
      setPresets({});
      setLoadingFlag(false);
      setLoadedId(deviceId);
      return;
    }

    // REFACT-120: 500ms debounce — only sync after user settles on a device
    const SYNC_DEBOUNCE_MS = 500;

    const timer = setTimeout(() => {
      void loadPresets(deviceId);
    }, SYNC_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [deviceId, setPresets, loadPresets]);

  // A preset changed on the speaker (another app, a background sync): the backend pushes the full list
  const { subscribe } = useDeviceEventContext();
  useEffect(() => {
    if (!deviceId) return;
    return subscribe("presets", deviceId, (data) => {
      if (!isPresetList(data.presets)) return;
      setPresets(buildPresetsMap(data.presets));
      setLoadFailure(null);
    });
  }, [deviceId, subscribe, setPresets]);

  // ------------------------------------------------------------------
  // Manual sync
  // ------------------------------------------------------------------
  const syncPresets = async (): Promise<PresetSyncResponse | { refused: string } | null> => {
    if (!deviceId) return null;

    setSyncing(true);
    setError(null);

    try {
      const result = await syncPresetsFromDevice(deviceId);
      octDebug("usePresets", result.message);

      const devicePresets = await getDevicePresets(deviceId);

      if (!Array.isArray(devicePresets)) {
        console.error("[usePresets] getDevicePresets returned non-array:", devicePresets);
        setPresets({});
        return null;
      }

      setPresets(buildPresetsMap(devicePresets));
      setLoadFailure(null);
      return result;
    } catch (err) {
      console.error("[usePresets] Failed to sync presets:", err);
      setError(getDeviceActionError(i18next.t, err, "errors.presetsSyncFailed"));
      const refused = speakerInUseMessage(err);
      return refused === null ? null : { refused };
    } finally {
      setSyncing(false);
    }
  };

  // ------------------------------------------------------------------
  // Assign a station to a preset slot
  // ------------------------------------------------------------------
  const assignStation = async (
    presetNumber: number,
    station: RadioStation,
    deviceId: string,
    sourceTab: PresetSourceTab
  ) => {
    setLoadingFlag(true);
    setError(null);

    try {
      await setPresetAPI({
        device_id: deviceId,
        preset_number: presetNumber,
        station_uuid: station.stationuuid,
        station_name: station.name,
        station_url: station.url || "",
        station_homepage: station.homepage,
        station_favicon: station.favicon,
        source_tab: sourceTab,
      });

      setPresets((prev) => ({
        ...prev,
        [presetNumber]: {
          station_uuid: station.stationuuid,
          station_name: station.name,
          station_favicon: station.favicon,
          station_url: station.url,
          source: "LOCAL_INTERNET_RADIO",
          source_tab: sourceTab,
        },
      }));
    } catch (err) {
      console.error("[usePresets] Failed to save preset:", err);
      setError(getDeviceActionError(i18next.t, err, "errors.presetSaveFailed"));
      throw err;
    } finally {
      setLoadingFlag(false);
    }
  };

  // ------------------------------------------------------------------
  // Remove a preset slot
  // ------------------------------------------------------------------
  const removePreset = async (presetNumber: number, deviceId: string) => {
    setLoadingFlag(true);
    setError(null);

    try {
      await clearPresetAPI(deviceId, presetNumber);

      setPresets((prev) => {
        const next = { ...prev };
        delete next[presetNumber];
        return next;
      });
      return true;
    } catch (err) {
      console.error("[usePresets] Failed to clear preset:", err);
      setError(getDeviceActionError(i18next.t, err, "errors.presetClearFailed"));
      return false;
    } finally {
      setLoadingFlag(false);
    }
  };

  // ------------------------------------------------------------------
  // Save a DLNA item to a preset slot
  // ------------------------------------------------------------------
  const applySaved = (saved: Awaited<ReturnType<typeof saveDlnaPreset>>) =>
    setPresets((prev) => ({
      ...prev,
      [saved.preset_number]: {
        station_uuid: saved.station_uuid,
        station_name: saved.station_name,
        station_url: saved.station_url,
        station_favicon: saved.station_favicon ?? undefined,
        source: saved.source ?? undefined,
        dlna: saved.dlna,
        source_account: saved.source_account,
        station_artist: saved.station_artist,
      },
    }));

  const saveDlna = async (request: DlnaSaveRequest): Promise<boolean> => {
    setError(null);
    try {
      applySaved(await saveDlnaPreset(request));
      return true;
    } catch (err) {
      console.error("[usePresets] Failed to save media preset:", err);
      setError(userErrorMessage(err));
      return false;
    }
  };

  const saveDlnaRecent = async (request: DlnaRecentSaveRequest): Promise<boolean | "confirm"> => {
    setError(null);
    try {
      applySaved(await saveDlnaFromRecent(request));
      return true;
    } catch (err) {
      if (isApiErrorInstance(err) && err.code === "dlna_folder_no_audio_first") return "confirm";
      console.error("[usePresets] Failed to save media preset:", err);
      setError(userErrorMessage(err));
      return false;
    }
  };

  return {
    saveDlna,
    saveDlnaRecent,
    presets,
    loading,
    syncing,
    error,
    clearError: () => setError(null),
    loadError: loadFailure && loadFailure.id === deviceId ? loadFailure.message : null,
    reload: () => {
      if (deviceId) void loadPresets(deviceId);
    },
    syncPresets,
    assignStation,
    removePreset,
  };
}
