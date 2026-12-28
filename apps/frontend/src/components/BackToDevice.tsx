import { useTranslation } from "react-i18next";
import BackLink from "./BackLink";

/**
 * Back link of the pages opened from a device card's gear menu (settings, restart, setup wizard,
 * diagnostics deep link). Same look as BackToAbout; the target is the device list with this
 * speaker selected (/?device=…), the mechanism the main navigation uses.
 */
export default function BackToDevice({
  deviceId,
  name,
}: Readonly<{ deviceId: string; name?: string | null }>) {
  const { t } = useTranslation();
  return (
    <BackLink
      to={`/?device=${encodeURIComponent(deviceId)}`}
      label={name ? t("deviceMenu.back", { name }) : t("deviceMenu.backUnnamed")}
      dataTest="back-to-device"
    />
  );
}
