/**
 * Custom hook for Now Playing live updates.
 *
 * Uses SSE push events for real-time updates instead of polling.
 * Subscribes to both ``now_playing`` and ``metadata_enriched`` events.
 */

import { useState, useEffect, useCallback, useRef } from "react";
import { flushSync } from "react-dom";
import i18next from "i18next";
import { getNowPlaying, isDeviceOfflineError, type NowPlayingState } from "../api/devices";
import { isDeviceOffline, markDeviceOffline, markDeviceOnline } from "../api/offlineDeviceStore";
import { useDeviceEventContext } from "../contexts/DeviceEventContext";
import { isOfflineConnection, type DeviceEventPayloads } from "./useDeviceEvents";
import { octDebug } from "../utils/debug";
import { getCachedDeviceData, setCachedDeviceData } from "../utils/deviceDataCache";
import { userErrorMessage } from "../utils/errorMessages";

export interface UseNowPlayingResult {
  nowPlaying: NowPlayingState | null;
  loading: boolean;
  deviceOffline: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

export function useNowPlaying(deviceId: string | undefined): UseNowPlayingResult {
  // The state is keyed by device: after a device switch the new card must not show the data of the previous device
  // (it used to, until the new response arrived). Cached data of the new device is shown at once.
  const [store, setStore] = useState<{ id: string | undefined; data: NowPlayingState | null }>(
    () => ({
      id: deviceId,
      data: getCachedDeviceData(deviceId)?.nowPlaying ?? null,
    })
  );
  const nowPlaying =
    store.id === deviceId ? store.data : (getCachedDeviceData(deviceId)?.nowPlaying ?? null);
  const setNowPlaying = useCallback(
    (
      value: NowPlayingState | null | ((prev: NowPlayingState | null) => NowPlayingState | null)
    ) => {
      setStore((prev) => {
        const base =
          prev.id === deviceId ? prev.data : (getCachedDeviceData(deviceId)?.nowPlaying ?? null);
        return { id: deviceId, data: typeof value === "function" ? value(base) : value };
      });
    },
    [deviceId]
  );
  useEffect(() => {
    if (deviceId && nowPlaying) setCachedDeviceData(deviceId, { nowPlaying });
  }, [deviceId, nowPlaying]);
  const [loading, setLoading] = useState(false);
  const [deviceOffline, setDeviceOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const offlineRef = useRef(false);
  // Answers can arrive out of order: only the newest started fetch may write its answer.
  const fetchSeqRef = useRef(0);
  const { subscribe } = useDeviceEventContext();

  const fetchNowPlaying = useCallback(
    async (force = false) => {
      if (!deviceId || (!force && offlineRef.current)) return;
      if (isDeviceOffline(deviceId)) {
        if (!offlineRef.current) {
          offlineRef.current = true;
          setDeviceOffline(true);
          setNowPlaying(null);
          setError(i18next.t("errors.offlineTitle"));
        }
        return;
      }
      const seq = ++fetchSeqRef.current;
      try {
        const data = await getNowPlaying(deviceId);
        if (seq !== fetchSeqRef.current) return;
        setNowPlaying(data);
        setDeviceOffline(false);
        offlineRef.current = false;
        setError(null);
      } catch (err) {
        if (seq !== fetchSeqRef.current) return;
        if (isDeviceOfflineError(err)) {
          markDeviceOffline(deviceId);
          setDeviceOffline(true);
          offlineRef.current = true;
          setNowPlaying(null);
          setError(i18next.t("errors.offlineTitle"));
        } else {
          setError(userErrorMessage(err));
        }
        console.warn("[useNowPlaying] Failed to fetch:", err);
      }
    },
    [deviceId, setNowPlaying]
  );

  // Initial fetch + SSE subscription
  useEffect(() => {
    if (!deviceId) {
      setNowPlaying(null);
      setDeviceOffline(false);
      offlineRef.current = false;
      setError(null);
      return;
    }

    if (isDeviceOffline(deviceId)) {
      setDeviceOffline(true);
      offlineRef.current = true;
      setNowPlaying(null);
      setError(i18next.t("errors.offlineTitle"));
      return;
    }

    setDeviceOffline(false);
    offlineRef.current = false;
    setError(null);

    // SSE callback for now_playing events
    // SoundTouch sends multiple nowPlayingUpdated events on station change.
    // Later events may lack artist/track — merge to preserve existing metadata.
    // But on content change (station, track, state), accept the new values.
    const onNowPlaying = (data: DeviceEventPayloads["now_playing"]) => {
      if (data.device_id !== deviceId) return;
      // The event is newer than any fetch still on its way: its answer would restore an old state
      // (a stale PLAY after the new item's BUFFERING), so drop it.
      fetchSeqRef.current++;
      octDebug("NowPlaying", "← SSE now_playing", {
        source: data.source,
        station: data.station_name,
        artist: data.artist,
        track: data.track,
        state: data.state,
      });
      const merge = (prev: NowPlayingState | null): NowPlayingState => {
        const incoming: NowPlayingState = data;
        if (!prev) {
          octDebug("NowPlaying", "no prev state → accept incoming");
          return incoming;
        }

        // Real content change: source or station changed → full replace
        // NOTE: state transitions (BUFFERING → PLAY_STATE) are NOT content
        // changes — they must preserve metadata from metadata_enriched.
        const stationChanged =
          incoming.source !== prev.source || incoming.station_name !== prev.station_name;
        if (stationChanged) {
          octDebug("NowPlaying", "station changed → full replace", {
            from: prev.station_name,
            to: incoming.station_name,
          });
          return incoming;
        }

        // Track actually changed (new non-empty value differs from old)
        const trackChanged =
          (!!incoming.artist && incoming.artist !== prev.artist) ||
          (!!incoming.track && incoming.track !== prev.track);
        if (trackChanged) {
          octDebug("NowPlaying", "track changed → full replace", {
            prevArtist: prev.artist,
            newArtist: incoming.artist,
            prevTrack: prev.track,
            newTrack: incoming.track,
          });
          // Preserve artwork if incoming has none (same station, new song)
          return {
            ...incoming,
            artwork_url: incoming.artwork_url || prev.artwork_url,
          };
        }

        octDebug("NowPlaying", "same station+track → merge (preserve metadata)", {
          state: `${prev.state} → ${incoming.state}`,
        });
        // Same station, no new track info → merge: update state, preserve metadata
        return {
          ...prev,
          ...incoming,
          artist: incoming.artist || prev.artist,
          track: incoming.track || prev.track,
          album: incoming.album || prev.album,
          artwork_url: incoming.artwork_url || prev.artwork_url,
        };
      };
      // Render each state: batched with the PLAY after it, a BUFFERING would never reach the play dialog
      // eslint-disable-next-line @eslint-react/dom-no-flush-sync -- a few speaker events per start
      flushSync(() => setNowPlaying(merge));
      setDeviceOffline(false);
      offlineRef.current = false;
      setError(null);
    };

    // SSE callback for metadata_enriched events (merge artwork/artist/track)
    const onMetadataEnriched = (data: DeviceEventPayloads["metadata_enriched"]) => {
      if (data.device_id !== deviceId) return;
      octDebug("NowPlaying", "← SSE metadata_enriched", {
        artist: data.artist,
        track: data.track,
        artwork_url: data.artwork_url,
      });
      setNowPlaying((prev) => {
        if (!prev) return data;
        return {
          ...prev,
          artwork_url: data.artwork_url || prev.artwork_url,
          artist: data.artist || prev.artist,
          track: data.track || prev.track,
        };
      });
    };

    const unsubNowPlaying = subscribe("now_playing", deviceId, onNowPlaying);
    const unsubMetadata = subscribe("metadata_enriched", deviceId, onMetadataEnriched);
    const unsubConnection = subscribe("connection", deviceId, (data) => {
      if (isOfflineConnection(data.connection_state)) {
        octDebug("NowPlaying", `← SSE connection ${String(data.connection_state)} → offline`, data);
        markDeviceOffline(deviceId);
        setDeviceOffline(true);
        offlineRef.current = true;
        setNowPlaying(null);
        setError(i18next.t("errors.offlineTitle"));
      } else if (data.connection_state === "connected" && offlineRef.current) {
        // Back online: what OCT showed before may be outdated, so read it again
        octDebug("NowPlaying", "← SSE connection connected → refetch", data);
        markDeviceOnline(deviceId);
        void fetchNowPlaying(true);
      }
    });

    // Initial fetch
    setLoading(true);
    void fetchNowPlaying().finally(() => setLoading(false));

    return () => {
      unsubNowPlaying();
      unsubMetadata();
      unsubConnection();
    };
  }, [deviceId, fetchNowPlaying, setNowPlaying, subscribe]);

  const refresh = useCallback(async () => {
    await fetchNowPlaying(true);
  }, [fetchNowPlaying]);

  return { nowPlaying, loading, deviceOffline, error, refresh };
}
