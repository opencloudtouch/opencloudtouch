import type { ReactNode } from "react";
import { cx } from "./cx";

export interface BadgeProps {
  variant?: "neutral" | "success" | "warning" | "danger" | "info";
  size?: "small" | "medium" | "large";
  icon?: ReactNode;
  /** show only the icon; `label` is then its accessible name */
  iconOnly?: boolean;
  label?: string;
  children?: ReactNode;
  className?: string;
}

/** Pill for a status or a tag. A state is never colour alone: always an icon or a text. */
export function Badge({
  variant = "neutral",
  size = "medium",
  icon,
  iconOnly = false,
  label,
  children,
  className,
}: Readonly<BadgeProps>) {
  const classes = cx(
    "ui-badge",
    `ui-badge--${variant}`,
    `ui-badge--${size}`,
    iconOnly && "ui-badge--icon",
    className
  );
  if (iconOnly) {
    return (
      <span className={classes}>
        <span className="ui-badge-icon" role="img" aria-label={label}>
          {icon}
        </span>
      </span>
    );
  }
  return (
    <span className={classes}>
      {icon ? (
        <span className="ui-badge-icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <span>{children ?? label}</span>
    </span>
  );
}
