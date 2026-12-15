import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import DeviceSwiper, { Device } from "../components/DeviceSwiper";
import NowPlaying from "../components/NowPlaying";
import { type Preset, type PresetRowState } from "../components/PresetRow";
import SourceSwitch, {
  sourcesFromCapabilities,
  type DeviceSource,
} from "../components/SourceSwitch";
import TransportKeys, { type TransportKey } from "../components/TransportKeys";
import RadioSearch, { RadioStation } from "../components/RadioSearch";
import VolumeSlider from "../components/VolumeSlider";
import DeviceTimers from "../components/DeviceTimers";
import ConfirmDialog from "../components/ConfirmDialog";
import { Icon } from "../components/Icon";
import {
  playPreset as playPresetAPI,
  playRecent,
  togglePlayPause,
  sendKey,
  nextTrack,
  prevTrack,
  selectSource,
  power,
  type NowPlayingState,
} from "../api/devices";
import { isDeviceOffline } from "../api/offlineDeviceStore";
import { usePresets } from "../hooks/usePresets";
import { useDeviceCapabilities } from "../hooks/useDevices";
import { useVolume } from "../hooks/useVolume";
import { useNowPlaying } from "../hooks/useNowPlaying";
import { useSourceError } from "../hooks/useSourceError";
import SourceErrorAlert from "../components/dlna/SourceErrorAlert";
import { useZones } from "../hooks/useZones";
import { useLastPreset } from "../hooks/useLastPreset";
import { useSettledPresetState } from "../hooks/useSettledPresetState";
import { usePrefetchDevices } from "../hooks/usePrefetchDevices";
import {
  CardHead,
  CardNotices,
  CardRemove,
  DevicesInfo,
  PRESET_NUMBERS,
  PresetsSection,
  StandbyCard,
} from "./DevicesParts";
import { visibleDevices } from "../utils/visibleDevices";
import { findMatchedPreset } from "../utils/matchedPreset";
import { useToast } from "../contexts/ToastContext";
import "../components/DeviceCard.css";
import "../components/StereoPairCard.css";
import "./Devices.css";
import { pickDevice, setLastDeviceId } from "../utils/lastDevice";
import { getDeviceActionError } from "../utils/apiErrors";
import { isApiErrorInstance } from "../api/types";
import type { DlnaSaveRequest } from "../api/dlna";
import type { PresetSourceTab } from "../api/presets";

interface DevicesProps {
  devices?: Device[];
  onRemoveDevice?: (deviceId: string) => void;
  /** The list changed on the server (a stereo pair was dissolved): fetch it anew. */
  onDevicesChanged?: () => void;
}

/** Focus target after the last device was removed: the page heading of the empty state. */
const EMPTY_FOCUS = "\u0000empty";
const RADIO_SOURCES = new Set(["INTERNET_RADIO", "LOCAL_INTERNET_RADIO", "TUNEIN"]);
const REPEAT_CYCLE = ["REPEAT_OFF", "REPEAT_ALL", "REPEAT_ONE"];
const SOURCE_LABEL_KEYS: Record<DeviceSource, string> = {
  presets: "device.src.presets",
  bluetooth: "player.source.bluetooth",
  aux: "player.source.aux",
};

/** Maps the source the device reports to the button the source switch shows as pressed (null: not choosable here). */
function toDeviceSource(source?: string): DeviceSource | null {
  if (!source) return null;
  if (RADIO_SOURCES.has(source)) return "presets";
  if (source === "BLUETOOTH") return "bluetooth";
  if (source === "AUX") return "aux";
  return null;
}

type ZoneList = ReturnType<typeof useZones>["zones"];

/** What the reported source means for the card; without a source there is nothing to skip or pause. */
function describeSource(source?: string) {
  const isStandby = source === "STANDBY";
  return {
    isStandby,
    isRadio: !!source && RADIO_SOURCES.has(source),
    hasSource: !!source && !isStandby && source !== "INVALID_SOURCE",
  };
}

/** The role of the device in its zone and the name of the zone's master. */
function findZoneRole(zones: ZoneList, deviceId?: string) {
  const zone = deviceId
    ? zones.find((z) => z.members.some((m) => m.device_id === deviceId))
    : undefined;
  return {
    deviceRole: zone?.members.find((m) => m.device_id === deviceId)?.role ?? null,
    masterName: zone?.members.find((m) => m.role === "master")?.name ?? "",
  };
}

function toNowPlayingData(np: NowPlayingState | null, presets: Record<number, Preset>) {
  if (!np) return null;
  return {
    // The API sends null for "no value"; the card treats it like a missing field
    art_url: np.artwork_url ?? undefined,
    station: np.station_name ?? undefined,
    track: np.track ?? undefined,
    artist: np.artist ?? undefined,
    play_status: np.state,
    source: np.source,
    preset_number: np.preset_number,
    preset_name: presets[np.preset_number ?? 0]?.station_name,
  };
}

type KeyAnswer = {
  np: NowPlayingState | null;
  shuffle?: string | null;
  repeat?: string | null;
};

/** The key answer is the speaker's read-back; the next now_playing state (new object) replaces it. */
function readKeyModes(answer: KeyAnswer | null, np: NowPlayingState | null) {
  const own = answer?.np === np ? answer : null;
  return {
    shuffle: (own ? own.shuffle : np?.shuffle_setting) ?? null,
    repeat: (own ? own.repeat : np?.repeat_setting) ?? null,
  };
}

/** The key value SHUFFLE or REPEAT sends: the next mode after the current one. */
function nextModeKey(key: "SHUFFLE" | "REPEAT", shuffle: string | null, repeat: string | null) {
  if (key === "SHUFFLE") return shuffle === "SHUFFLE_ON" ? "SHUFFLE_OFF" : "SHUFFLE_ON";
  const index = (REPEAT_CYCLE.indexOf(repeat ?? "") + 1) % REPEAT_CYCLE.length;
  return REPEAT_CYCLE[index] ?? "REPEAT_OFF";
}

/** Stereo pair: the card is the pair (the master speaker stands for it). The names come with the
 * device list, so the card is complete when it is first drawn. */
function readStereo(device?: Device) {
  return {
    stereoPairId: device?.stereo_pair_id ?? null,
    partnerName: device?.stereo_partner_name ?? "",
    pairName: device?.stereo_pair_name ?? device?.name ?? "",
  };
}

/** Which transport keys the current source allows; standby locks prev/next/modes, Play stays usable. */
function transportAvailability(
  np: NowPlayingState | null,
  f: { hasSource: boolean; isRadio: boolean; isStandby: boolean; canPlayAnyway: boolean }
) {
  const source = np?.source;
  return {
    showModes: !!source && !f.isRadio && !f.isStandby && source !== "AUX",
    canPrev: f.hasSource && !!np?.skip_previous_enabled,
    canNext: f.hasSource && !!np?.skip_enabled,
    canPlay: f.hasSource || f.canPlayAnyway,
    noControl: source === "AUX",
  };
}

/** Back to Presets plays the preset this device played last, else the first saved one. */
function pickPresetToStart(lastPreset: number | null, presets: Record<number, Preset>) {
  if (lastPreset && presets[lastPreset]) return lastPreset;
  return PRESET_NUMBERS.find((n) => presets[n]) ?? null;
}

export default function Devices({
  devices: allDevices = [],
  onRemoveDevice,
  onDevicesChanged,
}: Readonly<DevicesProps>) {
  const { t } = useTranslation();
  // A stereo pair is one device: the speaker that is not the master of its pair is not shown
  const devices = useMemo(() => visibleDevices(allDevices), [allDevices]);
  const [searchParams, setSearchParams] = useSearchParams();
  // The selection is the device id, not a list position: a removal or a list change never swaps the card silently.
  // Start on the device of the URL: choosing it in an effect would show the first device and then slide to the right one
  const [selectedId, setSelectedId] = useState<string | undefined>(
    () => pickDevice(devices, searchParams.get("device"))?.device_id
  );
  // Without a known selection (not loaded yet, removed elsewhere) the card stays at the last position
  const lastIndexRef = useRef(0);
  const selectedIndex = selectedId ? devices.findIndex((d) => d.device_id === selectedId) : -1;
  const currentDeviceIndex =
    selectedIndex >= 0
      ? selectedIndex
      : Math.min(lastIndexRef.current, Math.max(devices.length - 1, 0));
  lastIndexRef.current = currentDeviceIndex;
  // After a removal: the device whose heading gets the focus once its card is shown (EMPTY_FOCUS: the page heading)
  const pendingFocusRef = useRef<string | null>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  // The dialog opened from "Durchsuchen" plays at once instead of filling a slot
  const [browsing, setBrowsing] = useState(false);
  const [assigningPreset, setAssigningPreset] = useState<number | null>(null);

  const currentDevice = devices[currentDeviceIndex];
  const deviceId = currentDevice?.device_id;
  // Only the sources this device has get a key; unknown until detected (keys all shown)
  const { data: capabilities } = useDeviceCapabilities(deviceId ?? null);
  const availableSources = sourcesFromCapabilities(capabilities);
  // Remember the device so that every way back to this page lands on it
  // and put it into the URL when it has none, so links, reloads and the navigation bar all carry the same device
  useEffect(() => {
    setLastDeviceId(deviceId);
    if (deviceId && !searchParams.get("device")) {
      setSearchParams({ device: deviceId }, { replace: true });
    }
  }, [deviceId, searchParams, setSearchParams]);
  const deviceIdRef = useRef(deviceId);
  deviceIdRef.current = deviceId;
  const isCurrent = (id: string) => deviceIdRef.current === id;
  // Warm the data of the other devices so the next card is complete when it slides in
  usePrefetchDevices(
    devices.map((d) => d.device_id),
    currentDeviceIndex
  );
  const deviceOffline = currentDevice ? isDeviceOffline(currentDevice.device_id) : false;

  const {
    presets,
    loading,
    syncing,
    error,
    clearError,
    syncPresets,
    assignStation,
    removePreset,
    saveDlna,
  } = usePresets(deviceId);
  const { show: showVolumeToast } = useToast();
  const { volume, muted, setDeviceVolume, toggleMute } = useVolume(deviceId, (message) =>
    showVolumeToast(message, "error")
  );
  const { nowPlaying: npState, refresh: refreshNowPlaying } = useNowPlaying(deviceId);
  const npStateRef = useRef(npState);
  npStateRef.current = npState;
  // A slot the user just saved over: its old match holds only until the next now playing report
  const [replaced, setReplaced] = useState<{ np: typeof npState; num: number } | null>(null);
  const { error: sourceError, dismiss: dismissSourceError } = useSourceError(deviceId);
  const { zones } = useZones();
  const [lastPreset, setLastPreset] = useLastPreset(deviceId);
  const { show: showToast, hide: hideToast } = useToast();
  const [powerLoading, setPowerLoading] = useState(false);
  const [clearingPreset, setClearingPreset] = useState<number | null>(null);
  const [failedPreset, setFailedPreset] = useState<number | null>(null);
  // A DLNA save runs here, not in the dialog: closing the dialog must not cancel it.
  const [savingPreset, setSavingPreset] = useState<{ deviceId: string; num: number } | null>(null);
  const [switching, setSwitching] = useState<DeviceSource | null>(null);
  const [switchFailed, setSwitchFailed] = useState<DeviceSource | null>(null);
  const [keyBusy, setKeyBusy] = useState<TransportKey | null>(null);
  // The device whose Play found neither a recent item nor a last preset: Play stays off until a source plays
  const [nothingToPlay, setNothingToPlay] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  // The preset the user started or resumed: "is playing" is announced only once its row really plays
  const [pendingStart, setPendingStart] = useState<{ deviceId: string; num: number } | null>(null);
  const [keyAnswer, setKeyAnswer] = useState<KeyAnswer | null>(null);
  const { shuffle, repeat } = readKeyModes(keyAnswer, npState);

  const source = npState?.source;
  const { isStandby, isRadio, hasSource } = describeSource(source);
  const isDlna = !!npState?.dlna;
  const currentSource = toDeviceSource(source);
  const isPlaying = npState?.state === "PLAY_STATE";

  const { deviceRole, masterName } = useMemo(
    () => findZoneRole(zones, deviceId),
    [zones, deviceId]
  );
  const isZoneMember = deviceRole === "slave";
  const { stereoPairId, partnerName, pairName } = readStereo(currentDevice);

  // The source and the presets cannot be changed in standby, as a zone member, or while a switch runs
  const controlsLocked = isStandby || isZoneMember;

  const sourceName = (id: DeviceSource) => t(SOURCE_LABEL_KEYS[id]);

  const nowPlaying = toNowPlayingData(npState, presets);

  // Auto-select device from URL parameter on mount / when devices load
  useEffect(() => {
    const deviceParam = searchParams.get("device");
    if (deviceParam && devices.length > 0) {
      if (devices.some((d) => d.device_id === deviceParam)) {
        setSelectedId(deviceParam);
      }
    }
    // Intentionally omit selectedId: re-running on every arrow-key change
    // would override the user's manual selection back to the URL device.
  }, [searchParams, devices]);

  // A failed switch is reported by one toast that stays until it is closed, retried or the device leaves the card
  const retrySwitchRef = useRef<() => void>(() => {});
  retrySwitchRef.current = () => {
    if (switchFailed) void handleSelectSource(switchFailed);
  };
  const failToastShownRef = useRef(false);
  useEffect(() => {
    if (!switchFailed) {
      if (failToastShownRef.current) hideToast();
      failToastShownRef.current = false;
      return;
    }
    failToastShownRef.current = true;
    showToast(
      t("device.sourceUnreachable", { source: t(SOURCE_LABEL_KEYS[switchFailed]) }),
      "error",
      {
        persistent: true,
        action: { label: t("device.sourceRetry"), onClick: () => retrySwitchRef.current() },
        onDismiss: () => setSwitchFailed(null),
      }
    );
  }, [switchFailed, showToast, hideToast, t]);
  useEffect(
    () => () => {
      if (failToastShownRef.current) hideToast();
    },
    [hideToast]
  );

  // The alert sits in the inert area: when the device goes to standby it could no longer be closed or retried
  useEffect(() => {
    if (isStandby) setSwitchFailed(null);
  }, [isStandby]);

  // The state of a card never leaks into the next device
  useEffect(() => {
    setFailedPreset(null);
    setSwitching(null);
    setSwitchFailed(null);
    setAnnouncement("");
    setPendingStart(null);
  }, [deviceId]);

  // The offline banner itself is static (no alert role): only a device that goes offline while it is shown is
  // announced, never a device that was already offline when the user swiped to it
  const offlineSeenRef = useRef({ id: deviceId, offline: deviceOffline });
  const offlineName = currentDevice?.name;
  useEffect(() => {
    const prev = offlineSeenRef.current;
    offlineSeenRef.current = { id: deviceId, offline: deviceOffline };
    if (prev.id !== deviceId || prev.offline || !deviceOffline) return;
    setAnnouncement(
      `${t("errors.offlineTitle")}. ${
        offlineName
          ? t("errors.offlineDetail", { name: offlineName })
          : t("errors.offlineDetailNoName")
      }`
    );
  }, [deviceId, deviceOffline, offlineName, t]);

  const handleDeviceChange = useCallback(
    (index: number) => {
      setSelectedId(devices[index]?.device_id);
      if (devices[index]) {
        setSearchParams({ device: devices[index].device_id }, { replace: true });
      }
    },
    [devices, setSearchParams]
  );

  const replacedSlot = replaced?.np === npState ? replaced.num : null;
  const matchedPreset = findMatchedPreset(presets, npState, replacedSlot, !isDlna && isRadio);
  const settled = useSettledPresetState(deviceId, matchedPreset, npState?.state, sourceError);

  // The backend matched the playing slot against the preset list it knew: a changed list (a save, a
  // removal, a sync) can leave a replaced slot marked as playing, so ask again
  const presetsSeenRef = useRef(presets);
  useEffect(() => {
    if (presetsSeenRef.current === presets) return;
    presetsSeenRef.current = presets;
    void refreshNowPlaying();
  }, [presets, refreshNowPlaying]);

  // Which row shows which state: the running preset decides, a save or a failure overrides
  const presetState = (num: number): PresetRowState => {
    if (savingPreset && savingPreset.deviceId === deviceId && savingPreset.num === num)
      return "saving";
    if (num === failedPreset) return "failed";
    return settled.stateOf(num);
  };

  // The outcome of a start is never assumed: announce it when the row turns playing, or failed after the timeout
  const pendingNum = pendingStart && pendingStart.deviceId === deviceId ? pendingStart.num : null;
  const pendingState = pendingNum === null ? null : presetState(pendingNum);
  const pendingTimedOut = pendingNum !== null && settled.timedOut === pendingNum;
  useEffect(() => {
    if (pendingNum === null) return;
    const name = presets[pendingNum]?.station_name ?? "";
    if (pendingState === "playing") {
      setAnnouncement(t("device.presetStarted", { n: pendingNum, name }));
      setPendingStart(null);
    } else if (pendingTimedOut) {
      setAnnouncement(t("device.presetFailedAnn", { n: pendingNum, name }));
      setPendingStart(null);
    }
  }, [pendingNum, pendingState, pendingTimedOut, presets, t]);

  // A preset started somewhere else (device button, app) becomes the "last preset" as well
  const runningPreset = PRESET_NUMBERS.find((n) => presetState(n) === "playing") ?? null;
  useEffect(() => {
    if (runningPreset !== null) setLastPreset(runningPreset);
  }, [runningPreset, setLastPreset]);

  const handleSyncPresets = async () => {
    try {
      // The success toast only follows a successful sync (a failure shows the inline error instead)
      const result = await syncPresets();
      if (result?.kept_stored_presets) showToast(t("presets.keptStoredPresets"), "info");
      else if (result) showToast(t("presets.syncedFromDevice"), "success");
    } catch {
      // Error is already set in usePresets error state
    }
  };

  const handleAssignClick = (presetNumber: number) => {
    setBrowsing(false);
    setAssigningPreset(presetNumber);
    setSearchOpen(true);
  };

  /** presetNumber: the slot picked in the play mode; the preset mode saves to its own slot. */
  const handleStationSelect = async (
    station: RadioStation,
    sourceTab: PresetSourceTab,
    presetNumber = assigningPreset
  ) => {
    if (!presetNumber || !deviceId) return;

    await doAssign(presetNumber, station, sourceTab);
  };

  const doAssign = async (
    presetNumber: number,
    station: RadioStation,
    sourceTab: PresetSourceTab
  ) => {
    if (!deviceId) return;

    try {
      await assignStation(presetNumber, station, deviceId, sourceTab);
      setReplaced({ np: npStateRef.current, num: presetNumber });
      setAssigningPreset(null);
      setSearchOpen(false);
      showToast(t("presets.presetSaved", { number: presetNumber }), "success");
    } catch (err) {
      if (station.stationuuid.startsWith("manual-")) {
        throw err;
      }

      // Preserve the existing provider error behaviour.
      setAssigningPreset(null);
      setSearchOpen(false);
    }
  };

  // The row shows the progress; a failure leaves the old slot and fills the preset error box.
  const handleDlnaSave = async (request: DlnaSaveRequest) => {
    const num = request.preset_number;
    setSavingPreset({ deviceId: request.device_id, num });
    setAnnouncement(t("dlna.save.saving", { number: num }));
    if (await saveDlna(request)) {
      setReplaced({ np: npStateRef.current, num });
      showToast(t("presets.presetSaved", { number: num }), "success");
    }
    setSavingPreset((s) => (s?.deviceId === request.device_id && s.num === num ? null : s));
  };

  const handleConfirmClear = async () => {
    if (clearingPreset && deviceId) {
      const presetNum = clearingPreset;
      setClearingPreset(null);
      await removePreset(presetNum, deviceId);
      showToast(t("presets.presetDeleted", { number: presetNum }), "success");
    }
  };

  const handleDeletePreset = () => {
    if (!assigningPreset) return;
    setSearchOpen(false);
    setClearingPreset(assigningPreset);
    setAssigningPreset(null);
  };

  /** Starts a preset; returns whether the device accepted it. */
  const startPreset = async (num: number): Promise<boolean> => {
    if (!deviceId) return false;
    const name = presets[num]?.station_name ?? "";
    setFailedPreset(null);
    // "starting" lasts until the speaker plays the preset, not until the request returns
    settled.start(num);
    setPendingStart({ deviceId, num });
    setAnnouncement(t("device.presetStartingAnn", { n: num, name }));
    try {
      await playPresetAPI(deviceId, num);
      if (!isCurrent(deviceId)) return true;
      setLastPreset(num);
      await refreshNowPlaying();
      return true;
    } catch (err) {
      console.error("Failed to play preset:", err);
      if (isCurrent(deviceId)) {
        settled.stop();
        setPendingStart(null);
        setFailedPreset(num);
        setAnnouncement("");
      }
      return false;
    }
  };

  /** A failed command is never retried silently: the toast offers "Retry" and the user decides. */
  const showCommandError = (err: unknown, retry: () => Promise<void>) =>
    showToast(getDeviceActionError(t, err, "errors.unknown"), "error", {
      action: { label: t("common.retry"), onClick: () => void retry() },
    });

  // The row is a toggle: start, pause or resume
  const handlePresetToggle = async (num: number) => {
    if (!deviceId) return;
    const state = presetState(num);
    const name = presets[num]?.station_name ?? "";
    if (state === "playing" || state === "paused") {
      // A pause by the user shows at once, without the restart grace time
      if (state === "playing") settled.release();
      try {
        await togglePlayPause(deviceId);
        if (!isCurrent(deviceId)) return;
        // A resume is announced as playing once the row plays again (see pendingStart)
        if (state === "playing") setAnnouncement(t("device.presetPausedAnn", { name }));
        else setPendingStart({ deviceId, num });
        await refreshNowPlaying();
      } catch (err) {
        console.error("Failed to toggle playback:", err);
        showCommandError(err, () => handlePresetToggle(num));
      }
      return;
    }
    await startPreset(num);
  };

  const switchToPresets = async (id: string) => {
    const num = pickPresetToStart(lastPreset, presets);
    if (!num) {
      showToast(t("device.noPresetToStart"), "warning");
      return;
    }
    setSwitching("presets");
    const ok = await startPreset(num);
    if (!isCurrent(id)) return;
    setSwitching(null);
    if (!ok) {
      setSwitchFailed("presets");
      return;
    }
    setAnnouncement(
      t("device.sourceSwitched", {
        source: `${sourceName("presets")} · ${presets[num]?.station_name ?? ""}`,
      })
    );
  };

  const handleSelectSource = async (target: DeviceSource) => {
    if (!deviceId || switching) return;
    setSwitchFailed(null);
    if (target === "presets") {
      await switchToPresets(deviceId);
      return;
    }
    setSwitching(target);
    try {
      await selectSource(deviceId, target === "bluetooth" ? "BLUETOOTH" : "AUX");
      if (!isCurrent(deviceId)) return;
      await refreshNowPlaying();
      setAnnouncement(t("device.sourceSwitched", { source: sourceName(target) }));
    } catch (err) {
      console.error("Failed to select source:", err);
      if (isCurrent(deviceId)) setSwitchFailed(target);
    } finally {
      if (isCurrent(deviceId)) setSwitching(null);
    }
  };

  // Play without a source starts the most recent item; without one, the last preset like a tap on its row
  const playFallback = !hasSource && lastPreset && presets[lastPreset] ? lastPreset : null;
  useEffect(() => {
    if (hasSource) setNothingToPlay(null);
  }, [hasSource]);

  const playRecentOrLastPreset = async (id: string) => {
    try {
      const item = await playRecent(id);
      if (!isCurrent(id)) return;
      setAnnouncement(t("device.recentStarted", { name: item.name }));
      await refreshNowPlaying();
    } catch (err) {
      if (!isApiErrorInstance(err) || err.code !== "no_recent_item") throw err;
      if (!isCurrent(id)) return;
      if (playFallback) await handlePresetToggle(playFallback);
      else {
        setNothingToPlay(id);
        setAnnouncement(t("device.nothingToPlay"));
      }
    }
  };

  const handleKey = async (key: TransportKey) => {
    if (!deviceId || keyBusy) return;
    setKeyBusy(key);
    try {
      if (key === "PREV_TRACK") await prevTrack(deviceId);
      else if (key === "NEXT_TRACK") await nextTrack(deviceId);
      else if (key === "SHUFFLE" || key === "REPEAT") {
        const answer = await sendKey(deviceId, nextModeKey(key, shuffle, repeat));
        setKeyAnswer({
          np: npState,
          shuffle: answer.shuffle_setting,
          repeat: answer.repeat_setting,
        });
        // A now-playing answer requested before the key may still be on its way: ask again.
        void refreshNowPlaying();
      } else if (!hasSource) {
        await playRecentOrLastPreset(deviceId);
      } else {
        if (isPlaying) settled.release();
        await togglePlayPause(deviceId);
      }
    } catch (err) {
      console.error(`[Devices] Key ${key} failed:`, err);
      showCommandError(err, () => handleKey(key));
    } finally {
      setKeyBusy(null);
    }
  };

  const handlePower = async () => {
    if (!deviceId || powerLoading || deviceOffline) return;
    setPowerLoading(true);
    try {
      await power(deviceId);
      // Device SSE push for the resulting state change can be
      // delayed or missed -- force a fetch so the button and
      // NowPlaying view don't get stuck showing stale state (#416).
      await refreshNowPlaying();
    } catch (err) {
      console.error("[Devices] Power failed:", err);
      showCommandError(err, handlePower);
    } finally {
      setPowerLoading(false);
    }
  };

  // After the backend removed a device: the card moves to the next device (the previous one if it was the last),
  // chosen by id from the list that still holds the removed device, and the focus goes to that device's heading,
  // never onto the Remove button of another speaker
  const handleDeviceRemoved = (removedId: string) => {
    const removedIndex = devices.findIndex((d) => d.device_id === removedId);
    const successor =
      removedIndex >= 0 ? (devices[removedIndex + 1] ?? devices[removedIndex - 1]) : currentDevice;
    pendingFocusRef.current = successor?.device_id ?? EMPTY_FOCUS;
    if (successor) {
      setSelectedId(successor.device_id);
      setSearchParams({ device: successor.device_id }, { replace: true });
    }
    onRemoveDevice?.(removedId);
  };

  useEffect(() => {
    const target = pendingFocusRef.current;
    const root = pageRef.current;
    if (!target || !root) return;
    if (target === EMPTY_FOCUS ? devices.length > 0 : target !== deviceId) return;
    const card =
      target === EMPTY_FOCUS
        ? undefined
        : Array.from(root.querySelectorAll<HTMLElement>("[data-device-id]")).find(
            (el) => el.dataset.deviceId === target
          );
    const heading =
      card?.querySelector<HTMLElement>("h2[tabindex]") ?? root.querySelector<HTMLElement>("h1");
    pendingFocusRef.current = null;
    heading?.focus();
  }, [deviceId, devices.length]);

  if (devices.length === 0) {
    return (
      <div className="dv dv--empty" ref={pageRef}>
        <h1 className="visually-hidden" tabIndex={-1}>
          {t("nav.devices")}
        </h1>
        <div className="ui-state">
          <div className="ui-state-icon" aria-hidden="true">
            {Icon.Radio(32)}
          </div>
          <p>{t("presets.noDevices")}</p>
        </div>
      </div>
    );
  }

  const switchDisabled = controlsLocked || switching !== null;
  const headerLabel = switching
    ? t("device.sourceSwitching", { source: sourceName(switching) })
    : undefined;

  const sourceSwitch = (
    <SourceSwitch
      current={currentSource}
      switching={switching}
      failed={switchFailed}
      disabled={switchDisabled}
      describedBy={isZoneMember ? "dv-slave-hint" : undefined}
      available={availableSources}
      onSelect={handleSelectSource}
    />
  );

  return (
    <div className="dv" ref={pageRef}>
      <h1 className="ui-h1 dv-title" tabIndex={-1}>
        {t("nav.devices")}
      </h1>

      {/* Swipeable Device Cards */}
      <div className="dv-device">
        <DeviceSwiper
          devices={devices}
          currentIndex={currentDeviceIndex}
          onIndexChange={handleDeviceChange}
        >
          <div className="dv-card" data-test="device-card" data-device-id={deviceId}>
            <CardHead
              device={currentDevice}
              stereoPairId={stereoPairId}
              pairName={pairName}
              isStandby={isStandby}
              powerLoading={powerLoading}
              powerDisabled={powerLoading || deviceOffline}
              onPower={handlePower}
            />

            <CardNotices
              device={currentDevice}
              offline={deviceOffline}
              deviceRole={deviceRole}
              isZoneMember={isZoneMember}
              masterName={masterName}
              stereoPairId={stereoPairId}
              partnerName={partnerName}
              sleepTimer={
                deviceId && <DeviceTimers deviceId={deviceId} zoneMember={isZoneMember} />
              }
            />

            {!deviceOffline && (
              <div className="dv-body">
                <div className="dv-main">
                  {/* In standby only the source switch is locked (inert, dimmed, inside StandbyCard); the title and
                      the hint stay readable at full contrast */}
                  <div className="lc-np si-np-wrap">
                    {isStandby ? (
                      <StandbyCard sourceSwitch={sourceSwitch} />
                    ) : (
                      <NowPlaying
                        nowPlaying={nowPlaying}
                        headerLabel={headerLabel}
                        headerAction={sourceSwitch}
                      />
                    )}
                  </div>
                  {sourceError && (
                    <SourceErrorAlert
                      key={sourceError.code}
                      code={sourceError.code}
                      onDismiss={dismissSourceError}
                    />
                  )}
                  <TransportKeys
                    playing={isPlaying}
                    {...transportAvailability(npState, {
                      hasSource,
                      isRadio,
                      isStandby,
                      canPlayAnyway: playFallback !== null || nothingToPlay !== deviceId,
                    })}
                    // Standby locks prev/next/modes through canPrev/canNext/showModes; Play stays usable
                    disabled={isZoneMember || switching !== null}
                    busyKey={keyBusy}
                    onKey={handleKey}
                    shuffle={shuffle}
                    repeat={repeat}
                  />

                  <div
                    className={`dv-volume${isStandby ? " dv-inert" : ""}`}
                    inert={isStandby}
                    data-test="dv-volume"
                  >
                    <VolumeSlider
                      volume={volume}
                      onVolumeChange={setDeviceVolume}
                      muted={muted}
                      onMuteToggle={toggleMute}
                    />
                  </div>
                </div>

                <div className="dv-side">
                  <PresetsSection
                    presets={presets}
                    loading={loading}
                    syncing={syncing}
                    error={error}
                    clearError={clearError}
                    zoneLocked={isZoneMember}
                    stateOf={presetState}
                    onBrowse={() => {
                      setAssigningPreset(null);
                      setBrowsing(true);
                      setSearchOpen(true);
                    }}
                    onSync={handleSyncPresets}
                    onToggle={handlePresetToggle}
                    onChange={handleAssignClick}
                  />
                </div>
              </div>
            )}

            {failedPreset !== null && (
              <span className="visually-hidden" role="alert">
                {t("device.presetFailedAnn", {
                  n: failedPreset,
                  name: presets[failedPreset]?.station_name ?? "",
                })}
              </span>
            )}

            {currentDevice && (
              <CardRemove
                device={currentDevice}
                offline={deviceOffline}
                stereoPairId={stereoPairId}
                pairName={pairName}
                partnerName={partnerName}
                onRemoved={handleDeviceRemoved}
                onDissolved={() => onDevicesChanged?.()}
              />
            )}
          </div>
        </DeviceSwiper>
        {/* Outside the keyed card: the region survives a device switch and is mounted before it is filled */}
        <span className="visually-hidden" role="status" aria-live="polite">
          {announcement}
        </span>
      </div>

      <DevicesInfo />

      {/* Radio Search Modal */}
      <RadioSearch
        isOpen={searchOpen}
        onClose={() => {
          setSearchOpen(false);
          setBrowsing(false);
          setAssigningPreset(null);
        }}
        onStationSelect={handleStationSelect}
        onDelete={handleDeletePreset}
        presetNumber={assigningPreset}
        hasExistingPreset={assigningPreset !== null && !!presets[assigningPreset]}
        existingPreset={assigningPreset !== null ? presets[assigningPreset] : null}
        deviceId={deviceId}
        onDlnaSave={(request) => void handleDlnaSave(request)}
        playOn={browsing ? currentDevice?.name : null}
        nowPlaying={npState}
        sourceError={sourceError}
        onPlayStarted={() => void refreshNowPlaying()}
        presets={presets}
      />

      {/* Confirm Clear Dialog */}
      <ConfirmDialog
        open={clearingPreset !== null}
        title={t("presets.confirmDeleteTitle")}
        message={t("presets.confirmDeleteMessage", { preset: clearingPreset })}
        confirmLabel={t("presets.confirmDelete")}
        cancelLabel={t("common.cancel")}
        destructive
        onConfirm={handleConfirmClear}
        onCancel={() => setClearingPreset(null)}
      />
    </div>
  );
}
