import { useTranslation } from "react-i18next";
import type { Device } from "../components/DeviceSwiper";
import DeviceNameEditor from "../components/DeviceNameEditor";
import RemoveDevice from "../components/RemoveDevice";
import { Icon } from "../components/Icon";
import { StereoPairBadge } from "../components/StereoPairCard";
import { renameStereoPair } from "../api/stereoPairs";
import PresetRow, { type Preset, type PresetRowState } from "../components/PresetRow";
import SetupBadge from "../components/SetupBadge";
import { PresetSkeleton } from "../components/LoadingSkeleton";
import type { ReactNode } from "react";
import { motion } from "framer-motion";
import DeviceOfflineBanner from "../components/DeviceOfflineBanner";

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
      maxLength={100}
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
      <span className="lc-zone" data-test="device-zone">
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
          {t("stereo.pairMembers", "Links: {{left}} · Rechts: {{right}}", {
            left: deviceName,
            right: partnerName,
          })}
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
  // The name says what a press does (no ambiguous "on/off" + pressed); the look differs by fill, not only by hue
  const powerLabel = isStandby ? t("device.powerSwitchOn") : t("device.powerSwitchToStandby");
  return (
    <div className="rp-card-head">
      <button
        className={`rp-power ${isStandby ? "rp-power--off" : "rp-power--on"}`}
        onClick={onPower}
        disabled={powerDisabled}
        aria-label={powerLabel}
        aria-busy={powerLoading}
        title={powerLabel}
        data-testid="power-button"
      >
        {powerLoading ? <span className="ui-spin">{Icon.Loader(22)}</span> : Icon.Power(22)}
      </button>
      <div className="rp-device-info">
        <CardName device={device} stereoPairId={stereoPairId} pairName={pairName} />
        <span className="rp-device-model" data-test="device-model">
          {stereoPairId !== null
            ? t("stereo.pairModel", "2× {{model}}", { model: device?.model })
            : device?.model || t("presets.unknownModel")}
        </span>
        <span className="rp-device-ip" data-test="device-ip">
          {device?.ip || t("presets.unknownIp")}
        </span>
      </div>
      <div className="rp-card-badge">
        {device && <SetupBadge deviceId={device.device_id} setupStatus={device.setup_status} />}
      </div>
    </div>
  );
}

/**
 * The card while the speaker is in standby. Only the source switch is locked (inert and dimmed); the title
 * and the hint explain the state and stay readable for everyone, at full contrast.
 */
export function StandbyCard({ sourceSwitch }: Readonly<{ sourceSwitch: ReactNode }>) {
  const { t } = useTranslation();
  return (
    <div className="np np--empty-card" data-test="standby-card">
      <div className="np-header si-head">
        <div className="si-b-left">
          <div className="np-station si-label">{t("device.standbyTitle")}</div>
        </div>
        <div className="dv-inert" inert data-test="standby-source-switch">
          {sourceSwitch}
        </div>
      </div>
      <div className="np-art lc-ph-art">
        <div className="lc-ph-empty">
          <span aria-hidden="true">{Icon.Power(32)}</span>
          <span>{t("device.standbyHint")}</span>
        </div>
      </div>
      <div className="np-info lc-ph-info" />
    </div>
  );
}

/** The six preset rows with their header, sync button, error box and loading state. */
export function PresetsSection({
  presets,
  loading,
  syncing,
  error,
  clearError,
  zoneLocked,
  stateOf,
  onBrowse,
  onSync,
  onToggle,
  onChange,
}: Readonly<{
  presets: Record<number, Preset>;
  loading: boolean;
  syncing: boolean;
  error: string | null;
  clearError: () => void;
  zoneLocked: boolean;
  stateOf: (num: number) => PresetRowState;
  onBrowse: () => void;
  onSync: () => void;
  onToggle: (num: number) => void;
  onChange: (num: number) => void;
}>) {
  const { t } = useTranslation();
  return (
    <section className="dv-sec" aria-labelledby="dv-presets-title" data-test="dv-presets">
      <div className="dv-sec-head">
        <h2 id="dv-presets-title" className="ui-h3">
          {t("presets.savedStations")}
        </h2>
        <span className="dv-sec-acts">
          <button className="btn btn-outline btn-sm" onClick={onBrowse} disabled={zoneLocked}>
            {Icon.Library(18)}
            {t("presets.browse")}
          </button>
          <button
            className="btn btn-ghost rp-sync"
            onClick={onSync}
            disabled={syncing || loading}
            aria-busy={syncing}
            title={t("presets.syncFromDeviceTitle")}
          >
            <span className={syncing ? "ui-spin" : undefined}>{Icon.RefreshCw(18)}</span>
            <span>
              {syncing ? t("presets.syncFromDeviceSyncing") : t("presets.syncFromDevice")}
            </span>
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
          <button className="ui-alert-close" onClick={clearError} aria-label={t("common.close")}>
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
                state={stateOf(num)}
                disabled={zoneLocked}
                onToggle={() => onToggle(num)}
                onChange={() => onChange(num)}
              />
            ))}
      </div>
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
      {/* the reason why the card is empty comes first, before the timers */}
      {offline && (
        <motion.div initial={{ y: -10 }} animate={{ y: 0 }} transition={{ duration: 0.3 }}>
          <DeviceOfflineBanner deviceName={device?.name} announce={false} />
        </motion.div>
      )}
      {sleepTimer}
      {stereoPairId !== null && !offline && (
        <StereoRow deviceName={device?.name} partnerName={partnerName} />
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
