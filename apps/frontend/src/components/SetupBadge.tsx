/**
 * Setup Badge Component
 *
 * Status of the device setup on the device card, as the badge link of the library device card (`ui-dev-setup`):
 * icon plus visible text, so the state never depends on colour alone. Reads setup_status directly from the Device
 * object (persisted in DB). Activating it opens the setup wizard for that device.
 */
import type { MouseEvent, ReactElement } from "react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { Icon, cx, type BadgeProps } from "../ui";

interface SetupBadgeProps {
  deviceId: string;
  setupStatus?: string;
}

type DisplayStatus =
  | "unknown"
  | "unconfigured"
  | "configured"
  | "pending"
  | "failed"
  | "outdated"
  | "offline";

// Every status has its own icon shape, a visible word and a longer explanation as tooltip.
const STATUS_CONFIG: Record<
  DisplayStatus,
  {
    variant: NonNullable<BadgeProps["variant"]>;
    icon: () => ReactElement;
    labelKey: string;
    titleKey: string;
  }
> = {
  unknown: {
    variant: "neutral",
    icon: () => Icon.CircleHelp(16),
    labelKey: "statusBadge.unknown",
    titleKey: "setupBadge.unknown",
  },
  unconfigured: {
    variant: "warning",
    icon: () => Icon.Settings(16),
    labelKey: "statusBadge.unconfigured",
    titleKey: "setupBadge.unconfigured",
  },
  configured: {
    variant: "success",
    icon: () => Icon.CircleCheck(16),
    labelKey: "statusBadge.configured",
    titleKey: "setupBadge.configured",
  },
  pending: {
    variant: "info",
    icon: () => Icon.Hourglass(16),
    labelKey: "statusBadge.pending",
    titleKey: "setupBadge.pending",
  },
  failed: {
    variant: "danger",
    icon: () => Icon.CircleX(16),
    labelKey: "statusBadge.failed",
    titleKey: "setupBadge.failed",
  },
  outdated: {
    variant: "warning",
    icon: () => Icon.Alert(16),
    labelKey: "statusBadge.outdated",
    titleKey: "setupBadge.outdated",
  },
  offline: {
    variant: "neutral",
    icon: () => Icon.WifiOff(16),
    labelKey: "statusBadge.offline",
    titleKey: "setupBadge.offline",
  },
};

const VALID_STATUSES = new Set<string>(Object.keys(STATUS_CONFIG));

export default function SetupBadge({ deviceId, setupStatus }: Readonly<SetupBadgeProps>) {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const href = `/setup-wizard?deviceId=${encodeURIComponent(deviceId)}`;

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    // keep the browser's own behaviour for new-tab clicks
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    navigate(`/setup-wizard?deviceId=${deviceId}`);
  };

  const displayStatus: DisplayStatus =
    setupStatus && VALID_STATUSES.has(setupStatus) ? (setupStatus as DisplayStatus) : "unknown";

  const { variant, icon, labelKey, titleKey } = STATUS_CONFIG[displayStatus];

  return (
    <a
      className={cx("ui-badge", `ui-badge--${variant}`, "ui-dev-setup")}
      href={href}
      onClick={handleClick}
      title={t(titleKey)}
      aria-busy={displayStatus === "pending" ? true : undefined}
      data-test="setup-button"
    >
      <span className="ui-badge-icon" aria-hidden="true">
        {icon()}
      </span>
      {t(labelKey)}
    </a>
  );
}
