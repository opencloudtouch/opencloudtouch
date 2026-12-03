import { useTranslation } from "react-i18next";
import { Alert } from "../ui";

interface DeviceOfflineBannerProps {
  deviceName?: string;
}

export default function DeviceOfflineBanner({ deviceName }: Readonly<DeviceOfflineBannerProps>) {
  const { t } = useTranslation();
  return (
    // the wrapper keeps the assertive role the offline notice always had (the Alert itself is a polite status for warnings)
    <div role="alert" data-testid="device-offline-banner">
      <Alert variant="warning" emphasis="calm" title={t("errors.offlineTitle")}>
        {deviceName
          ? t("errors.offlineDetail", { name: deviceName })
          : t("errors.offlineDetailNoName")}
      </Alert>
    </div>
  );
}
