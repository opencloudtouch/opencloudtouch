import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cx } from "./cx";

export interface ChipProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-pressed"> {
  /** selected state; shown with a check mark, not by colour alone */
  pressed: boolean;
}

/** Toggle or segmented-control option: a <button aria-pressed>. */
export function Chip({
  pressed,
  type = "button",
  className,
  children,
  ...rest
}: Readonly<ChipProps>) {
  return (
    <button {...rest} type={type} aria-pressed={pressed} className={cx("ui-chip", className)}>
      {children}
    </button>
  );
}

export interface ChipGroupProps {
  /** accessible name of the group */
  label: string;
  children: ReactNode;
  className?: string;
}

export function ChipGroup({ label, children, className }: Readonly<ChipGroupProps>) {
  return (
    <fieldset className={cx("ui-chips", className)} aria-label={label}>
      {children}
    </fieldset>
  );
}
