import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router";
import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { Device } from "../components/DeviceSwiper";
import { useZoneBuilder } from "../hooks/useZoneBuilder";
import { useVolume } from "../hooks/useVolume";
import { useNowPlaying } from "../hooks/useNowPlaying";
import type { ZoneInfo } from "../api/zones";
import VolumeSlider from "../components/VolumeSlider";
import NowPlaying from "../components/NowPlaying";
import ConfirmDialog from "../components/ConfirmDialog";
import InlineRename from "../components/InlineRename";
import { DeviceNowPlaying } from "../components/DeviceNowPlaying";
import { getCachedDeviceData } from "../utils/deviceDataCache";
import StereoPairSection from "../components/StereoPairSection";
import { Icon } from "../components/Icon";
import "./MultiRoom.css";
import { useToast } from "../contexts/ToastContext";

interface MultiRoomProps {
  readonly devices?: Device[];
  /** The stereo pairs changed: the device list (pair flags) is outdated */
  readonly onDevicesStale?: () => void;
}

// ---- Zone Volume per Member ----

function ZoneMemberVolume({
  deviceId,
  deviceName,
}: Readonly<{ deviceId: string; deviceName: string }>) {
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
        deviceName={deviceName}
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
// The button disappears once its card is master: focus then moves to the card's checkbox (named after the
// device, described by the new "Master" badge) instead of falling back to the page.

interface DeviceCardProps {
  device: Device;
  index: number;
  isSelected: boolean;
  isMaster: boolean;
  inZone: boolean;
  inEditZone: boolean;
  inPair: boolean;
  stale: boolean;
  /** editing a zone: the master stays fixed, so no "make master" and the master cannot be deselected */
  masterFixed: boolean;
  onToggle: () => void;
  onSetMaster: (deviceId: string) => void;
}

function DeviceCard({
  device,
  index,
  isSelected,
  isMaster,
  inZone,
  inEditZone,
  inPair,
  stale,
  masterFixed,
  onToggle,
  onSetMaster,
}: Readonly<DeviceCardProps>) {
  const { t } = useTranslation();
  const { nowPlaying, loading } = useNowPlaying(device.device_id);
  const checkId = useId();
  const checkRef = useRef<HTMLInputElement>(null);
  const badgesId = `${checkId}-badges`;
  const inOtherZone = inZone && !isSelected && !inEditZone;
  const showSlave = isSelected && !isMaster;
  const blocked = inOtherZone || inPair || (masterFixed && isMaster);
  const hasBadges = stale || isMaster || showSlave || inOtherZone || inPair;

  return (
    <motion.div
      className={`mr-dev${isSelected ? " mr-dev--selected" : ""}${blocked && !isMaster ? " mr-dev--zone" : ""}${stale ? " mr-dev--stale" : ""}`}
      initial={false}
      animate={{ y: 0 }}
      transition={{ delay: Math.min(index, 6) * 0.05 }}
    >
      <input
        ref={checkRef}
        id={checkId}
        className="mr-dev-check"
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
            {stale && (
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
                {t("stereo.inPair", "In einem Stereopaar")}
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
      {showSlave && !masterFixed && (
        <button
          type="button"
          className="btn btn-ghost btn-icon mr-star"
          onClick={() => {
            onSetMaster(device.device_id);
            checkRef.current?.focus();
          }}
          title={t("multiroom.setMaster")}
          aria-label={t("multiroom.setMasterFor", {
            name: device.name,
            defaultValue: "{{name}} als Hauptlautsprecher festlegen",
          })}
        >
          {Icon.Star(20)}
        </button>
      )}
    </motion.div>
  );
}

export default function MultiRoom({ devices = [], onDevicesStale }: Readonly<MultiRoomProps>) {
  const { t } = useTranslation();
  const [dissolving, setDissolving] = useState<{ masterId: string; name: string } | null>(null);
  // Master changes (explicit, or implicit when the master is deselected) and an update without changes are
  // announced in a live region that is mounted empty with the page.
  const [masterAnnouncement, setMasterAnnouncement] = useState("");
  // Focus target once the next render has the element: after Edit, Cancel and a finished create/update the
  // control that had focus is gone or no longer relevant.
  const [pendingFocus, setPendingFocus] = useState<string | null>(null);
  const builderHeadingRef = useRef<HTMLHeadingElement>(null);
  const {
    zones,
    isLoading,
    error,
    refetch,
    selectedDevices,
    editingZone,
    editMasterId,
    operationLoading,
    handleDeviceToggle,
    handleSetMaster,
    handleCreateZone: createZoneAction,
    handleDissolveZone: dissolveZoneAction,
    handleEditZone,
    cancelEdit,
    getZoneName,
    setZoneName,
  } = useZoneBuilder({
    zoneCreated: t("multiroom.zoneCreated"),
    zoneUpdated: t("multiroom.zoneUpdated"),
    zoneCreateFailed: t("multiroom.zoneCreateFailed"),
    zoneUpdateFailed: t("multiroom.zoneUpdateFailed"),
    zoneDissolved: t("multiroom.zoneDissolved"),
    zoneDissolveFailed: t("multiroom.zoneDissolveFailed"),
  });

  useEffect(() => {
    if (!pendingFocus) return;
    const target =
      pendingFocus === "builder"
        ? builderHeadingRef.current
        : document.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(pendingFocus)}"]`);
    // the edited zone may be gone (dissolved elsewhere): fall back to the builder heading
    (target ?? builderHeadingRef.current)?.focus();
    if (pendingFocus === "builder") {
      builderHeadingRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    }
    setPendingFocus(null);
  }, [pendingFocus]);

  const handleCreateZone = async () => {
    if (operationLoading) return;
    const editedMasterId = editMasterId;
    const outcome = await createZoneAction();
    if (outcome === "unchanged") setMasterAnnouncement(t("multiroom.zoneUnchanged"));
    if (outcome === "updated" || outcome === "unchanged") {
      setPendingFocus(`edit-${editedMasterId}`);
    } else if (outcome === "created") {
      setPendingFocus("zones-heading");
    }
  };

  const startEdit = (zone: ZoneInfo) => {
    setMasterAnnouncement("");
    handleEditZone(zone);
    setPendingFocus("builder");
  };

  const stopEdit = () => {
    const editedMasterId = editMasterId;
    cancelEdit();
    setPendingFocus(`edit-${editedMasterId}`);
  };
  const handleDissolveZone = (masterId: string) => dissolveZoneAction(masterId);

  const getDeviceById = (deviceId: string): Device | undefined => {
    return devices.find((d) => d.device_id === deviceId);
  };

  const deviceName = (deviceId: string): string =>
    getDeviceById(deviceId)?.name || t("multiroom.unknownDevice");

  const toggleDevice = (deviceId: string) => {
    if (deviceId === editMasterId) return;
    const [master, nextMaster] = selectedDevices;
    // Deselecting the master promotes the next selected device: say so instead of changing it silently
    if (!editMasterId && deviceId === master && nextMaster !== undefined) {
      setMasterAnnouncement(
        t("multiroom.masterPromoted", {
          removed: deviceName(deviceId),
          name: deviceName(nextMaster),
          defaultValue: "{{removed}} abgewählt. {{name}} ist jetzt der Hauptlautsprecher",
        })
      );
    } else {
      setMasterAnnouncement("");
    }
    handleDeviceToggle(deviceId);
  };

  const setMaster = (deviceId: string) => {
    setMasterAnnouncement(
      t("multiroom.masterNow", {
        name: deviceName(deviceId),
        defaultValue: "{{name}} ist jetzt der Hauptlautsprecher",
      })
    );
    handleSetMaster(deviceId);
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

  let zoneActionLabel = t("multiroom.createZone");
  if (operationLoading)
    zoneActionLabel = editingZone ? t("multiroom.saving") : t("multiroom.creating");
  else if (editingZone) zoneActionLabel = t("multiroom.updateZone");

  const zonesLoading = isLoading && zones.length === 0;
  const zonesFailed = !!error && zones.length === 0 && !zonesLoading;
  const editMasterName = editMasterId ? deviceName(editMasterId) : "";

  return (
    <div className="mr">
      <h1 className="ui-h1">{t("multiroom.pageTitle")}</h1>

      {/* Zone list states: scoped to the list, the builder and the stereo pairs below stay usable */}
      {zonesLoading && (
        <>
          <output className="ui-card mr-loading">
            <span className="wz-spinner" aria-hidden="true" />
            <span>{t("multiroom.loadingZones")}</span>
          </output>
          <div className="ui-card zn zn--skeleton" aria-hidden="true">
            <div className="zn-head">
              <span className="ui-skeleton zn-sk-icon" />
              <span className="ui-skeleton zn-sk-line" />
            </div>
            <span className="ui-skeleton zn-sk-block" />
          </div>
        </>
      )}

      {zonesFailed && (
        <div className="wz-status wz-status--error" role="alert">
          <span className="wz-icon" aria-hidden="true">
            {Icon.CircleX(24)}
          </span>
          <div className="wz-status-body">
            <h2 className="wz-status-title">{t("multiroom.zonesLoadFailed")}</h2>
            <p>{error}</p>
            <p>{t("multiroom.zonesLoadFailedHint")}</p>
            <button type="button" className="btn btn-outline" onClick={() => void refetch()}>
              {t("common.retry")}
            </button>
          </div>
        </div>
      )}

      {/* A failed refresh keeps the last loaded zones: say that they may be outdated */}
      {error && zones.length > 0 && (
        <div className="wz-status wz-status--warning mr-partial" role="alert">
          <span className="wz-icon" aria-hidden="true">
            {Icon.Alert(24)}
          </span>
          <div className="wz-status-body">
            <p>{t("multiroom.refreshFailed")}</p>
            <button type="button" className="btn btn-outline" onClick={() => void refetch()}>
              {t("common.retry")}
            </button>
          </div>
        </div>
      )}

      {/* Active Zones */}
      {zones.length > 0 && (
        <motion.section
          className="mr-section"
          aria-labelledby="mr-zones-title"
          initial={false}
          animate={{ y: 0 }}
        >
          <h2 id="mr-zones-title" className="ui-h2" tabIndex={-1} data-focus-key="zones-heading">
            {t("multiroom.activeZones")}
          </h2>
          <div className="mr-zones">
            {zones.map((zone) => {
              const zoneName = getZoneName(zone.master_id, getDefaultZoneName(zone));
              const beingEdited = editingZone?.master_id === zone.master_id;

              return (
                <motion.div
                  key={zone.master_id}
                  className={`ui-card zn${beingEdited ? " zn--editing" : ""}`}
                  initial={false}
                  animate={{ scale: 1 }}
                  transition={{ duration: 0.2 }}
                >
                  <div className="zn-head">
                    <span className="zn-icon" aria-hidden="true">
                      {Icon.Music(22)}
                    </span>
                    <InlineRename
                      name={zoneName}
                      inputLabel={t("multiroom.zoneNameEdit")}
                      maxLength={30}
                      onSave={(name) => setZoneName(zone.master_id, name)}
                    />
                    {beingEdited && (
                      <span className="ui-badge ui-badge--info ui-badge--small">
                        <span className="ui-badge-icon" aria-hidden="true">
                          {Icon.Pencil(14)}
                        </span>
                        {t("multiroom.editingBadge")}
                      </span>
                    )}
                  </div>

                  {/* Now Playing (STORY-1012) */}
                  <ZoneNowPlaying masterId={zone.master_id} />

                  {/* Zone Members with Volume (STORY-1007) */}
                  <div className="zn-members">
                    {zone.members.map((member) => {
                      const memberName =
                        member.name ||
                        getDeviceById(member.device_id)?.name ||
                        t("multiroom.unknownDevice");
                      return (
                        <div
                          key={member.device_id}
                          className={`zn-member zn-member--${member.role}`}
                        >
                          <div className="zn-member-head">
                            <span
                              className={`ui-badge ui-badge--small${member.role === "master" ? " ui-badge--info" : ""}`}
                            >
                              <span
                                className={`ui-badge-icon${member.role === "master" ? " mr-fill" : ""}`}
                                aria-hidden="true"
                              >
                                {member.role === "master" ? Icon.Star(14) : Icon.Speaker(14)}
                              </span>
                              {member.role === "master"
                                ? t("multiroom.masterBadge")
                                : t("multiroom.slaveBadge")}
                            </span>
                            <span className="zn-member-name">{memberName}</span>
                          </div>
                          <ZoneMemberVolume deviceId={member.device_id} deviceName={memberName} />
                        </div>
                      );
                    })}
                  </div>

                  {/* Zone Actions */}
                  <div className="zn-actions">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => startEdit(zone)}
                      disabled={operationLoading}
                      data-focus-key={`edit-${zone.master_id}`}
                    >
                      {Icon.Pencil(18)}
                      <span>{t("multiroom.editZone")}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger-outline"
                      onClick={() => setDissolving({ masterId: zone.master_id, name: zoneName })}
                      disabled={operationLoading}
                    >
                      {Icon.Unlink(18)}
                      <span>{t("multiroom.dissolve")}</span>
                    </button>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </motion.section>
      )}

      {/* Empty State */}
      {zones.length === 0 && !zonesLoading && !zonesFailed && (
        <motion.div className="wz-status mr-info" initial={false} animate={{ y: 0 }}>
          <span className="wz-icon" aria-hidden="true">
            {Icon.Info(24)}
          </span>
          <div className="wz-status-body">
            <h2 className="mr-info-title">{t("multiroom.noActiveZones")}</h2>
            <p>{t("multiroom.noActiveZonesHint")}</p>
          </div>
        </motion.div>
      )}

      {/* Device Selection */}
      <motion.section
        className="mr-section"
        aria-labelledby="mr-select-title"
        initial={false}
        animate={{ y: 0 }}
        transition={{ delay: 0.2 }}
      >
        <h2 id="mr-select-title" className="ui-h2" ref={builderHeadingRef} tabIndex={-1}>
          {editingZone
            ? t("multiroom.editTitle", {
                name: getZoneName(editingZone.master_id, getDefaultZoneName(editingZone)),
              })
            : t("multiroom.newTitle")}
        </h2>

        {editingZone && (
          <p className="mr-edit-note">{t("multiroom.editMasterFixed", { name: editMasterName })}</p>
        )}

        {devices.length < 2 ? (
          <div className="wz-status mr-info" data-testid="mr-too-few-devices">
            <span className="wz-icon" aria-hidden="true">
              {Icon.Info(24)}
            </span>
            <div className="wz-status-body">
              <h3 className="mr-info-title">{t("multiroom.notEnoughDevicesTitle")}</h3>
              <p>{t("multiroom.notEnoughDevicesText", { count: devices.length })}</p>
              <Link className="btn btn-secondary" to="/settings">
                {Icon.Search(18)}
                <span>{t("multiroom.searchDevices")}</span>
              </Link>
            </div>
          </div>
        ) : (
          <fieldset className="mr-grid" aria-labelledby="mr-select-title">
            {devices.map((device, index) => {
              const inZone = isDeviceInZone(device.device_id);
              const isSelected = selectedDevices.includes(device.device_id);
              const isMaster = editMasterId
                ? editMasterId === device.device_id
                : selectedDevices[0] === device.device_id;
              const inEditZone =
                editingZone?.members.some((m) => m.device_id === device.device_id) ?? false;
              const stale = isDeviceStale(device);

              return (
                <DeviceCard
                  key={device.device_id}
                  device={device}
                  index={index}
                  isSelected={isSelected}
                  isMaster={isMaster}
                  inZone={inZone}
                  inEditZone={inEditZone}
                  inPair={device.stereo_pair_id != null}
                  stale={stale}
                  masterFixed={editMasterId !== null}
                  onToggle={() => toggleDevice(device.device_id)}
                  onSetMaster={setMaster}
                />
              );
            })}
          </fieldset>
        )}
        <output className="visually-hidden" data-testid="mr-master-status">
          {masterAnnouncement}
        </output>

        {selectedDevices.length > 0 && (
          <motion.div className="mr-bar" initial={false} animate={{ y: 0 }}>
            <output className="mr-bar-count">
              {selectedDevices.length < 2
                ? t("multiroom.selectedDevicesMin", { count: selectedDevices.length })
                : t("multiroom.selectedDevices", { count: selectedDevices.length })}
            </output>
            <div className="mr-bar-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleCreateZone()}
                disabled={selectedDevices.length < 2}
                // busy: keeps its focus, further clicks are ignored in the handler
                aria-disabled={operationLoading || undefined}
                aria-busy={operationLoading || undefined}
              >
                {operationLoading ? (
                  <span className="ui-spin">{Icon.Loader(18)}</span>
                ) : (
                  Icon.Plus(18)
                )}
                <span>{zoneActionLabel}</span>
              </button>
              {editingZone && (
                <button type="button" className="btn btn-secondary" onClick={stopEdit}>
                  {t("multiroom.cancel")}
                </button>
              )}
            </div>
          </motion.div>
        )}
      </motion.section>

      {/* Stereo pairs */}
      <StereoPairSection devices={devices} onPairsChanged={onDevicesStale} />

      {/* Info Box */}
      <motion.div
        className="wz-status mr-info"
        initial={false}
        animate={{ y: 0 }}
        transition={{ delay: 0.4 }}
      >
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
      </motion.div>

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
