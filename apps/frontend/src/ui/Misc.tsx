import type { ReactNode } from "react";
import { Icon } from "../components/Icon";
import { Button, type ButtonProps } from "./Button";
import { cx } from "./cx";

export interface IconButtonProps extends Omit<ButtonProps, "iconOnly" | "children" | "aria-label"> {
  /** accessible name: an icon button has no visible text */
  label: string;
  icon: ReactNode;
}

export function IconButton({ label, icon, variant = "ghost", ...rest }: Readonly<IconButtonProps>) {
  return <Button {...rest} variant={variant} iconOnly aria-label={label} icon={icon} />;
}

export interface TableProps {
  /** names the table and its scroll region */
  caption: string;
  children: ReactNode;
  className?: string;
}

/** Semantic table in a scroll region that can be focused, so wide tables work on phones and with a keyboard. */
export function Table({ caption, children, className }: Readonly<TableProps>) {
  return (
    <div className="ui-table-wrap" role="region" aria-label={caption} tabIndex={0}>
      <table className={cx("ui-table", className)} aria-label={caption}>
        {children}
      </table>
    </div>
  );
}

export interface DisclosureProps {
  summary: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
  className?: string;
}

/** Native details and summary: works without a script and with the keyboard. */
export function Disclosure({
  summary,
  defaultOpen = false,
  children,
  className,
}: Readonly<DisclosureProps>) {
  return (
    <details className={cx("ui-disclosure", className)} open={defaultOpen || undefined}>
      <summary>
        <span>{summary}</span>
        <span className="ui-disclosure-chevron" aria-hidden="true">
          {Icon.ChevronDown(18)}
        </span>
      </summary>
      <div className="ui-disclosure-body">{children}</div>
    </details>
  );
}

export interface StateBoxProps {
  title: string;
  children?: ReactNode;
  icon?: ReactNode;
  actions?: ReactNode;
  /** error uses role alert */
  variant?: "default" | "error";
  className?: string;
}

/** Empty, error and success state for a whole area: icon, title, short text, actions. */
export function StateBox({
  title,
  children,
  icon,
  actions,
  variant = "default",
  className,
}: Readonly<StateBoxProps>) {
  return (
    <div
      className={cx("ui-state", variant === "error" && "ui-state--error", className)}
      role={variant === "error" ? "alert" : undefined}
    >
      {icon ? (
        <span className="ui-state-icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <h2>{title}</h2>
      {children ? <p>{children}</p> : null}
      {actions}
    </div>
  );
}
