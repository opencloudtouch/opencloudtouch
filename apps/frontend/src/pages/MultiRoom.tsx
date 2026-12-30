import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Device } from "../components/DeviceSwiper";
import { useZoneBuilder } from "../hooks/useZoneBuilder";
import { useVolume } from "../hooks/useVolume";
import { useNowPlaying } from "../hooks/useNowPlaying";
import { useFocusOnRemoval } from "../hooks/useFocusOnRemoval";
import type { ZoneInfo, ZoneMemberInfo } from "../api/zones";
import VolumeSlider from "../components/VolumeSlider";
import NowPlaying from "../components/NowPlaying";
import ConfirmDialog from "../components/ConfirmDialog";
import EmptyNotice from "../components/EmptyNotice";
import InlineRename from "../components/InlineRename";
import Loading from "../components/Loading";
import LoadError from "../components/LoadError";
import { DeviceNowPlaying } from "../components/DeviceNowPlaying";
import { getCachedDeviceData } from "../utils/deviceDataCache";
import StereoPairSection from "../components/StereoPairSection";
import { Icon } from "../components/Icon";
import { useToast } from "../contexts/ToastContext";
import { busyProps } from "../utils/busy";
import "./MultiRoom.css";

const ZONE_NAME_MAX = 30;
const TITLE_ID = "mr-title";
const SELECT_TITLE_ID = "mr-select-title";

interface MultiRoomProps {
  readonly devices?: Device[];
  /** The stereo pairs changed: the device list (pair flags) is outdated */
  readonly onDevicesStale?: () => void;
}

// ---- Zone Volume per Member ----

function ZoneMemberVolume({ deviceId, name }: Readonly<{ deviceId: string; name: string }>) {
  const { show: showToast } = useToast();
  const { volume, muted, setDeviceVolume, toggleMute } = useVolume(deviceId, (message) =>
    showToast(message, "error")
  );
  return (
    <div className="zn-member-volume">
      <VolumeSlider
        volume={volume}
        onVolumeChange={setDeviceVolume}
        muted={muted}
        onMuteToggle={toggleMute}
        name={name}
      />
    </div>
  );
}

// ---- Zone Now Playing (compact) ----

function ZoneNowPlaying({ masterId }: Readonly<{ masterId: string }>) {
  const { t } = useTranslation();
  const { nowPlaying } = useNowPlaying(masterId);
  if (!nowPlaying || nowPlaying.source === "STANDBY") {
    return (
      <div className="zn-np zn-np--standby">
        <span aria-hidden="true">{Icon.Power(18)}</span>
        <span>{t("multiroom.standby")}</span>
      </div>
    );
  }
  return (
    <div className="zn-np">
      <NowPlaying
        nowPlaying={{
          art_url: nowPlaying.artwork_url ?? undefined,
          station: nowPlaying.station_name ?? undefined,
          track: nowPlaying.track ?? undefined,
          artist: nowPlaying.artist ?? undefined,
          play_status: nowPlaying.state,
          source: nowPlaying.source,
        }}
      />
    </div>
  );
}

// ---- Selectable device card ----
// The checkbox is a real <input> whose <label> is only the device name. The label is stretched over the card
// (::after), so the whole card toggles, while the "make master" button is a sibling outside the label.

interface DeviceCardProps {
  device: Device;
  isSelected: boolean;
  isMaster: boolean;
  inZone: boolean;
  inEditZone: boolean;
  inPair: boolean;
  stale: boolean;
  onToggle: () => void;
  onSetMaster: (deviceId: string) => void;
}

function DeviceCard({
  device,
  isSelected,
  isMaster,
  inZone,
  inEditZone,
  inPair,
  stale,
  onToggle,
  onSetMaster,
}: Readonly<DeviceCardProps>) {
  const { t } = useTranslation();
  const { nowPlaying, loading, deviceOffline } = useNowPlaying(device.device_id);
  const offline = deviceOffline || nowPlaying?.online === false;
  const checkId = useId();
  const badgesId = `${checkId}-badges`;
  const inOtherZone = inZone && !isSelected && !inEditZone;
  const showSlave = isSelected && !isMaster;
  const blocked = inOtherZone || inPair;
  const setMasterLabel = t("multiroom.setMasterNamed", { name: device.name });
  const hasBadges = offline || stale || isMaster || showSlave || inOtherZone || inPair;

  return (
    <div
      className={`mr-dev${isSelected ? " mr-dev--selected" : ""}${blocked ? " mr-dev--zone" : ""}${stale ? " mr-dev--stale" : ""}`}
    >
      <input
        id={checkId}
        className="ui-check mr-dev-check"
        type="checkbox"
        checked={isSelected}
        onChange={onToggle}
        disabled={blocked}
        aria-describedby={hasBadges ? badgesId : undefined}
      />
      <div className="mr-dev-main">
        <label className="mr-dev-name" htmlFor={checkId}>
          {device.name}
        </label>
        <span className="mr-dev-model">{device.model}</span>
        {hasBadges && (
          <div className="mr-dev-badges" id={badgesId}>
            {offline && (
              <span className="ui-badge ui-badge--warning ui-badge--small">
                <span className="ui-badge-icon" aria-hidden="true">
                  {Icon.WifiOff(14)}
                </span>
                {t("stereo.offline")}
              </span>
            )}
            {stale && !offline && (
              <span
                className="ui-badge ui-badge--warning ui-badge--small"
                title={t("errors.offlineTitle")}
              >
                <span className="ui-badge-icon" aria-hidden="true">
                  {Icon.Alert(14)}
                </span>
                {t("multiroom.staleBadge")}
              </span>
            )}
            {isMaster && (
              <span className="ui-badge ui-badge--info ui-badge--small">
                <span className="ui-badge-icon mr-fill" aria-hidden="true">
                  {Icon.Star(14)}
                </span>
                {t("multiroom.masterBadge")}
              </span>
            )}
            {showSlave && (
              <span className="ui-badge ui-badge--small">
                <span className="ui-badge-icon" aria-hidden="true">
                  {Icon.Speaker(14)}
                </span>
                {t("multiroom.slaveBadge")}
              </span>
            )}
            {inOtherZone && (
              <span className="ui-badge ui-badge--small">
                <span className="ui-badge-icon" aria-hidden="true">
                  {Icon.Link(14)}
                </span>
                {t("multiroom.inZone")}
              </span>
            )}
            {inPair && (
              <span className="ui-badge ui-badge--small">
                <span className="ui-badge-icon" aria-hidden="true">
                  {Icon.Speaker(14)}
                </span>
                {t("stereo.inPair")}
              </span>
            )}
          </div>
        )}
        <DeviceNowPlaying
          nowPlaying={nowPlaying}
          loading={loading}
          presetName={
            // shortcut: reads the prefetched presets cache; until it is filled the slot number shows
            getCachedDeviceData(device.device_id)?.presets?.[nowPlaying?.preset_number ?? 0]
              ?.station_name
          }
        />
      </div>
      {showSlave && (
        <button
          type="button"
          className="btn btn-ghost btn-icon mr-star"
          onClick={() => {
            // The star goes away on the new master: hand the focus to its checkbox
            document.getElementById(checkId)?.focus();
            onSetMaster(device.device_id);
          }}
          title={setMasterLabel}
          aria-label={setMasterLabel}
        >
          {Icon.Star(20)}
        </button>
      )}
    </div>
  );
}

// ---- Zone card ----

interface ZoneCardProps {
  zone: ZoneInfo;
  name: string;
  /** the name without a rename; an emptied field goes back to it */
  defaultName: string;
  memberName: (member: ZoneMemberInfo) => string;
  onRename: (name: string) => void;
  onEdit: (trigger: HTMLElement) => void;
  onDissolve: () => void;
  /** some zone action runs: the buttons do nothing until it is done */
  locked: boolean;
  dissolving: boolean;
}

function ZoneCard({
  zone,
  name,
  defaultName,
  memberName,
  onRename,
  onEdit,
  onDissolve,
  locked,
  dissolving,
}: Readonly<ZoneCardProps>) {
  const { t } = useTranslation();
  const cardRef = useRef<HTMLDivElement>(null);
  useFocusOnRemoval(cardRef, TITLE_ID);
  const lockedProps = locked ? { "aria-disabled": true } : {};

  return (
    <div className="ui-card zn" ref={cardRef}>
      <div className="zn-head">
        <span className="zn-icon" aria-hidden="true">
          {Icon.Music(22)}
        </span>
        <InlineRename
          name={name}
          onSave={async (newName) => {
            onRename(newName);
            return { name: newName || defaultName };
          }}
          emptyName={defaultName}
          maxLength={ZONE_NAME_MAX}
          label={t("multiroom.zoneNameEdit")}
          hint={t("multiroom.clickToEdit")}
          headingLevel={3}
        />
      </div>

      <ZoneNowPlaying masterId={zone.master_id} />

      <ul className="zn-members">
        {zone.members.map((member) => {
          const isMaster = member.role === "master";
          return (
            <li key={member.device_id} className={`zn-member zn-member--${member.role}`}>
              <div className="zn-member-head">
                <span className={`ui-badge ui-badge--small${isMaster ? " ui-badge--info" : ""}`}>
                  <span className={`ui-badge-icon${isMaster ? " mr-fill" : ""}`} aria-hidden="true">
                    {isMaster ? Icon.Star(14) : Icon.Speaker(14)}
                  </span>
                  {isMaster ? t("multiroom.masterBadge") : t("multiroom.slaveBadge")}
                </span>
                <span className="zn-member-name">{memberName(member)}</span>
              </div>
              <ZoneMemberVolume deviceId={member.device_id} name={memberName(member)} />
            </li>
          );
        })}
      </ul>

      <div className="zn-actions">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={(e) => {
            if (!locked) onEdit(e.currentTarget);
          }}
          aria-label={t("multiroom.editZoneNamed", { name })}
          {...lockedProps}
        >
          {Icon.Pencil(18)}
          <span>{t("multiroom.editZone")}</span>
        </button>
        <button
          type="button"
          className="btn btn-danger-outline"
          onClick={() => {
            if (!locked) onDissolve();
          }}
          aria-label={dissolving ? undefined : t("multiroom.dissolveNamed", { name })}
          {...lockedProps}
          {...busyProps(dissolving)}
        >
          {dissolving ? <span className="spinner-small" aria-hidden="true" /> : Icon.Unlink(18)}
          <span>{t(dissolving ? "multiroom.dissolving" : "multiroom.dissolve")}</span>
        </button>
      </div>
    </div>
  );
}

// ---- Selection bar ----

/** The bar is pinned only while it leaves most of the page free (low windows, very large text). */
const PINNED_MAX_SHARE = 1 / 3;

interface SelectionBarProps {
  count: number;
  editing: boolean;
  busy: boolean;
  onSubmit: () => void;
  onCancel: () => void;
}

function SelectionBar({ count, editing, busy, onSubmit, onCancel }: Readonly<SelectionBarProps>) {
  const { t } = useTranslation();
  const barRef = useRef<HTMLDivElement>(null);
  const [pinned, setPinned] = useState(true);
  useFocusOnRemoval(barRef, SELECT_TITLE_ID);

  // The page keeps the height of the pinned bar free when it scrolls to a focused control
  useLayoutEffect(() => {
    const bar = barRef.current;
    const page = bar?.closest<HTMLElement>(".app-main");
    if (!bar || !page) return;
    const measure = () => {
      const fits = bar.offsetHeight <= page.clientHeight * PINNED_MAX_SHARE;
      setPinned(fits);
      page.style.scrollPaddingBottom = fits ? `${bar.offsetHeight + 16}px` : "";
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    observer.observe(page);
    return () => {
      observer.disconnect();
      page.style.scrollPaddingBottom = "";
    };
  }, []);

  let label = t(editing ? "multiroom.updateZone" : "multiroom.createZone");
  if (busy) label = t(editing ? "multiroom.updating" : "multiroom.creating");

  return (
    <div className={`mr-bar${pinned ? " mr-bar--pinned" : ""}`} ref={barRef}>
      <output className="mr-bar-count">
        {count < 2
          ? t("multiroom.selectedCountMin", { count })
          : t("multiroom.selectedCount", { count })}
      </output>
      <div className="mr-bar-actions">
        {editing && (
          <button
            type="button"
            className="btn btn-secondary"
            aria-disabled={busy || undefined}
            onClick={() => {
              if (!busy) onCancel();
            }}
          >
            {t("multiroom.cancel")}
          </button>
        )}
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            if (!busy) onSubmit();
          }}
          disabled={count < 2}
          {...busyProps(busy)}
        >
          {busy ? <span className="ui-spin">{Icon.Loader(18)}</span> : Icon.Plus(18)}
          <span>{label}</span>
        </button>
      </div>
    </div>
  );
}

export default function MultiRoom({ devices = [], onDevicesStale }: Readonly<MultiRoomProps>) {
  const { t } = useTranslation();
  const [dissolving, setDissolving] = useState<{ masterId: string; name: string } | null>(null);
  const {
    zones,
    isLoading,
    error,
    refetch,
    selectedDevices,
    editingZone,
    updating,
    operationLoading,
    handleDeviceToggle,
    handleSetMaster,
    dissolvingZone,
    handleCreateZone,
    handleDissolveZone,
    handleEditZone,
    cancelEdit,
    getZoneName,
    setZoneName,
  } = useZoneBuilder();

  // "Edit" works on the speaker selection further down: go there, and back to the button on Cancel
  const editTriggerRef = useRef<HTMLElement>(null);
  const editingId = editingZone?.master_id;
  useEffect(() => {
    if (!editingId) return;
    const title = document.getElementById(SELECT_TITLE_ID);
    title?.scrollIntoView?.({ block: "start" });
    title?.focus({ preventScroll: true });
  }, [editingId]);
  const handleCancelEdit = () => {
    editTriggerRef.current?.focus();
    cancelEdit();
  };

  const getDeviceById = (deviceId: string): Device | undefined => {
    return devices.find((d) => d.device_id === deviceId);
  };

  const isDeviceInZone = (deviceId: string): boolean => {
    return zones.some((zone) => zone.members.some((m) => m.device_id === deviceId));
  };

  /** Returns true if device was not seen in the last 24 hours */
  const isDeviceStale = (device: Device): boolean => {
    if (!device.last_seen) return false;
    const lastSeen = new Date(device.last_seen).getTime();
    return Date.now() - lastSeen > 24 * 60 * 60 * 1000;
  };

  const getMasterName = (zone: ZoneInfo): string => {
    const master = zone.members.find((m) => m.role === "master");
    return master?.name || getDeviceById(zone.master_id)?.name || t("multiroom.unknownDevice");
  };

  const getDefaultZoneName = (zone: ZoneInfo): string =>
    t("multiroom.defaultZoneName", { name: getMasterName(zone) });

  const memberName = (member: ZoneMemberInfo): string =>
    member.name || getDeviceById(member.device_id)?.name || t("multiroom.unknownDevice");

  const title = (
    <h1 id={TITLE_ID} className="ui-h1" tabIndex={-1}>
      {t("multiroom.pageTitle")}
    </h1>
  );

  // ---- Loading State ----
  if (isLoading && zones.length === 0) {
    return (
      <div className="mr">
        {title}
        <Loading label={t("multiroom.loadingZones")} variant="page" />
      </div>
    );
  }

  // ---- Error State ----
  if (error && zones.length === 0) {
    return (
      <div className="mr">
        {title}
        <LoadError message={t("multiroom.errorLoading")} onRetry={() => void refetch()} />
      </div>
    );
  }

  return (
    <div className="mr">
      {title}

      {error && (
        <LoadError
          variant="inline"
          message={t("multiroom.refreshFailed")}
          onRetry={() => void refetch()}
        />
      )}

      {/* Active Zones */}
      {zones.length > 0 && (
        <section className="mr-section" aria-labelledby="mr-zones-title">
          <h2 id="mr-zones-title" className="ui-h2">
            {t("multiroom.activeZones")}
          </h2>
          <div className="mr-zones">
            {zones.map((zone) => {
              const defaultName = getDefaultZoneName(zone);
              const zoneName = getZoneName(zone.master_id, defaultName);
              return (
                <ZoneCard
                  key={zone.master_id}
                  zone={zone}
                  name={zoneName}
                  defaultName={defaultName}
                  memberName={memberName}
                  onRename={(name) => setZoneName(zone.master_id, name)}
                  onEdit={(trigger) => {
                    editTriggerRef.current = trigger;
                    handleEditZone(zone);
                  }}
                  onDissolve={() => setDissolving({ masterId: zone.master_id, name: zoneName })}
                  locked={operationLoading}
                  dissolving={dissolvingZone === zone.master_id}
                />
              );
            })}
          </div>
        </section>
      )}

      {/* Empty State */}
      {zones.length === 0 && (
        <EmptyNotice icon={Icon.Speaker(32)} text={t("multiroom.noActiveZones")} />
      )}

      {/* Device Selection */}
      <section className="mr-section" aria-labelledby={SELECT_TITLE_ID}>
        <h2 id={SELECT_TITLE_ID} className="ui-h2 mr-select-title" tabIndex={-1}>
          {editingZone
            ? t("multiroom.editTitle", {
                name: getZoneName(editingZone.master_id, getDefaultZoneName(editingZone)),
              })
            : t("multiroom.newTitle")}
        </h2>

        <fieldset className="mr-grid" aria-labelledby={SELECT_TITLE_ID}>
          {devices.map((device) => {
            const inZone = isDeviceInZone(device.device_id);
            const isSelected = selectedDevices.includes(device.device_id);
            const isMaster = selectedDevices[0] === device.device_id;
            const inEditZone =
              editingZone?.members.some((m) => m.device_id === device.device_id) ?? false;
            const stale = isDeviceStale(device);

            return (
              <DeviceCard
                key={device.device_id}
                device={device}
                isSelected={isSelected}
                isMaster={isMaster}
                inZone={inZone}
                inEditZone={inEditZone}
                inPair={device.stereo_pair_id != null}
                stale={stale}
                onToggle={() => handleDeviceToggle(device.device_id)}
                onSetMaster={handleSetMaster}
              />
            );
          })}
        </fieldset>

        {selectedDevices.length > 0 && (
          <SelectionBar
            count={selectedDevices.length}
            editing={editingZone !== null}
            busy={updating}
            onSubmit={() => void handleCreateZone()}
            onCancel={handleCancelEdit}
          />
        )}
      </section>

      {/* Stereo pairs */}
      <StereoPairSection devices={devices} onPairsChanged={onDevicesStale} />

      {/* Info Box */}
      <div className="wz-status mr-info">
        <span className="wz-icon" aria-hidden="true">
          {Icon.Info(24)}
        </span>
        <div className="wz-status-body">
          <h2 className="mr-info-title">{t("multiroom.infoTitle")}</h2>
          <ul className="mr-info-list">
            <li>{t("multiroom.infoItem1")}</li>
            <li>{t("multiroom.infoItem2")}</li>
            <li>{t("multiroom.infoItem3")}</li>
            <li>{t("multiroom.infoItem4")}</li>
            <li>{t("multiroom.infoItem5")}</li>
          </ul>
        </div>
      </div>

      {/* Confirm Dissolve Dialog */}
      <ConfirmDialog
        open={dissolving !== null}
        title={t("multiroom.confirmDissolveTitle")}
        message={t("multiroom.confirmDissolveMessage", { name: dissolving?.name })}
        confirmLabel={t("multiroom.dissolve")}
        cancelLabel={t("multiroom.cancel")}
        destructive
        onConfirm={() => {
          const masterId = dissolving?.masterId;
          setDissolving(null);
          if (masterId) void handleDissolveZone(masterId);
        }}
        onCancel={() => setDissolving(null)}
      />
    </div>
  );
}
