import { useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Device } from "../components/DeviceSwiper";
import DeviceNameEditor from "../components/DeviceNameEditor";
import RemoveDevice from "../components/RemoveDevice";
import { Icon } from "../components/Icon";
import { StereoPairBadge } from "../components/StereoPairCard";
import { renameStereoPair } from "../api/stereoPairs";
import PresetRow, { type Preset, type PresetRowState } from "../components/PresetRow";
import DeviceGearMenu from "../components/DeviceGearMenu";
import { PresetSkeleton } from "../components/LoadingSkeleton";
import { motion } from "framer-motion";
import DeviceOfflineBanner from "../components/DeviceOfflineBanner";
import LoadError from "../components/LoadError";
import { busyProps } from "../utils/busy";

export const PRESET_NUMBERS = [1, 2, 3, 4, 5, 6];

/** Name of the card: a stereo pair renames the pair, a single device renames itself. */
export function CardName({
  device,
  stereoPairId,
  pairName,
}: Readonly<{ device?: Device; stereoPairId: number | null; pairName: string }>) {
  const { t } = useTranslation();
  if (!device) {
    return (
      <h2 className="rp-device-name" data-test="device-name">
        {t("presets.unknownDevice")}
      </h2>
    );
  }
  if (stereoPairId === null) {
    return <DeviceNameEditor deviceId={device.device_id} name={device.name} />;
  }
  return (
    <DeviceNameEditor
      deviceId={device.device_id}
      name={pairName}
      maxLength={40}
      rename={async (name) => ({
        name: (await renameStereoPair(stereoPairId, name)).name,
      })}
    />
  );
}

/** Zone badge of the card and, for a zone member, the hint that names the master. */
export function ZoneRow({
  role,
  isZoneMember,
  masterName,
}: Readonly<{
  role: string;
  isZoneMember: boolean;
  masterName: string;
}>) {
  const { t } = useTranslation();
  return (
    <div className="dv-zone-row">
      <span className="ui-badge ui-badge--info ui-badge--large" data-test="device-zone">
        {Icon.Link(16)}
        <span>{role === "master" ? t("multiroom.masterBadge") : t("multiroom.slaveBadge")}</span>
      </span>
      {isZoneMember && (
        <p id="dv-slave-hint" className="dv-zone-hint">
          {t("device.slaveHint", { master: masterName })}
        </p>
      )}
    </div>
  );
}

/** Stereo footer of the card: pair badge and the names of both speakers. */
export function StereoRow({
  deviceName,
  partnerName,
}: Readonly<{ deviceName?: string; partnerName: string }>) {
  const { t } = useTranslation();
  return (
    <div className="dv-zone-row sp-devrow">
      <StereoPairBadge />
      {partnerName && (
        <span className="sp-partner" data-test="device-stereo-members">
          {t("stereo.pairMembers", { left: deviceName, right: partnerName })}
        </span>
      )}
    </div>
  );
}

/** Remove button of the card; for a stereo pair it dissolves the pair instead. */
export function CardRemove({
  device,
  offline,
  stereoPairId,
  pairName,
  partnerName,
  onRemoved,
  onDissolved,
}: Readonly<{
  device: Device;
  offline: boolean;
  stereoPairId: number | null;
  pairName: string;
  partnerName: string;
  onRemoved: (deviceId: string) => void;
  onDissolved: () => void;
}>) {
  const isPair = stereoPairId !== null;
  return (
    <RemoveDevice
      deviceId={device.device_id}
      ip={device.ip ?? ""}
      offline={offline}
      onRemoved={onRemoved}
      pair={
        isPair
          ? {
              id: stereoPairId,
              left: device.name ?? "",
              right: partnerName,
              // both speakers are single devices again: the list is fetched anew
              onDissolved,
            }
          : undefined
      }
      name={isPair ? pairName : (device.name ?? "")}
    />
  );
}

/** Power button, name, model, address and setup badge at the top of the card. */
export function CardHead({
  device,
  stereoPairId,
  pairName,
  isStandby,
  powerLoading,
  powerDisabled,
  onPower,
}: Readonly<{
  device?: Device;
  stereoPairId: number | null;
  pairName: string;
  isStandby: boolean;
  powerLoading: boolean;
  powerDisabled: boolean;
  onPower: () => void;
}>) {
  const { t } = useTranslation();
  return (
    <div className="rp-card-head">
      <button
        className={`rp-power ${isStandby ? "rp-power--off" : "rp-power--on"}`}
        onClick={powerLoading ? undefined : onPower}
        disabled={powerDisabled}
        {...busyProps(powerLoading)}
        aria-label={t("player.powerButton")}
        aria-pressed={!isStandby}
        title={t("player.powerButton")}
      >
        {powerLoading ? <span className="ui-spin">{Icon.Loader(22)}</span> : Icon.Power(22)}
      </button>
      <div className="rp-device-info">
        <CardName device={device} stereoPairId={stereoPairId} pairName={pairName} />
        <span className="rp-device-model" data-test="device-model">
          {stereoPairId !== null
            ? t("stereo.pairModel", { model: device?.model })
            : device?.model || t("presets.unknownModel")}
        </span>
        <span className="rp-device-ip" data-test="device-ip">
          {device?.ip || t("presets.unknownIp")}
        </span>
      </div>
      <div className="rp-card-badge">
        {device && (
          <DeviceGearMenu
            deviceId={device.device_id}
            deviceName={device.name}
            setupStatus={device.setup_status}
          />
        )}
      </div>
    </div>
  );
}

/** The card while the speaker is in standby. */
export function StandbyCard({ sourceSwitch }: Readonly<{ sourceSwitch: ReactNode }>) {
  const { t } = useTranslation();
  return (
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
          <span id="dv-standby-hint">{t("device.standbyHint")}</span>
        </div>
      </div>
      <div className="np-info lc-ph-info" />
    </div>
  );
}

/** Outcome of "Load presets from speaker": taken over, kept (another OCT server) or unreadable. */
export type SyncResult = "synced" | "kept" | "failed";

/**
 * "Load presets from speaker" as a setting row under the preset list: label and consequence on the
 * left, a small button on the right, the result inline below.
 */
function PresetSync({
  syncing,
  disabled,
  result,
  refused,
  deviceName,
  onSync,
  onRetry,
}: Readonly<{
  syncing: boolean;
  disabled: boolean;
  result: SyncResult | null;
  /** Why OCT did not start it, when it said so (with result "failed"). */
  refused?: string;
  deviceName: string;
  onSync: () => void;
  onRetry: () => void;
}>) {
  const { t } = useTranslation();
  const syncRef = useRef<HTMLButtonElement>(null);
  const name = deviceName;
  return (
    <div className="dv-sync" data-test="dv-sync">
      <div className="dv-sync-row">
        <div className="dv-sync-text">
          <span className="dv-sync-label">{t("presets.syncRowLabel")}</span>
          <span className="ui-small dv-sync-hint">{t("presets.syncRowConsequence")}</span>
        </div>
        <button
          ref={syncRef}
          type="button"
          className="btn btn-secondary btn-sm rp-sync"
          onClick={syncing ? undefined : onSync}
          disabled={disabled}
          {...busyProps(syncing)}
          // The visible "Load" is part of this name (label in name), so voice control still finds it.
          aria-label={syncing ? undefined : t("presets.syncFromDevice")}
        >
          <span className={syncing ? "ui-spin" : undefined} aria-hidden="true">
            {syncing ? Icon.Loader(18) : Icon.Download(18)}
          </span>
          <span>{syncing ? t("presets.syncFromDeviceSyncing") : t("presets.syncAction")}</span>
        </button>
      </div>
      <output className="dv-sync-status">
        {!syncing && result === "synced" && (
          <div className="wz-status wz-status--success" data-testid="sync-result">
            <span className="wz-icon" aria-hidden="true">
              {Icon.CircleCheck(20)}
            </span>
            <div className="wz-status-body">
              <span className="wz-status-title">{t("presets.syncedTitle")}</span>
              <span className="wz-status-text">{t("presets.syncedText", { name })}</span>
            </div>
          </div>
        )}
        {!syncing && (result === "kept" || result === "failed") && (
          <div className="wz-status wz-status--warning" data-testid="sync-result">
            <span className="wz-icon" aria-hidden="true">
              {Icon.Alert(20)}
            </span>
            <div className="wz-status-body">
              <span className="wz-status-title">{t("presets.keptTitle")}</span>
              <span className="wz-status-text">
                {result === "kept"
                  ? t("presets.keptOtherServer", { name })
                  : (refused ?? t("presets.keptUnreadable", { name }))}
              </span>
              {/* only the unreadable case: retrying a wrong server changes nothing */}
              {result === "failed" && (
                <button
                  type="button"
                  className="btn btn-outline btn-sm dv-sync-retry"
                  onClick={() => {
                    syncRef.current?.focus(); // this button goes away with the old result
                    onRetry();
                  }}
                >
                  <span aria-hidden="true">{Icon.RefreshCw(18)}</span>
                  <span>{t("common.retry")}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </output>
    </div>
  );
}

/** The six preset rows with their header, error box, loading state and the sync row below. */
export function PresetsSection({
  presets,
  loading,
  syncing,
  error,
  clearError,
  loadError = null,
  onReload,
  zoneLocked,
  stateOf,
  failReason = null,
  onBrowse,
  onSync,
  onSyncRetry,
  syncResult = null,
  syncRefused,
  deviceName = "",
  onToggle,
  onChange,
}: Readonly<{
  presets: Record<number, Preset>;
  loading: boolean;
  syncing: boolean;
  error: string | null;
  clearError: () => void;
  /** The presets could not be read: with nothing to show the rows give way to it */
  loadError?: string | null;
  onReload: () => void;
  zoneLocked: boolean;
  stateOf: (num: number) => PresetRowState;
  /** Why the last start failed, for the row in the state "failed" */
  failReason?: string | null;
  onBrowse: () => void;
  onSync: () => void;
  /** Sync again after a failure, without a second question */
  onSyncRetry: () => void;
  syncResult?: SyncResult | null;
  syncRefused?: string;
  deviceName?: string;
  onToggle: (num: number) => void;
  onChange: (num: number) => void;
}>) {
  const { t } = useTranslation();
  // Takes the focus of the buttons that go away with their message
  const sectionRef = useRef<HTMLElement>(null);
  const focusSection = () => sectionRef.current?.focus({ preventScroll: true });
  const unknown = loadError !== null && Object.keys(presets).length === 0;
  return (
    <section
      ref={sectionRef}
      className="dv-sec"
      aria-labelledby="dv-presets-title"
      tabIndex={-1}
      data-test="dv-presets"
    >
      <div className="dv-sec-head">
        <h2 id="dv-presets-title" className="ui-h3">
          {t("presets.savedStations")}
        </h2>
        <span className="dv-sec-acts">
          <button className="btn btn-secondary btn-sm" onClick={onBrowse} disabled={zoneLocked}>
            {Icon.Library(18)}
            {t("presets.browse")}
          </button>
        </span>
      </div>

      {/* Error Message */}
      {error && (
        <div className="wz-status wz-status--error" role="alert" data-testid="error-message">
          <span className="wz-icon" aria-hidden="true">
            {Icon.CircleX(20)}
          </span>
          <div className="wz-status-body">
            <p>{error}</p>
          </div>
          <button
            className="ui-alert-close"
            onClick={() => {
              focusSection();
              clearError();
            }}
            aria-label={t("common.close")}
            title={t("common.close")}
          >
            {Icon.X(18)}
          </button>
        </div>
      )}

      {loadError !== null && (
        <div data-testid="error-message">
          <LoadError variant="inline" message={loadError} onRetry={onReload} />
        </div>
      )}

      {/* The skeleton rows are the visible sign — REFACT-112 */}
      {loading && (
        <output className="visually-hidden" data-testid="loading-indicator">
          {t("common.loading")}
        </output>
      )}

      {!unknown && (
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
                  state={stateOf(num)}
                  failReason={failReason}
                  disabled={zoneLocked}
                  onToggle={() => onToggle(num)}
                  onChange={() => onChange(num)}
                />
              ))}
        </div>
      )}

      <PresetSync
        syncing={syncing}
        disabled={loading}
        result={syncResult}
        refused={syncRefused}
        deviceName={deviceName}
        onSync={onSync}
        onRetry={onSyncRetry}
      />
    </section>
  );
}

/** Zone, sleep timer, stereo pair and offline notices under the card head. */
export function CardNotices({
  device,
  offline,
  deviceRole,
  isZoneMember,
  masterName,
  stereoPairId,
  partnerName,
  sleepTimer,
}: Readonly<{
  device?: Device;
  offline: boolean;
  deviceRole: string | null;
  isZoneMember: boolean;
  masterName: string;
  stereoPairId: number | null;
  partnerName: string;
  sleepTimer: ReactNode;
}>) {
  return (
    <>
      {deviceRole && !offline && (
        <ZoneRow role={deviceRole} isZoneMember={isZoneMember} masterName={masterName} />
      )}
      {sleepTimer}
      {stereoPairId !== null && !offline && (
        <StereoRow deviceName={device?.name} partnerName={partnerName} />
      )}
      {offline && (
        <motion.div
          initial={{ y: -10 }}
          animate={{ y: 0 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
        >
          <DeviceOfflineBanner deviceName={device?.name} />
        </motion.div>
      )}
    </>
  );
}

/** The info box under the device cards. */
export function DevicesInfo() {
  const { t } = useTranslation();
  return (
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
  );
}
