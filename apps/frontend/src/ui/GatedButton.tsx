import type { ButtonHTMLAttributes, MouseEvent, ReactNode, Ref } from "react";
import { cx } from "./cx";
import { Spinner } from "./Spinner";
import type { ButtonVariant } from "./Button";

export interface GatedButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> {
  variant?: ButtonVariant;
  size?: "md" | "sm" | "lg";
  /**
   * Gated: the button stays focusable (aria-disabled) so the reason can be read, and a click does nothing.
   * Pass the id of the visible reason as aria-describedby.
   */
  blocked?: boolean;
  /** busy: aria-busy and a spinner in front of the children; the button stays focusable and ignores clicks */
  busy?: boolean;
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  /** called instead of onClick when a blocked button is clicked (for example to announce the reason) */
  onBlockedClick?: () => void;
  children?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

/** Button with the gating and busy semantics of the wizard: aria-disabled instead of disabled, aria-busy instead of loading. */
export function GatedButton({
  variant = "primary",
  size = "md",
  blocked = false,
  busy = false,
  onClick,
  onBlockedClick,
  type = "button",
  className,
  children,
  ...rest
}: Readonly<GatedButtonProps>) {
  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (blocked) {
      event.preventDefault();
      onBlockedClick?.();
      return;
    }
    if (busy) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };
  return (
    <button
      {...rest}
      type={type}
      aria-disabled={blocked ? true : undefined}
      aria-busy={busy ? true : undefined}
      onClick={handleClick}
      className={cx(
        "btn",
        `btn-${variant}`,
        size === "sm" && "btn-sm",
        size === "lg" && "btn-lg",
        className
      )}
    >
      {busy ? <Spinner size="sm" current /> : null}
      {children}
    </button>
  );
}
