/**
 * StatusBadge Component
 * Shows device setup status as a visual badge (look: .ui-badge in ui-base.css, so no own CSS file)
 */

import { SetupStatus } from "../api/setup";
import { useTranslation } from "react-i18next";
import { SETUP_STATUS_APPEARANCE } from "./statusVocabulary";

interface StatusBadgeProps {
  status: SetupStatus;
  size?: "small" | "medium" | "large";
  showLabel?: boolean;
}

const ICON_SIZE = { small: 14, medium: 16, large: 20 } as const;

export default function StatusBadge({
  status,
  size = "medium",
  showLabel = false,
}: Readonly<StatusBadgeProps>) {
  const { t } = useTranslation();
  const config = SETUP_STATUS_APPEARANCE[status];
  const label = t(config.labelKey);

  return (
    <div
      className={`ui-badge ui-badge--${config.variant} ui-badge--${size}${showLabel ? "" : " ui-badge--icon"}`}
    >
      {showLabel ? (
        <>
          <span className="ui-badge-icon" aria-hidden="true">
            {config.icon(ICON_SIZE[size])}
          </span>
          <span>{label}</span>
        </>
      ) : (
        <span className="ui-badge-icon" role="img" aria-label={label}>
          {config.icon(ICON_SIZE[size])}
        </span>
      )}
    </div>
  );
}
