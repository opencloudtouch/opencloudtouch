import type { ReactNode } from "react";
import { Icon } from "./Icon";
import { Button, type ButtonProps } from "./Button";
import { cx } from "./cx";
import { Spinner } from "./Spinner";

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

export type StateBoxVariant = "default" | "loading" | "empty" | "error" | "success" | "warning";

export interface StateBoxProps {
  title: ReactNode;
  children?: ReactNode;
  /** tile content; omit for the variant's default (spinner, error, success or warning icon), pass null for no tile */
  icon?: ReactNode;
  actions?: ReactNode;
  /** loading: role status + aria-busy; error: role alert; the others have no live role */
  variant?: StateBoxVariant;
  /** no card: for use inside a card or list */
  inline?: boolean;
  /** smaller tile and padding */
  compact?: boolean;
  /** technical detail line (monospace), e.g. an address or an error code */
  detail?: ReactNode;
  /** heading level of the title (default 2; 1 only when the box is the whole page) */
  headingLevel?: 1 | 2 | 3 | 4;
  className?: string;
}

const STATE_ICON: Partial<Record<StateBoxVariant, (size: number) => ReactNode>> = {
  error: Icon.CircleX,
  success: Icon.CircleCheck,
  warning: Icon.Alert,
};

/** State of a whole area: loading, empty, error, success or warning with icon tile, title, short text, detail and actions. */
export function StateBox({
  title,
  children,
  icon,
  actions,
  variant = "default",
  inline = false,
  compact = false,
  detail,
  headingLevel = 2,
  className,
}: Readonly<StateBoxProps>) {
  const Heading = `h${headingLevel}` as const;
  let tile: ReactNode = icon;
  if (icon === undefined) {
    if (variant === "loading") tile = <Spinner size="lg" />;
    else tile = STATE_ICON[variant]?.(compact ? 24 : 32);
  }
  let role: "alert" | "status" | undefined;
  if (variant === "error") role = "alert";
  else if (variant === "loading") role = "status";
  return (
    <div
      className={cx(
        "ui-state",
        variant !== "default" && `ui-state--${variant}`,
        inline && "ui-state--inline",
        compact && "ui-state--compact",
        className
      )}
      role={role}
      aria-busy={variant === "loading" ? true : undefined}
    >
      {tile ? (
        <span className="ui-state-icon" aria-hidden="true">
          {tile}
        </span>
      ) : null}
      <Heading className="ui-state-title">{title}</Heading>
      {children ? <p className="ui-state-text">{children}</p> : null}
      {detail ? <p className="ui-state-detail">{detail}</p> : null}
      {actions ? <div className="ui-state-actions">{actions}</div> : null}
    </div>
  );
}
