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
  /** shows a spinner, sets aria-busy and blocks clicks */
  loading?: boolean;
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
  icon,
  iconOnly = false,
  block = false,
  blockOnPhone = false,
  type = "button",
  className,
  disabled,
  children,
  ...rest
}: Readonly<ButtonProps>) {
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading ? true : undefined}
      className={cx(
        "btn",
        `btn-${variant}`,
        size === "sm" && "btn-sm",
        size === "lg" && "btn-lg",
        block && "btn-block",
        iconOnly && "btn-icon",
        blockOnPhone && "btn-block-phone",
        className
      )}
    >
      {loading ? <Spinner size="sm" /> : icon ? <span aria-hidden="true">{icon}</span> : null}
      {children}
    </button>
  );
}
