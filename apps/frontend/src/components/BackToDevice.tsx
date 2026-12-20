import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Icon } from "./Icon";
import "./BackToAbout.css";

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
    <Link
      to={`/?device=${encodeURIComponent(deviceId)}`}
      className="pg-back"
      data-test="back-to-device"
    >
      <span aria-hidden="true">{Icon.ArrowLeft(18)}</span>
      <span>{name ? t("deviceMenu.back", { name }) : t("deviceMenu.backUnnamed")}</span>
    </Link>
  );
}
