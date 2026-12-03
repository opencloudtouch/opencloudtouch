import { useTranslation } from "react-i18next";
import type { Device } from "../components/DeviceSwiper";
import DeviceNameEditor from "../components/DeviceNameEditor";
import RemoveDevice from "../components/RemoveDevice";
import { StereoPairBadge } from "../components/StereoPairCard";
import { Badge, Icon } from "../ui";
import { renameStereoPair } from "../api/stereoPairs";

/** Name of the card (inside the card heading): a stereo pair renames the pair, a single device renames itself. */
export function CardName({
  device,
  stereoPairId,
  pairName,
}: Readonly<{ device?: Device; stereoPairId: number | null; pairName: string }>) {
  const { t } = useTranslation();
  if (!device) {
    return <span data-test="device-name">{t("presets.unknownDevice")}</span>;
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

/** Badges under the card head: zone role and stereo pair. Renders nothing when there is none. */
export function CardBadges({
  role,
  isPair,
}: Readonly<{ role: string | null; isPair: boolean }>) {
  const { t } = useTranslation();
  if (!role && !isPair) return null;
  return (
    <div className="ui-dev-badges">
      {role && (
        <span className="lc-zone" data-test="device-zone">
          <Badge variant="info" icon={Icon.Link(14)}>
            {role === "master" ? t("multiroom.masterBadge") : t("multiroom.slaveBadge")}
          </Badge>
        </span>
      )}
      {isPair && <StereoPairBadge />}
    </div>
  );
}

/** For a zone member: the hint that names the master. */
export function ZoneHint({ masterName }: Readonly<{ masterName: string }>) {
  const { t } = useTranslation();
  return (
    <p id="dv-slave-hint" className="ui-dev-reason dv-zone-hint">
      {Icon.Lock(14)}
      <span>{t("device.slaveHint", { master: masterName })}</span>
    </p>
  );
}

/** Stereo pair: the names of both speakers. */
export function StereoMembers({
  deviceName,
  partnerName,
}: Readonly<{ deviceName?: string; partnerName: string }>) {
  const { t } = useTranslation();
  if (!partnerName) return null;
  return (
    <p className="ui-dev-reason sp-partner" data-test="device-stereo-members">
      {t("stereo.pairMembers", "Links: {{left}} · Rechts: {{right}}", {
        left: deviceName,
        right: partnerName,
      })}
    </p>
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
