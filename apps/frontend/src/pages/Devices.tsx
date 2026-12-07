import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useSearchParams } from "react-router";
import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import DeviceSwiper, { Device } from "../components/DeviceSwiper";
import NowPlaying from "../components/NowPlaying";
import PresetRow, { type PresetRowState } from "../components/PresetRow";
import SourceSwitch, {
  sourcesFromCapabilities,
  type DeviceSource,
} from "../components/SourceSwitch";
import TransportKeys, { type TransportKey } from "../components/TransportKeys";
import SetupBadge from "../components/SetupBadge";
import DeviceOfflineBanner from "../components/DeviceOfflineBanner";
import RadioSearch, { RadioStation } from "../components/RadioSearch";
import VolumeSlider from "../components/VolumeSlider";
import SleepTimer from "../components/SleepTimer";
import ConfirmDialog from "../components/ConfirmDialog";
import { PresetSkeleton } from "../components/LoadingSkeleton";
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
import { CardName, CardRemove, StereoRow, ZoneRow } from "./DevicesParts";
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

interface DevicesProps {
  devices?: Device[];
  onRemoveDevice?: (deviceId: string) => void;
  /** The list changed on the server (a stereo pair was dissolved): fetch it anew. */
  onDevicesChanged?: () => void;
}

const RADIO_SOURCES = new Set(["INTERNET_RADIO", "LOCAL_INTERNET_RADIO", "TUNEIN"]);
const REPEAT_CYCLE = ["REPEAT_OFF", "REPEAT_ALL", "REPEAT_ONE"];
const PRESET_NUMBERS = [1, 2, 3, 4, 5, 6];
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
  const [keyAnswer, setKeyAnswer] = useState<{
    np: typeof npState;
    shuffle?: string | null;
    repeat?: string | null;
  } | null>(null);
  const settings = keyAnswer?.np === npState ? keyAnswer : null;
  const shuffle = (settings ? settings.shuffle : npState?.shuffle_setting) ?? null;
  const repeat = (settings ? settings.repeat : npState?.repeat_setting) ?? null;

  const source = npState?.source;
  const isStandby = source === "STANDBY";
  const isRadio = !!source && RADIO_SOURCES.has(source);
  const isDlna = !!npState?.dlna;
  const currentSource = toDeviceSource(source);
  const isPlaying = npState?.state === "PLAY_STATE";
  // Without a source the speaker has nothing to skip or pause.
  const hasSource = !!source && !isStandby && source !== "INVALID_SOURCE";

  const deviceZone = useMemo(() => {
    if (!deviceId) return null;
    return zones.find((z) => z.members.some((m) => m.device_id === deviceId)) ?? null;
  }, [zones, deviceId]);
  const deviceRole = deviceZone?.members.find((m) => m.device_id === deviceId)?.role ?? null;
  const isZoneMember = deviceRole === "slave";
  const masterName = deviceZone?.members.find((m) => m.role === "master")?.name ?? "";

  // Stereo pair: the card is the pair (the master speaker stands for it). The names come with the
  // device list, so the card is complete when it is first drawn.
  const stereoPairId = currentDevice?.stereo_pair_id ?? null;
  const partnerName = currentDevice?.stereo_partner_name ?? "";
  const pairName = currentDevice?.stereo_pair_name ?? currentDevice?.name ?? "";

  // The source and the presets cannot be changed in standby, as a zone member, or while a switch runs
  const controlsLocked = isStandby || isZoneMember;

  const sourceName = (id: DeviceSource) => t(SOURCE_LABEL_KEYS[id]);

  const nowPlaying = npState
    ? {
        // The API sends null for "no value"; the card treats it like a missing field
        art_url: npState.artwork_url ?? undefined,
        station: npState.station_name ?? undefined,
        track: npState.track ?? undefined,
        artist: npState.artist ?? undefined,
        play_status: npState.state,
        source: npState.source,
        preset_number: npState.preset_number,
        preset_name: presets[npState.preset_number ?? 0]?.station_name,
      }
    : null;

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
  const slot = npState?.preset_number ?? null;
  const replacedSlot = replaced?.np === npState ? replaced.num : null;
  const matchedPreset =
    PRESET_NUMBERS.find(
      (n) =>
        !!presets[n] &&
        (slot !== null
          ? slot === n && n !== replacedSlot
          : !isDlna && isRadio && npState?.station_name === presets[n]?.station_name)
    ) ?? null;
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

  const handleSelectSource = async (target: DeviceSource) => {
    if (!deviceId || switching) return;
    setSwitchFailed(null);
    if (target === "presets") {
      // Back to Presets plays the preset this device played last, else the first saved one
      const num =
        lastPreset && presets[lastPreset]
          ? lastPreset
          : (PRESET_NUMBERS.find((n) => presets[n]) ?? null);
      if (!num) {
        showToast(t("device.noPresetToStart"), "warning");
        return;
      }
      setSwitching(target);
      const ok = await startPreset(num);
      if (!isCurrent(deviceId)) return;
      setSwitching(null);
      if (ok) {
        setAnnouncement(
          t("device.sourceSwitched", {
            source: `${sourceName(target)} · ${presets[num]?.station_name ?? ""}`,
          })
        );
      } else {
        setSwitchFailed(target);
      }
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
            <div className="rp-card-head">
              <button
                className={`rp-power ${isStandby ? "rp-power--off" : "rp-power--on"}`}
                onClick={async () => {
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
                }}
                disabled={powerLoading || deviceOffline}
                aria-label={t("player.powerButton")}
                aria-pressed={!isStandby}
                aria-busy={powerLoading}
                title={t("player.powerButton")}
              >
                {powerLoading ? <span className="ui-spin">{Icon.Loader(22)}</span> : Icon.Power(22)}
              </button>
              <div className="rp-device-info">
                <CardName device={currentDevice} stereoPairId={stereoPairId} pairName={pairName} />
                <span className="rp-device-model" data-test="device-model">
                  {stereoPairId !== null
                    ? t("stereo.pairModel", "2× {{model}}", { model: currentDevice?.model })
                    : currentDevice?.model || t("presets.unknownModel")}
                </span>
                <span className="rp-device-ip" data-test="device-ip">
                  {currentDevice?.ip || t("presets.unknownIp")}
                </span>
              </div>
              <div className="rp-card-badge">
                {currentDevice && (
                  <SetupBadge
                    deviceId={currentDevice.device_id}
                    setupStatus={currentDevice.setup_status}
                  />
                )}
              </div>
            </div>

            {deviceRole && !deviceOffline && (
              <ZoneRow role={deviceRole} isZoneMember={isZoneMember} masterName={masterName} />
            )}

            {deviceId && (
              <SleepTimer
                deviceId={deviceId}
                disabled={deviceOffline || isStandby}
                zoneMember={isZoneMember}
              />
            )}

            {stereoPairId !== null && !deviceOffline && (
              <StereoRow deviceName={currentDevice?.name} partnerName={partnerName} />
            )}

            {/* Device Offline Banner */}
            {deviceOffline && (
              <motion.div initial={{ y: -10 }} animate={{ y: 0 }} transition={{ duration: 0.3 }}>
                <DeviceOfflineBanner deviceName={currentDevice?.name} />
              </motion.div>
            )}

            {!deviceOffline && (
              <div className="dv-body">
                <div className="dv-main">
                  <div
                    className={`lc-np si-np-wrap${isStandby ? " dv-inert" : ""}`}
                    inert={isStandby}
                  >
                    {isStandby ? (
                      <div className="np np--empty-card">
                        <div className="np-header si-head">
                          <div className="si-b-left">
                            <div className="np-station si-label">{t("device.standbyTitle")}</div>
                          </div>
                          {sourceSwitch}
                        </div>
                        <div className="np-art lc-ph-art">
                          <div className="lc-ph-empty">
                            <span aria-hidden="true">{Icon.Power(32)}</span>
                            <span>{t("device.standbyHint")}</span>
                          </div>
                        </div>
                        <div className="np-info lc-ph-info" />
                      </div>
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
                    showModes={!!source && !isRadio && !isStandby && source !== "AUX"}
                    canPrev={hasSource && !!npState?.skip_previous_enabled}
                    canNext={hasSource && !!npState?.skip_enabled}
                    canPlay={hasSource || playFallback !== null || nothingToPlay !== deviceId}
                    noControl={source === "AUX"}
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
                  <section
                    className="dv-sec"
                    aria-labelledby="dv-presets-title"
                    data-test="dv-presets"
                  >
                    <div className="dv-sec-head">
                      <h2 id="dv-presets-title" className="ui-h3">
                        {t("presets.savedStations")}
                      </h2>
                      <span className="dv-sec-acts">
                        <button
                          className="btn btn-outline btn-sm"
                          onClick={() => {
                            setAssigningPreset(null);
                            setBrowsing(true);
                            setSearchOpen(true);
                          }}
                          disabled={isZoneMember}
                        >
                          {Icon.Library(18)}
                          {t("presets.browse")}
                        </button>
                        <button
                          className="btn btn-ghost rp-sync"
                          onClick={handleSyncPresets}
                          disabled={syncing || loading}
                          aria-busy={syncing}
                          title={t("presets.syncFromDeviceTitle")}
                        >
                          <span className={syncing ? "ui-spin" : undefined}>
                            {Icon.RefreshCw(18)}
                          </span>
                          <span>
                            {syncing
                              ? t("presets.syncFromDeviceSyncing")
                              : t("presets.syncFromDevice")}
                          </span>
                        </button>
                      </span>
                    </div>

                    {/* Error Message */}
                    {error && (
                      <div
                        className="wz-status wz-status--error"
                        role="alert"
                        data-testid="error-message"
                      >
                        <span className="wz-icon" aria-hidden="true">
                          {Icon.CircleX(20)}
                        </span>
                        <div className="wz-status-body">
                          <p>{error}</p>
                        </div>
                        <button
                          className="ui-alert-close"
                          onClick={clearError}
                          aria-label={t("common.close")}
                        >
                          {Icon.X(18)}
                        </button>
                      </div>
                    )}

                    {/* Loading Indicator / Skeleton — REFACT-112 */}
                    {loading && (
                      <div
                        className="rp-loading"
                        data-testid="loading-indicator"
                        role="status"
                        aria-live="polite"
                      >
                        <span className="spinner-small rp-loading-spinner" aria-hidden="true" />
                        {t("common.loading")}
                      </div>
                    )}

                    <div
                      className="pr-list"
                      role="group"
                      aria-label={t("presets.savedStations")}
                      data-testid="preset-list"
                    >
                      {loading
                        ? // REFACT-112: Skeleton placeholders reduce CLS (layout shift)
                          PRESET_NUMBERS.map((num) => <PresetSkeleton key={num} />)
                        : PRESET_NUMBERS.map((num) => (
                            <PresetRow
                              key={num}
                              number={num}
                              preset={presets[num]}
                              state={presetState(num)}
                              disabled={isZoneMember}
                              onToggle={() => handlePresetToggle(num)}
                              onChange={() => handleAssignClick(num)}
                            />
                          ))}
                    </div>
                  </section>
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
