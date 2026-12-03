import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Device } from "../components/DeviceSwiper";
import { useZoneBuilder } from "../hooks/useZoneBuilder";
import { useVolume } from "../hooks/useVolume";
import { useNowPlaying } from "../hooks/useNowPlaying";
import type { ZoneInfo } from "../api/zones";
import VolumeSlider from "../components/VolumeSlider";
import ConfirmDialog from "../components/ConfirmDialog";
import { DeviceNowPlaying } from "../components/DeviceNowPlaying";
import StereoPairSection from "../components/StereoPairSection";
import {
  Alert,
  Avatar,
  Badge,
  Button,
  DeviceCard,
  InlineEdit,
  NowPlaying,
  type NowPlayingState,
  Page,
  SelectableCard,
  StateBox,
} from "../ui";
import { Icon } from "../components/Icon";
import "./MultiRoom.css";
import { useToast } from "../contexts/ToastContext";

interface MultiRoomProps {
  readonly devices?: Device[];
  /** The stereo pairs changed: the device list (pair flags) is outdated */
  readonly onDevicesStale?: () => void;
}

// ---- Zone Volume per Member ----

function ZoneMemberVolume({ deviceId }: Readonly<{ deviceId: string }>) {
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
      <NowPlaying
        compact
        state="standby"
        art={{ icon: Icon.Power(18) }}
        line={t("multiroom.standby")}
      />
    );
  }
  let state: NowPlayingState = "playing";
  if (nowPlaying.state === "PAUSE_STATE") state = "paused";
  else if (nowPlaying.state === "BUFFERING_STATE") state = "buffering";
  const name = nowPlaying.station_name || nowPlaying.track || "?";
  return (
    <NowPlaying
      compact
      state={state}
      art={{ src: nowPlaying.artwork_url ?? undefined, name }}
      title={nowPlaying.track || nowPlaying.station_name || undefined}
      artist={nowPlaying.artist ?? undefined}
    />
  );
}

// ---- Selectable device card ----
// A SelectableCard (native checkbox in a label that covers the card). The "make master" button is a sibling of the card,
// positioned over its corner, so it never toggles the checkbox.

interface SelectDeviceCardProps {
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

function SelectDeviceCard({
  device,
  isSelected,
  isMaster,
  inZone,
  inEditZone,
  inPair,
  stale,
  onToggle,
  onSetMaster,
}: Readonly<SelectDeviceCardProps>) {
  const { t } = useTranslation();
  const { nowPlaying, loading } = useNowPlaying(device.device_id);
  const baseId = useId();
  const nameId = `${baseId}-name`;
  const infoId = `${baseId}-info`;
  const inOtherZone = inZone && !isSelected && !inEditZone;
  const showMember = isSelected && !isMaster;
  const blocked = inOtherZone || inPair;
  const hasBadges = stale || isMaster || showMember || inOtherZone || inPair;
  let reason: string | undefined;
  if (inPair) reason = t("multiroom.blockedInPair");
  else if (inOtherZone) reason = t("multiroom.blockedInZone");

  const badges = hasBadges ? (
    <span className="mr-badges" id={infoId}>
      {stale && (
        <span title={t("errors.offlineTitle")}>
          <Badge variant="warning" size="small" icon={Icon.Alert(14)}>
            {t("multiroom.staleBadge")}
          </Badge>
        </span>
      )}
      {isMaster && (
        <Badge variant="info" size="small" icon={Icon.Star(14)}>
          {t("multiroom.masterBadge")}
        </Badge>
      )}
      {showMember && (
        <Badge size="small" icon={Icon.Link(14)}>
          {t("multiroom.slaveBadge")}
        </Badge>
      )}
      {inOtherZone && (
        <Badge size="small" icon={Icon.Link(14)}>
          {t("multiroom.inZone")}
        </Badge>
      )}
      {inPair && (
        <Badge size="small" icon={Icon.Speaker(14)}>
          {t("stereo.inPair")}
        </Badge>
      )}
    </span>
  ) : undefined;

  return (
    <div className="mr-item">
      <SelectableCard
        className={`mr-dev${isSelected ? " mr-dev--selected" : ""}${blocked ? " mr-dev--zone" : ""}${stale ? " mr-dev--stale" : ""}`}
        inputClassName="mr-dev-check"
        checked={isSelected}
        onChange={onToggle}
        disabled={blocked}
        aria-labelledby={nameId}
        aria-describedby={hasBadges ? infoId : undefined}
        label={<span id={nameId}>{device.name}</span>}
        meta={
          <>
            {device.model}
            <DeviceNowPlaying nowPlaying={nowPlaying} loading={loading} />
          </>
        }
        badges={badges}
        reason={reason}
      />
      {showMember && (
        <Button
          variant="ghost"
          iconOnly
          className="mr-star"
          onClick={() => onSetMaster(device.device_id)}
          title={t("multiroom.setMaster")}
          aria-label={t("multiroom.setMaster")}
        >
          {Icon.Star(20)}
        </Button>
      )}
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
    selectedDevices,
    editingZone,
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

  const handleCreateZone = () => createZoneAction();
  const handleDissolveZone = (masterId: string) => dissolveZoneAction(masterId);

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

  const title = t("multiroom.pageTitle");
  const pageProps = { as: "div" as const, id: "mr-page", title };

  // ---- Loading State ----
  if (isLoading && zones.length === 0) {
    return (
      <Page {...pageProps}>
        <StateBox variant="loading" title={t("multiroom.loadingZones")} />
      </Page>
    );
  }

  // ---- Error State ----
  if (error && zones.length === 0) {
    return (
      <Page {...pageProps}>
        <StateBox variant="error" title={t("multiroom.errorLoading")}>
          {error}
        </StateBox>
      </Page>
    );
  }

  return (
    <Page {...pageProps}>
      {/* Active Zones */}
      {zones.length > 0 && (
        <section className="mr-section" aria-labelledby="mr-zones-title">
          <h2 id="mr-zones-title" className="ui-h2">
            {t("multiroom.activeZones")}
          </h2>
          <div className="mr-zones">
            {zones.map((zone) => {
              const zoneName = getZoneName(zone.master_id, getDefaultZoneName(zone));

              return (
                <article key={zone.master_id} className="ui-card zn">
                  <div className="zn-head">
                    <span className="zn-icon" aria-hidden="true">
                      {Icon.Link(20)}
                    </span>
                    <h3 className="zn-title">
                      <InlineEdit
                        value={zoneName}
                        onSave={(name) => {
                          if (name !== zoneName) setZoneName(zone.master_id, name);
                        }}
                        label={t("multiroom.zoneNameEdit")}
                        editHint={t("multiroom.clickToEdit")}
                        saveLabel={t("multiroom.zoneNameSave")}
                        cancelLabel={t("multiroom.cancel")}
                        hint={t("multiroom.zoneNameHint")}
                        saveError={t("multiroom.zoneNameSaveFailed")}
                      />
                    </h3>
                  </div>

                  {/* Now Playing (STORY-1012) */}
                  <ZoneNowPlaying masterId={zone.master_id} />

                  {/* Zone Members with Volume (STORY-1007) */}
                  <ul className="zn-members">
                    {zone.members.map((member) => {
                      const isMaster = member.role === "master";
                      const memberName =
                        member.name ||
                        getDeviceById(member.device_id)?.name ||
                        t("multiroom.unknownDevice");
                      return (
                        <li key={member.device_id}>
                          <DeviceCard
                            variant="list"
                            headingLevel={4}
                            name={memberName}
                            model={getDeviceById(member.device_id)?.model}
                            state="online"
                            zone={isMaster ? "master" : "member"}
                            className={`zn-member zn-member--${member.role}`}
                            avatar={<Avatar size={40} icon={Icon.Speaker(20)} />}
                            badges={
                              isMaster ? (
                                <Badge variant="info" size="small" icon={Icon.Star(14)}>
                                  {t("multiroom.masterBadge")}
                                </Badge>
                              ) : (
                                <Badge size="small" icon={Icon.Link(14)}>
                                  {t("multiroom.slaveBadge")}
                                </Badge>
                              )
                            }
                            body={<ZoneMemberVolume deviceId={member.device_id} />}
                          />
                        </li>
                      );
                    })}
                  </ul>

                  {/* Zone Actions */}
                  <div className="zn-actions">
                    <Button
                      variant="secondary"
                      icon={Icon.Pencil(18)}
                      onClick={() => handleEditZone(zone)}
                      disabled={operationLoading}
                    >
                      {t("multiroom.editZone")}
                    </Button>
                    <Button
                      variant="danger-outline"
                      icon={Icon.Unlink(18)}
                      onClick={() => setDissolving({ masterId: zone.master_id, name: zoneName })}
                      disabled={operationLoading}
                    >
                      {t("multiroom.dissolve")}
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Empty State */}
      {zones.length === 0 && (
        <StateBox
          variant="empty"
          inline
          icon={Icon.Link(32)}
          title={t("multiroom.noActiveZones")}
          className="mr-empty"
        >
          {t("multiroom.noActiveZonesHint")}
        </StateBox>
      )}

      {/* Device Selection */}
      <section className="mr-section" aria-labelledby="mr-select-title">
        <h2 id="mr-select-title" className="ui-h2">
          {editingZone
            ? t("multiroom.editTitle", {
                name: getZoneName(editingZone.master_id, getDefaultZoneName(editingZone)),
              })
            : t("multiroom.newTitle")}
        </h2>

        <fieldset className="mr-grid" aria-labelledby="mr-select-title">
          {devices.map((device) => {
            const inZone = isDeviceInZone(device.device_id);
            const isSelected = selectedDevices.includes(device.device_id);
            const isMaster = selectedDevices[0] === device.device_id;
            const inEditZone =
              editingZone?.members.some((m) => m.device_id === device.device_id) ?? false;
            const stale = isDeviceStale(device);

            return (
              <SelectDeviceCard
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
          <div className="mr-bar">
            <output className="mr-bar-count">
              {selectedDevices.length < 2
                ? t("multiroom.selectedCountMin", { count: selectedDevices.length })
                : t("multiroom.selectedCount", { count: selectedDevices.length })}
            </output>
            <div className="mr-bar-actions">
              <Button
                icon={Icon.Plus(18)}
                onClick={handleCreateZone}
                disabled={selectedDevices.length < 2}
                busy={operationLoading}
              >
                {operationLoading
                  ? t("multiroom.creating")
                  : editingZone
                    ? t("multiroom.updateZone")
                    : t("multiroom.createZone")}
              </Button>
              {editingZone && (
                <Button variant="secondary" onClick={cancelEdit}>
                  {t("multiroom.cancel")}
                </Button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Stereo pairs */}
      <StereoPairSection devices={devices} onPairsChanged={onDevicesStale} />

      {/* Info Box */}
      <Alert
        title={t("multiroom.infoTitle")}
        items={[
          t("multiroom.infoItem1"),
          t("multiroom.infoItem2"),
          t("multiroom.infoItem3"),
          t("multiroom.infoItem4"),
          t("multiroom.infoItem5"),
        ]}
      />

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
          if (masterId) handleDissolveZone(masterId);
        }}
        onCancel={() => setDissolving(null)}
      />
    </Page>
  );
}
