import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import DeviceSwiper, { Device } from "../components/DeviceSwiper";
import NowPlaying from "../components/NowPlaying";
import { type Preset, type PresetRowState } from "../components/PresetRow";
import SourceSwitch, { type DeviceSource } from "../components/SourceSwitch";
import TransportKeys, { type TransportKey } from "../components/TransportKeys";
import RadioSearch, { RadioStation } from "../components/RadioSearch";
import VolumeSlider from "../components/VolumeSlider";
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
  PRESET_NUMBERS,
  CardRemove,
  PresetsSection,
  StandbyCard,
  CardNotices,
} from "./DevicesParts";
import { visibleDevices } from "../utils/visibleDevices";
import { useToast } from "../contexts/ToastContext";
import "../components/DeviceCard.css";
import "../components/StereoPairCard.css";
import "./Devices.css";
import { pickDevice, setLastDeviceId } from "../utils/lastDevice";
import { getDeviceActionError } from "../utils/apiErrors";
import { isApiErrorInstance } from "../api/types";
import type { DlnaSaveRequest } from "../api/dlna";
import type { PresetSourceTab } from "../api/presets";

type ZoneList = ReturnType<typeof useZones>["zones"];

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
    art_url: np.artwork_url,
    station: np.station_name,
    track: np.track,
    artist: np.artist,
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

/** The key answer is the speaker's read-back while it belongs to the current now playing state. */
function readKeyModes(answer: KeyAnswer | null, np: NowPlayingState | null) {
  const own = answer?.np === np ? answer : null;
  return {
    shuffle: (own ? own.shuffle : np?.shuffle_setting) ?? null,
    repeat: (own ? own.repeat : np?.repeat_setting) ?? null,
  };
}

/** Stereo pair: the card is the pair (the master speaker stands for it). */
function readStereo(device?: Device) {
  return {
    stereoPairId: device?.stereo_pair_id ?? null,
    partnerName: device?.stereo_partner_name ?? "",
    pairName: device?.stereo_pair_name ?? device?.name ?? "",
  };
}

/** Which transport keys the current source allows; standby locks all but Play. */
function transportAvailability(
  np: NowPlayingState | null,
  f: {
    hasSource: boolean;
    isRadio: boolean;
    isStandby: boolean;
    hasFallback: boolean;
    nothingToPlayHere: boolean;
  }
) {
  const source = np?.source;
  return {
    showModes: !!source && !f.isRadio && !f.isStandby && source !== "AUX",
    canPrev: f.hasSource && !!np?.skip_previous_enabled,
    canNext: f.hasSource && !!np?.skip_enabled,
    canPlay: f.hasSource || f.hasFallback || !f.nothingToPlayHere,
    noControl: source === "AUX",
  };
}

/** The preset the speaker plays: the backend slot decides, a radio name match only without one. */
function findMatchedPreset(
  presets: Record<number, Preset>,
  np: NowPlayingState | null,
  replacedSlot: number | null,
  byRadioName: boolean
): number | null {
  const slot = np?.preset_number ?? null;
  const matches = (n: number) => {
    if (!presets[n]) return false;
    if (slot !== null) return slot === n && n !== replacedSlot;
    return byRadioName && np?.station_name === presets[n]?.station_name;
  };
  return PRESET_NUMBERS.find(matches) ?? null;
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
  // The key answer is the speaker's read-back; the next now_playing state (new object) replaces it.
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

  // Stereo pair: the card is the pair (the master speaker stands for it). The names come with the
  // device list, so the card is complete when it is first drawn.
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

  // The preset the speaker plays: the backend matches the playing ContentItem for every source, so a
  // renamed station still finds its slot. Only without a backend slot does a radio name match decide.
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

  const handleBrowse = () => {
    setAssigningPreset(null);
    setBrowsing(true);
    setSearchOpen(true);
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
    try {
      await playPresetAPI(deviceId, num);
      if (!isCurrent(deviceId)) return true;
      setLastPreset(num);
      setAnnouncement(t("device.presetStarted", { n: num, name }));
      await refreshNowPlaying();
      return true;
    } catch (err) {
      console.error("Failed to play preset:", err);
      if (isCurrent(deviceId)) {
        settled.stop();
        setFailedPreset(num);
        setAnnouncement("");
      }
      return false;
    }
  };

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
        setAnnouncement(
          state === "playing"
            ? t("device.presetPausedAnn", { name })
            : t("device.presetStarted", { n: num, name })
        );
        await refreshNowPlaying();
      } catch (err) {
        console.error("Failed to toggle playback:", err);
        showToast(getDeviceActionError(t, err, "errors.unknown"), "error");
      }
      return;
    }
    await startPreset(num);
  };

  const existingPreset = assigningPreset === null ? null : presets[assigningPreset];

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

  const switchToInput = async (id: string, target: "bluetooth" | "aux") => {
    setSwitching(target);
    try {
      await selectSource(id, target === "bluetooth" ? "BLUETOOTH" : "AUX");
      if (!isCurrent(id)) return;
      await refreshNowPlaying();
      setAnnouncement(t("device.sourceSwitched", { source: sourceName(target) }));
    } catch (err) {
      console.error("Failed to select source:", err);
      if (isCurrent(id)) setSwitchFailed(target);
    } finally {
      if (isCurrent(id)) setSwitching(null);
    }
  };

  const handleSelectSource = async (target: DeviceSource) => {
    if (!deviceId || switching) return;
    setSwitchFailed(null);
    if (target === "presets") await switchToPresets(deviceId);
    else await switchToInput(deviceId, target);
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
        let next = shuffle === "SHUFFLE_ON" ? "SHUFFLE_OFF" : "SHUFFLE_ON";
        if (key === "REPEAT") {
          const index = (REPEAT_CYCLE.indexOf(repeat ?? "") + 1) % REPEAT_CYCLE.length;
          next = REPEAT_CYCLE[index] ?? "REPEAT_OFF";
        }
        const answer = await sendKey(deviceId, next);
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
      showToast(getDeviceActionError(t, err, "errors.unknown"), "error");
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
      showToast(getDeviceActionError(t, err, "errors.unknown"), "error");
    } finally {
      setPowerLoading(false);
    }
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
            />

            {!deviceOffline && (
              <div className="dv-body">
                <div className="dv-main">
                  <div
                    className={`lc-np si-np-wrap${isStandby ? " dv-inert" : ""}`}
                    inert={isStandby}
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
                      hasFallback: playFallback !== null,
                      nothingToPlayHere: nothingToPlay === deviceId,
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
                    onBrowse={handleBrowse}
                    onSync={handleSyncPresets}
                    onToggle={handlePresetToggle}
                    onChange={handleAssignClick}
                  />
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

      {/* Info Box */}
      <aside className="wz-status rp-info" aria-labelledby="rp-info-title">
        <span className="wz-icon" aria-hidden="true">
          {Icon.Info(22)}
        </span>
        <div className="wz-status-body">
          <h2 id="rp-info-title" className="rp-info-title">
            {t("presets.infoTitle")}
          </h2>
          <ul className="rp-info-list">
            <li>{t("presets.infoItem1")}</li>
            <li>{t("presets.infoItem2")}</li>
            <li>{t("presets.infoItem7")}</li>
            <li>{t("presets.infoItem3")}</li>
            <li>{t("presets.infoItem5")}</li>
            <li>{t("presets.infoItem6")}</li>
          </ul>
        </div>
      </aside>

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
        hasExistingPreset={!!existingPreset}
        existingPreset={existingPreset}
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
