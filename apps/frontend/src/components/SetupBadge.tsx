/**
 * Setup Badge Component
 *
 * Visual indicator showing device setup status on device cards.
 * Reads setup_status directly from the Device object (persisted in DB).
 * Click navigates to setup wizard for that device.
 *
 * Icon and colour come from the shared status vocabulary (same as StatusBadge), so one icon
 * means one status everywhere; the accessible name adds what a click does.
 */
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { SETUP_STATUS_APPEARANCE, toSetupStatus } from "./statusVocabulary";
import "./SetupBadge.css";

interface SetupBadgeProps {
  deviceId: string;
  setupStatus?: string;
}

export default function SetupBadge({ deviceId, setupStatus }: Readonly<SetupBadgeProps>) {
  const navigate = useNavigate();
  const { t } = useTranslation();

  const handleClick = () => {
    void navigate(`/setup-wizard?deviceId=${deviceId}`);
  };

  const status = toSetupStatus(setupStatus);
  const { icon, variant } = SETUP_STATUS_APPEARANCE[status];
  const title = t(`setupBadge.${status}`);

  return (
    <button
      className={`sb sb--${variant} sb--${status}`}
      onClick={handleClick}
      title={title}
      aria-label={title}
      data-test="setup-button"
    >
      <span className="sb-icon" aria-hidden="true">
        {icon(22)}
      </span>
    </button>
  );
}
