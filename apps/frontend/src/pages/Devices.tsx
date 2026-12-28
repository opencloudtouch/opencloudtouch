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
import RecentsSection, { recentStation } from "../components/RecentsSection";
import { Icon } from "../components/Icon";
import {
  playPreset as playPresetAPI,
  playRecent,
  playRecentItem,
  togglePlayPause,
  sendKey,
  nextTrack,
  prevTrack,
  selectSource,
  power,
  type NowPlayingState,
  type RecentItem,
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
  type SyncResult,
} from "./DevicesParts";
import { visibleDevices } from "../utils/visibleDevices";
import { findMatchedPreset } from "../utils/matchedPreset";
import { useToast } from "../contexts/ToastContext";
import { useActionToast } from "../hooks/useActionToast";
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

/** Sources whose playback keys do nothing: the speaker is controlled on the connected device or phone. */
const INERT_SOURCES: Record<string, "aux" | "bluetooth"> = { AUX: "aux", BLUETOOTH: "bluetooth" };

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
    inert: INERT_SOURCES[source ?? ""] ?? null,
  };
}

/** Back to Presets plays the preset this device played last, else the first saved one. */
function pickPresetToStart(lastPreset: number | null, presets: Record<number, Preset>) {
  if (lastPreset && presets[lastPreset]) return lastPreset;
  return PRESET_NUMBERS.find((n) => presets[n]) ?? null;
}

type FailedSwitch = { deviceId: string; source: DeviceSource };

/** The source this device could not be switched to; a failure of another device does not count. */
const failedSource = (failed: FailedSwitch | null, deviceId?: string): DeviceSource | null =>
  failed && failed.deviceId === deviceId ? failed.source : null;

/** Identifies what the speaker plays; the title is left out because it changes within one station or album. */
const playedItem = (np: NowPlayingState | null | undefined): string =>
  JSON.stringify([np?.source, np?.location, np?.station_name]);

export default function Devices({
  devices: allDevices = [],
  onRemoveDevice,
  onDevicesChanged,
}: Readonly<DevicesProps>) {
  const { t } = useTranslation();
  // A stereo pair is one device: the speaker that is not the master of its pair is not shown
  const devices = useMemo(() => visibleDevices(allDevices), [allDevices]);
  const [searchParams, setSearchParams] = useSearchParams();
  // Start on the device of the URL: choosing it in an effect would show the first device and then slide to the right one
  const [currentDeviceIndex, setCurrentDeviceIndex] = useState(() => {
    const target = pickDevice(devices, searchParams.get("device"));
    return Math.max(target ? devices.indexOf(target) : 0, 0);
  });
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
    loadError: presetsLoadError,
    reload: reloadPresets,
    syncPresets,
    assignStation,
    removePreset,
    saveDlna,
    saveDlnaRecent,
  } = usePresets(deviceId);
  const { show: showToast } = useToast();
  const { volume, muted, setDeviceVolume, toggleMute } = useVolume(deviceId, (message) =>
    showToast(message, "error")
  );
  const { nowPlaying: npState, refresh: refreshNowPlaying } = useNowPlaying(deviceId);
  const npStateRef = useRef(npState);
  npStateRef.current = npState;
  // A slot the user just saved over: its old match holds only until the next now playing report
  const [replaced, setReplaced] = useState<{ np: typeof npState; num: number } | null>(null);
  const { error: sourceError, dismiss: dismissSourceError } = useSourceError(deviceId);
  const { zones } = useZones();
  const [lastPreset, setLastPreset] = useLastPreset(deviceId);
  // Their "Retry" belongs to this speaker: both go away with it
  const switchToast = useActionToast(deviceId);
  const commandToast = useActionToast(deviceId);
  const [powerLoading, setPowerLoading] = useState(false);
  const [clearingPreset, setClearingPreset] = useState<number | null>(null);
  // A media library recent whose folder does not start with a title: saved only after a yes.
  const [noAudioRecent, setNoAudioRecent] = useState<{ recent: RecentItem; num: number } | null>(
    null
  );
  const [failed, setFailed] = useState<{ num: number; reason: string } | null>(null);
  const failedPreset = failed?.num ?? null;
  // The preset the user started: it is announced as playing only when the speaker plays it
  const startedRef = useRef<number | null>(null);
  // What the speaker played when that preset was started
  const playedBeforeRef = useRef("");
  // "Load presets from speaker" replaces stored presets: asked first
  const [confirmingSync, setConfirmingSync] = useState(false);
  // A DLNA save runs here, not in the dialog: closing the dialog must not cancel it.
  const [savingPreset, setSavingPreset] = useState<{ deviceId: string; num: number } | null>(null);
  const [switching, setSwitching] = useState<DeviceSource | null>(null);
  const [failedSwitch, setFailedSwitch] = useState<FailedSwitch | null>(null);
  const switchFailed = failedSource(failedSwitch, deviceId);
  const [keyBusy, setKeyBusy] = useState<TransportKey | null>(null);
  // The device whose Play found neither a recent item nor a last preset: Play stays off until a source plays
  const [nothingToPlay, setNothingToPlay] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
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
      const deviceIndex = devices.findIndex((d) => d.device_id === deviceParam);
      if (deviceIndex !== -1) {
        setCurrentDeviceIndex(deviceIndex);
      }
    }
    // Intentionally omit currentDeviceIndex: re-running on every arrow-key change
    // would override the user's manual selection back to the URL device.
  }, [searchParams, devices]);

  // A failed switch is reported by one toast that stays until it is closed, retried or the device leaves the card
  const retrySwitchRef = useRef<() => void>(() => {});
  retrySwitchRef.current = () => {
    if (switchFailed) void handleSelectSource(switchFailed);
  };
  useEffect(() => {
    if (!switchFailed) {
      switchToast.close();
      return;
    }
    switchToast.show(
      t("device.sourceUnreachable", { source: t(SOURCE_LABEL_KEYS[switchFailed]) }),
      "error",
      {
        action: { label: t("device.sourceRetry"), onClick: () => retrySwitchRef.current() },
        onDismiss: () => setFailedSwitch(null),
      }
    );
  }, [switchFailed, switchToast, t]);

  // In standby the source keys are locked, so the message could no longer be answered
  useEffect(() => {
    if (isStandby) setFailedSwitch(null);
  }, [isStandby]);

  // The state of a card never leaks into the next device
  useEffect(() => {
    setFailed(null);
    startedRef.current = null;
    setConfirmingSync(false);
    setSwitching(null);
    setFailedSwitch(null);
    setAnnouncement("");
  }, [deviceId]);

  const handleDeviceChange = useCallback(
    (index: number) => {
      setCurrentDeviceIndex(index);
      if (devices[index]) {
        setSearchParams({ device: devices[index].device_id }, { replace: true });
      }
    },
    [devices, setSearchParams]
  );

  const replacedSlot = replaced?.np === npState ? replaced.num : null;
  const matchedPreset = findMatchedPreset(presets, npState, replacedSlot, !isDlna && isRadio);
  const settled = useSettledPresetState(
    deviceId,
    matchedPreset,
    npState?.state,
    sourceError,
    (num) => {
      startedRef.current = null;
      setAnnouncement("");
      // The user chose something else meanwhile, here or on the speaker: that is no failed start
      if ((isPlaying || isStandby) && playedItem(npState) !== playedBeforeRef.current) return;
      setFailed({ num, reason: t("errors.api.play_failed") });
    }
  );
  /** The user chose something else: the preset that is still starting is no longer expected. */
  const endStart = () => {
    settled.stop();
    if (startedRef.current !== null) setAnnouncement("");
    startedRef.current = null;
  };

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

  // The preset the speaker plays, also when its row still says that an earlier start failed
  const playedPreset = PRESET_NUMBERS.find((n) => settled.stateOf(n) === "playing") ?? null;
  useEffect(() => {
    if (playedPreset === null) return;
    setFailed((f) => (f?.num === playedPreset ? null : f));
    if (startedRef.current !== playedPreset) return;
    startedRef.current = null;
    setAnnouncement(
      t("device.presetStarted", {
        n: playedPreset,
        name: presets[playedPreset]?.station_name ?? "",
      })
    );
  }, [playedPreset, presets, t]);

  // A preset started somewhere else (device button, app) becomes the "last preset" as well
  const runningPreset = PRESET_NUMBERS.find((n) => presetState(n) === "playing") ?? null;
  useEffect(() => {
    if (runningPreset !== null) setLastPreset(runningPreset);
  }, [runningPreset, setLastPreset]);

  // The result stays inline under the sync button, for the device it was run on
  const [syncResult, setSyncResult] = useState<{
    deviceId: string;
    kind: SyncResult;
    refused?: string;
  } | null>(null);
  /** Stored presets (or presets nobody could read) are replaced only after a yes. */
  const askSync = () => {
    if (Object.keys(presets).length > 0 || presetsLoadError !== null) setConfirmingSync(true);
    else void handleSyncPresets();
  };
  const handleSyncPresets = async () => {
    if (!deviceId) return;
    const id = deviceId;
    setSyncResult(null);
    const result = await syncPresets();
    if (!isCurrent(id)) return;
    const refused = result && "refused" in result ? result.refused : undefined;
    if (!result || refused) clearError(); // the warning under the button names it; no second error box
    let kind: SyncResult = "failed";
    if (result && !("refused" in result)) kind = result.kept_stored_presets ? "kept" : "synced";
    setSyncResult({ deviceId: id, kind, refused });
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

    try {
      await doAssign(presetNumber, station, sourceTab);
    } catch (err) {
      clearError(); // the dialog stays open and says it; no second error box behind it
      throw err;
    }
    setAssigningPreset(null);
    setSearchOpen(false);
  };

  const doAssign = async (
    presetNumber: number,
    station: RadioStation,
    sourceTab: PresetSourceTab
  ) => {
    if (!deviceId) return;
    await assignStation(presetNumber, station, deviceId, sourceTab);
    setReplaced({ np: npStateRef.current, num: presetNumber });
    showToast(t("presets.presetSaved", { number: presetNumber }), "success");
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
      if (await removePreset(presetNum, deviceId)) {
        showToast(t("presets.presetDeleted", { number: presetNum }), "success");
      }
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
    setFailed(null);
    startedRef.current = num;
    playedBeforeRef.current = playedItem(npStateRef.current);
    setAnnouncement(t("device.presetStarting", { n: num, name }));
    // "starting" lasts until the speaker plays the preset, not until the request returns
    settled.start(num);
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
        startedRef.current = null;
        setFailed({ num, reason: getDeviceActionError(t, err, "errors.presetPlayFailed") });
        setAnnouncement("");
      }
      return false;
    }
  };

  /** A failed command is never retried silently: the toast offers "Retry" and the user decides. */
  const showCommandError = (err: unknown, retry: () => Promise<void>) =>
    commandToast.show(getDeviceActionError(t, err, "errors.unknown"), "error", {
      action: { label: t("common.retry"), onClick: () => void retry() },
    });

  // "Retry" may be pressed long after the failure: it acts on what the speaker does now. Keys that
  // toggle send nothing when the speaker already does what the first attempt wanted.
  const latestRef = useRef<{
    isPlaying: boolean;
    isStandby: boolean;
    presetState: (num: number) => PresetRowState;
    handlePresetToggle: (num: number) => Promise<void>;
    handleKey: (key: TransportKey) => Promise<void>;
    sendPower: () => Promise<void>;
  } | null>(null);

  // The row is a toggle: start, pause or resume
  const handlePresetToggle = async (num: number) => {
    if (!deviceId) return;
    const state = presetState(num);
    const name = presets[num]?.station_name ?? "";
    commandToast.close();
    if (state === "playing" || state === "paused") {
      // A pause by the user shows at once, without the restart grace time
      if (state === "playing") settled.release();
      try {
        await togglePlayPause(deviceId);
        if (!isCurrent(deviceId)) return;
        setAnnouncement(
          state === "playing"
            ? t("device.presetPausedAnn", { name })
            : t("device.presetStarted", { n: num, name })
        );
        await refreshNowPlaying();
      } catch (err) {
        console.error("Failed to toggle playback:", err);
        showCommandError(err, async () => {
          if (latestRef.current?.presetState(num) === state)
            await latestRef.current.handlePresetToggle(num);
        });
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
      setFailedSwitch({ deviceId: id, source: "presets" });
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
    setFailedSwitch(null);
    if (target === "presets") {
      await switchToPresets(deviceId);
      return;
    }
    endStart();
    setSwitching(target);
    try {
      await selectSource(deviceId, target === "bluetooth" ? "BLUETOOTH" : "AUX");
      if (!isCurrent(deviceId)) return;
      await refreshNowPlaying();
      setAnnouncement(t("device.sourceSwitched", { source: sourceName(target) }));
    } catch (err) {
      console.error("Failed to select source:", err);
      if (isCurrent(deviceId)) setFailedSwitch({ deviceId, source: target });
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

  // A tap in "Recently played" plays that item; a failure offers "Retry" like the keys
  const handlePlayRecentItem = async (recent: RecentItem) => {
    if (!deviceId) return;
    const id = deviceId;
    commandToast.close();
    endStart();
    try {
      const item = await playRecentItem(id, recent.id);
      if (!isCurrent(id)) return;
      setAnnouncement(t("device.recentStarted", { name: item.name }));
      await refreshNowPlaying();
    } catch (err) {
      console.error("Failed to play the recent item:", err);
      showCommandError(err, () => handlePlayRecentItem(recent));
    }
  };

  // A media library recent becomes a native preset like an item of the DLNA browser.
  const saveRecentDlna = async (recent: RecentItem, num: number, confirm = false) => {
    if (!deviceId) return;
    setSavingPreset({ deviceId, num });
    setAnnouncement(t("dlna.save.saving", { number: num }));
    const result = await saveDlnaRecent({
      device_id: deviceId,
      preset_number: num,
      recent_id: recent.id,
      confirm,
    });
    if (result === "confirm") setNoAudioRecent({ recent, num });
    else if (result) {
      setReplaced({ np: npStateRef.current, num });
      showToast(t("presets.presetSaved", { number: num }), "success");
    }
    setSavingPreset((s) => (s?.deviceId === deviceId && s.num === num ? null : s));
  };

  // Radio is saved like a station from the preset dialog; a failure shows in the preset error box
  const handleSaveRecent = (recent: RecentItem, num: number) => {
    if (recent.source === "STORED_MUSIC") {
      void saveRecentDlna(recent, num);
      return;
    }
    const kind = recent.tunein_id ? "tunein" : "stream";
    void doAssign(num, recentStation(recent), kind).catch(() => {});
  };

  const handleKey = async (key: TransportKey) => {
    if (!deviceId || keyBusy) return;
    commandToast.close();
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
      showCommandError(err, async () => {
        if (key === "PLAY_PAUSE" && latestRef.current?.isPlaying !== isPlaying) return;
        await latestRef.current?.handleKey(key);
      });
    } finally {
      setKeyBusy(null);
    }
  };

  const sendPower = async () => {
    if (!deviceId || powerLoading) return;
    commandToast.close();
    endStart();
    setPowerLoading(true);
    try {
      await power(deviceId);
      // Device SSE push for the resulting state change can be
      // delayed or missed -- force a fetch so the button and
      // NowPlaying view don't get stuck showing stale state (#416).
      await refreshNowPlaying();
    } catch (err) {
      console.error("[Devices] Power failed:", err);
      showCommandError(err, async () => {
        if (latestRef.current?.isStandby === isStandby) await latestRef.current.sendPower();
      });
    } finally {
      setPowerLoading(false);
    }
  };
  const handlePower = async () => {
    if (!deviceOffline) await sendPower();
  };

  latestRef.current = {
    isPlaying,
    isStandby,
    presetState,
    handlePresetToggle,
    handleKey,
    sendPower,
  };

  // After the backend removed the current device: the swiper moves to the previous neighbour if it was the last one
  const handleDeviceRemoved = (removedId: string) => {
    if (currentDeviceIndex >= devices.length - 1 && currentDeviceIndex > 0) {
      setCurrentDeviceIndex(currentDeviceIndex - 1);
    }
    onRemoveDevice?.(removedId);
  };

  if (devices.length === 0) {
    return (
      <div className="dv dv--empty">
        <h1 className="visually-hidden">{t("nav.devices")}</h1>
        <div className="ui-state">
          <div className="ui-state-icon" aria-hidden="true">
            {Icon.Radio(32)}
          </div>
          <p>{t("presets.noDevices")}</p>
        </div>
      </div>
    );
  }

  const cardName = pairName || t("presets.unknownDevice");
  const switchDisabled = controlsLocked || switching !== null;
  const headerLabel = switching
    ? t("device.sourceSwitching", { source: sourceName(switching) })
    : undefined;

  // The visible text that says why keys are locked
  let lockedBy: string | undefined;
  if (isZoneMember) lockedBy = "dv-slave-hint";
  else if (isStandby) lockedBy = "dv-standby-hint";

  const sourceSwitch = (
    <SourceSwitch
      current={currentSource}
      switching={switching}
      failed={switchFailed}
      disabled={switchDisabled}
      describedBy={lockedBy}
      available={availableSources}
      onSelect={handleSelectSource}
    />
  );

  return (
    <div className="dv">
      <h1 className="ui-h1 dv-title">{t("nav.devices")}</h1>

      {/* Swipeable Device Cards */}
      <div className="dv-device">
        <DeviceSwiper
          devices={devices}
          currentIndex={currentDeviceIndex}
          onIndexChange={handleDeviceChange}
        >
          <div className="dv-card" data-test="device-card">
            <CardHead
              device={currentDevice}
              stereoPairId={stereoPairId}
              pairName={pairName}
              isStandby={isStandby}
              powerLoading={powerLoading}
              powerDisabled={deviceOffline}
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
                  <div
                    // Standby locks only the controls (the source keys by themselves): its text stays readable
                    className="lc-np si-np-wrap"
                  >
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
                      key={`${sourceError.code}-${sourceError.name ?? ""}`}
                      code={sourceError.code}
                      name={sourceError.name}
                      deviceName={currentDevice?.name}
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
                    radio={isRadio}
                    lockedBy={lockedBy ?? (hasSource ? undefined : "dv-no-playback")}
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
                    loadError={presetsLoadError}
                    onReload={reloadPresets}
                    zoneLocked={isZoneMember}
                    stateOf={presetState}
                    failReason={failed?.reason}
                    onBrowse={() => {
                      setAssigningPreset(null);
                      setBrowsing(true);
                      setSearchOpen(true);
                    }}
                    onSync={askSync}
                    onSyncRetry={() => void handleSyncPresets()}
                    syncResult={syncResult?.deviceId === deviceId ? syncResult?.kind : null}
                    syncRefused={syncResult?.refused}
                    deviceName={currentDevice?.name ?? ""}
                    onToggle={handlePresetToggle}
                    onChange={handleAssignClick}
                  />
                  {deviceId && (
                    <RecentsSection
                      deviceId={deviceId}
                      playingSource={source}
                      playingName={npState?.station_name}
                      disabled={isZoneMember}
                      presets={presets}
                      onPlay={handlePlayRecentItem}
                      onSave={handleSaveRecent}
                    />
                  )}
                </div>
              </div>
            )}

            <span className="visually-hidden" role="status" aria-live="polite">
              {announcement}
            </span>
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
        title={t("presets.confirmDeleteTitle", { preset: clearingPreset })}
        message={t("presets.confirmDeleteMessage", {
          preset: clearingPreset,
          name: presets[clearingPreset ?? 0]?.station_name ?? "",
          device: cardName,
        })}
        confirmLabel={t("presets.confirmDelete")}
        cancelLabel={t("common.cancel")}
        destructive
        onConfirm={handleConfirmClear}
        onCancel={() => setClearingPreset(null)}
      />

      <ConfirmDialog
        open={confirmingSync}
        title={t("presets.syncConfirmTitle", { name: cardName })}
        message={t("presets.syncConfirmText", { name: cardName })}
        confirmLabel={t("presets.syncConfirm")}
        cancelLabel={t("common.cancel")}
        destructive
        onConfirm={() => {
          setConfirmingSync(false);
          void handleSyncPresets();
        }}
        onCancel={() => setConfirmingSync(false)}
      />

      <ConfirmDialog
        open={noAudioRecent !== null}
        message={t("dlna.save.noAudioFirst")}
        confirmLabel={t("dlna.save.saveAnyway")}
        cancelLabel={t("dlna.save.chooseAnother")}
        onConfirm={() => {
          const pending = noAudioRecent;
          setNoAudioRecent(null);
          if (pending) void saveRecentDlna(pending.recent, pending.num, true);
        }}
        onCancel={() => setNoAudioRecent(null)}
      />
    </div>
  );
}
