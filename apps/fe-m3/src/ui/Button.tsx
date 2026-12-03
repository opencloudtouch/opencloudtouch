import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { cx } from "./cx";
import { Spinner } from "./Spinner";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "outline"
  | "ghost"
  | "danger"
  | "danger-outline";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: "md" | "sm" | "lg";
  /** legacy busy state: shows a spinner, sets aria-busy and DISABLES the button (it leaves the tab order); prefer `busy` */
  loading?: boolean;
  /**
   * Busy state of the loading pattern (c-button-loading): aria-busy, clicks are ignored, the button stays focusable, and the
   * width never changes because the spinner takes the place of the icon (slot) or sits in reserved edge padding.
   * Pass a boolean (also `false`) on every button that can become busy so the slot is reserved from the start.
   */
  busy?: boolean;
  /** leading icon (decorative: hidden from assistive tech) */
  icon?: ReactNode;
  /** square icon button: pass aria-label, there is no visible text */
  iconOnly?: boolean;
  /** full width at every size */
  block?: boolean;
  /** full width on phones (<= 600px) */
  blockOnPhone?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

/** The only button implementation. Always a real <button>, at least 44 x 44 px, visible focus from the global ring. */
export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  busy,
  icon,
  iconOnly = false,
  block = false,
  blockOnPhone = false,
  type = "button",
  className,
  disabled,
  onClick,
  children,
  ref,
  ...rest
}: Readonly<ButtonProps>) {
  const slotted = busy !== undefined && !loading;
  const isBusy = busy === true;
  const edge = slotted && !icon;
  let lead: ReactNode = null;
  if (loading) {
    lead = <span className="spinner-small" aria-hidden="true" />;
  } else if (slotted) {
    lead = (
      <span className={cx("ui-btn-slot", edge && !iconOnly && "ui-btn-slot--edge")}>
        {icon ? <span aria-hidden="true">{icon}</span> : null}
        <Spinner size="sm" />
      </span>
    );
  } else if (icon) {
    lead = <span aria-hidden="true">{icon}</span>;
  }
  return (
    <button
      {...rest}
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || isBusy ? true : undefined}
      onClick={(e) => {
        if (isBusy) {
          e.preventDefault();
          return;
        }
        onClick?.(e);
      }}
      className={cx(
        "btn",
        `btn-${variant}`,
        size === "sm" && "btn-sm",
        size === "lg" && "btn-lg",
        block && "btn-block",
        iconOnly && "btn-icon",
        blockOnPhone && "btn-block-phone",
        edge && !iconOnly && "ui-btn--edge",
        className
      )}
    >
      {lead}
      {children}
    </button>
  );
}
