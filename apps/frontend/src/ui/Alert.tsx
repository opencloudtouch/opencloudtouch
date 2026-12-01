import type { ReactNode } from "react";
import { Icon } from "../components/Icon";
import { cx } from "./cx";

export type AlertVariant = "info" | "success" | "warning" | "error";

export interface AlertProps {
  variant?: AlertVariant;
  title?: ReactNode;
  children?: ReactNode;
  /** when given, a close button is shown; closeLabel is its accessible name (required with onClose) */
  onClose?: () => void;
  closeLabel?: string;
  className?: string;
}

const ICON = {
  info: Icon.Info,
  success: Icon.CircleCheck,
  warning: Icon.Alert,
  error: Icon.CircleX,
} as const;

/** Status box for info, success, warning and error. Errors are announced at once (role alert), the rest politely (role status). */
export function Alert({
  variant = "info",
  title,
  children,
  onClose,
  closeLabel,
  className,
}: Readonly<AlertProps>) {
  return (
    <div
      role={variant === "error" ? "alert" : "status"}
      className={cx("wz-status", variant !== "info" && `wz-status--${variant}`, className)}
    >
      <span className="wz-icon" aria-hidden="true">
        {ICON[variant](20)}
      </span>
      <div className="wz-status-body">
        {title ? <span className="wz-status-title">{title}</span> : null}
        {children ? <div className="wz-status-text">{children}</div> : null}
      </div>
      {onClose ? (
        <button type="button" className="ui-alert-close" onClick={onClose} aria-label={closeLabel}>
          {Icon.X(18)}
        </button>
      ) : null}
    </div>
  );
}
