import { useTranslation } from "react-i18next";
import { Icon } from "./Icon";
import "./DeviceOfflineBanner.css";

interface DeviceOfflineBannerProps {
  deviceName?: string;
  /**
   * true (default): the banner replaces content after a failed request and is an alert.
   * false: a static notice that stays while the device is shown (the device card); the page announces a
   * device that goes offline while it is shown, so swiping to an offline device does not interrupt.
   */
  announce?: boolean;
}

export default function DeviceOfflineBanner({
  deviceName,
  announce = true,
}: Readonly<DeviceOfflineBannerProps>) {
  const { t } = useTranslation();
  return (
    <div
      className="wz-status wz-status--warning dob"
      role={announce ? "alert" : undefined}
      data-testid="device-offline-banner"
    >
      <span className="wz-icon" aria-hidden="true">
        {Icon.WifiOff(24)}
      </span>
      <div className="wz-status-body">
        <span className="wz-status-title">{t("errors.offlineTitle")}</span>
        <span className="wz-status-text">
          {deviceName
            ? t("errors.offlineDetail", { name: deviceName })
            : t("errors.offlineDetailNoName")}
        </span>
      </div>
    </div>
  );
}
