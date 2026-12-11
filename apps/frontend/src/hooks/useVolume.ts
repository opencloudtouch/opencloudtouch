/**
 * Custom hook for device volume control.
 *
 * Uses SSE push events for real-time volume updates.
 * Debounces volume changes to avoid flooding the device API.
 */

import { useState, useEffect, useRef, useCallback } from "react";
import {
  getVolume,
  setVolume as setVolumeApi,
  setMute as setMuteApi,
  isDeviceOfflineError,
  type VolumeState,
} from "../api/devices";
import { isDeviceOffline, markDeviceOffline, markDeviceOnline } from "../api/offlineDeviceStore";
import { useDeviceEventContext } from "../contexts/DeviceEventContext";
import { isOfflineConnection } from "./useDeviceEvents";
import i18next from "i18next";
import { getDeviceActionError } from "../utils/apiErrors";
import { octDebug } from "../utils/debug";
import { getCachedDeviceData, setCachedDeviceData } from "../utils/deviceDataCache";

const THROTTLE_MS = 150;

export interface UseVolumeResult {
  volume: number;
  muted: boolean;
  loading: boolean;
  deviceOffline: boolean;
  setDeviceVolume: (level: number) => void;
  toggleMute: () => void;
}

/**
 * @param onError called with a translated message when the volume or mute change fails (the page shows it as a toast);
 *   the slider is rolled back to the volume the device really has.
 */
export function useVolume(
  deviceId: string | undefined,
  onError?: (message: string) => void
): UseVolumeResult {
  // Keyed by device (see useNowPlaying): no volume of the previous device after a switch, cached value at once.
  const [store, setStore] = useState<{ id: string | undefined; volume: number; muted: boolean }>(
    () => ({
      id: deviceId,
      volume: getCachedDeviceData(deviceId)?.volume?.actual ?? 0,
      muted: getCachedDeviceData(deviceId)?.volume?.muted ?? false,
    })
  );
  const cachedVolume = getCachedDeviceData(deviceId)?.volume;
  const volume = store.id === deviceId ? store.volume : (cachedVolume?.actual ?? 0);
  const muted = store.id === deviceId ? store.muted : (cachedVolume?.muted ?? false);
  const setVolume = useCallback(
    (value: number) =>
      setStore((prev) => {
        const cached = getCachedDeviceData(deviceId)?.volume;
        return {
          id: deviceId,
          volume: value,
          muted: prev.id === deviceId ? prev.muted : (cached?.muted ?? false),
        };
      }),
    [deviceId]
  );
  const setMuted = useCallback(
    (value: boolean) =>
      setStore((prev) => {
        const cached = getCachedDeviceData(deviceId)?.volume;
        return {
          id: deviceId,
          volume: prev.id === deviceId ? prev.volume : (cached?.actual ?? 0),
          muted: value,
        };
      }),
    [deviceId]
  );
  useEffect(() => {
    if (deviceId && store.id === deviceId)
      setCachedDeviceData(deviceId, {
        volume: { actual: store.volume, target: store.volume, muted: store.muted },
      });
  }, [deviceId, store]);
  const [loading, setLoading] = useState(false);
  const [deviceOffline, setDeviceOffline] = useState(false);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pendingVolumeRef = useRef(false);
  const offlineRef = useRef(false);

  const { subscribe } = useDeviceEventContext();

  // Fetch volume from device (initial load only)
  const fetchVolume = useCallback(async () => {
    if (!deviceId) return;
    // Session-level offline check
    if (isDeviceOffline(deviceId)) {
      if (!offlineRef.current) {
        offlineRef.current = true;
        setDeviceOffline(true);
      }
      return;
    }
    try {
      const vol: VolumeState = await getVolume(deviceId);
      setVolume(vol.actual);
      setMuted(vol.muted);
      setDeviceOffline(false);
      offlineRef.current = false;
    } catch (err) {
      if (isDeviceOfflineError(err)) {
        markDeviceOffline(deviceId);
        setDeviceOffline(true);
        offlineRef.current = true;
      }
      console.warn("[useVolume] Failed to fetch volume:", err);
    }
  }, [deviceId, setMuted, setVolume]);

  // Initial fetch on mount / device change
  useEffect(() => {
    if (!deviceId) {
      setDeviceOffline(false);
      offlineRef.current = false;
      return;
    }

    // If device is already known offline in session store, skip ALL requests
    if (isDeviceOffline(deviceId)) {
      setDeviceOffline(true);
      offlineRef.current = true;
      return;
    }

    // Reset offline state on device change
    setDeviceOffline(false);
    offlineRef.current = false;

    setLoading(true);
    void fetchVolume().finally(() => setLoading(false));
  }, [deviceId, fetchVolume]);

  // SSE subscription for volume push events
  useEffect(() => {
    if (!deviceId) return;

    const unsubscribe = subscribe("volume", deviceId, (data) => {
      // Suppress push updates during active drag
      if (pendingVolumeRef.current) {
        octDebug("Volume", "suppressed SSE during drag", data);
        return;
      }

      octDebug("Volume", `← SSE volume for ${deviceId}`, {
        actual: data.actual,
        muted: data.muted,
      });

      // Typed by the contract, but still checked: an older backend may omit a field
      if (typeof data.actual === "number") setVolume(data.actual);
      if (typeof data.muted === "boolean") setMuted(data.muted);

      // Device is responding via SSE — it's online
      if (offlineRef.current) {
        offlineRef.current = false;
        setDeviceOffline(false);
      }
    });

    const unsubConnection = subscribe("connection", deviceId, (data) => {
      if (isOfflineConnection(data.connection_state)) {
        octDebug("Volume", `← SSE connection ${String(data.connection_state)} → offline`, data);
        markDeviceOffline(deviceId);
        setDeviceOffline(true);
        offlineRef.current = true;
      } else if (data.connection_state === "connected" && offlineRef.current) {
        markDeviceOnline(deviceId);
        offlineRef.current = false;
        setDeviceOffline(false);
      }
    });

    return () => {
      unsubscribe();
      unsubConnection();
    };
  }, [deviceId, setMuted, setVolume, subscribe]);

  // Throttled volume setter — sends API calls during drag, not just on drop
  const setDeviceVolume = useCallback(
    (level: number) => {
      if (!deviceId) return;
      setVolume(level); // Optimistic update
      pendingVolumeRef.current = true;

      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = setTimeout(async () => {
        try {
          const vol = await setVolumeApi(deviceId, level);
          setVolume(vol.actual);
          if (vol.muted) {
            // Auto-unmute when slider is moved while muted
            const unmuteVol = await setMuteApi(deviceId, false);
            setMuted(unmuteVol.muted);
            setVolume(unmuteVol.actual);
          } else {
            setMuted(vol.muted);
          }
        } catch (err) {
          console.error("[useVolume] Failed to set volume:", err);
          onError?.(getDeviceActionError(i18next.t, err, "errors.volumeFailed"));
          // roll back to the volume the device really has
          getVolume(deviceId)
            .then((real) => {
              setVolume(real.actual);
              setMuted(real.muted);
            })
            .catch(() => {});
        } finally {
          pendingVolumeRef.current = false;
        }
      }, THROTTLE_MS);
    },
    [deviceId, setMuted, setVolume, onError]
  );

  // Mute toggler
  const toggleMute = useCallback(() => {
    if (!deviceId) return;
    const newMuted = !muted;
    setMuted(newMuted); // Optimistic update
    setMuteApi(deviceId, newMuted)
      .then((vol) => {
        setMuted(vol.muted);
        setVolume(vol.actual);
      })
      .catch((err) => {
        console.error("[useVolume] Failed to toggle mute:", err);
        setMuted(!newMuted); // Rollback
        onError?.(getDeviceActionError(i18next.t, err, "errors.volumeFailed"));
      });
  }, [deviceId, muted, setMuted, setVolume, onError]);

  return { volume, muted, loading, deviceOffline, setDeviceVolume, toggleMute };
}
