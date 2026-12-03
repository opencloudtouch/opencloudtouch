import type { ReactNode, RefObject } from "react";
import { useRef } from "react";
import { Icon } from "./Icon";
import { cx } from "./cx";

export type AlertVariant = "info" | "success" | "warning" | "error";

export interface AlertProps {
  variant?: AlertVariant;
  title?: ReactNode;
  children?: ReactNode;
  /** list content below the text (renders a ul) */
  items?: ReactNode[];
  /** buttons or links below the text */
  actions?: ReactNode;
  /** content beside the body, e.g. one button in a bar */
  trailing?: ReactNode;
  /** calm = neutral card, only the icon carries the colour; loud = strong tint with a leading bar */
  emphasis?: "calm" | "loud";
  /** sm = single compact line */
  size?: "md" | "sm";
  /** full width strip, e.g. an offline banner under the header */
  bar?: boolean;
  /** when given, a close button is shown; closeLabel is its accessible name (required with onClose) */
  onClose?: () => void;
  closeLabel?: string;
  /**
   * Where focus goes after the banner is dismissed: a ref or a getter. Without it focus moves to the next heading
   * after the banner (or the previous one, or #main-content), so it never falls back to <body>.
   */
  returnFocusTo?: RefObject<HTMLElement | null> | (() => HTMLElement | null);
  className?: string;
}

const ICON = {
  info: Icon.Info,
  success: Icon.CircleCheck,
  warning: Icon.Alert,
  error: Icon.CircleX,
} as const;

const HEADINGS = "h1,h2,h3,h4,h5,h6";

function resolveFocusTarget(
  from: HTMLElement,
  returnFocusTo: AlertProps["returnFocusTo"]
): HTMLElement | null {
  const explicit = typeof returnFocusTo === "function" ? returnFocusTo() : returnFocusTo?.current;
  if (explicit) return explicit;
  const headings = Array.from(document.querySelectorAll<HTMLElement>(HEADINGS)).filter(
    (h) => !from.contains(h)
  );
  const after = headings.find(
    (h) => from.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING
  );
  const before = headings.filter(
    (h) => from.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_PRECEDING
  );
  return after ?? before.at(-1) ?? document.getElementById("main-content");
}

/** Status box (banner) for info, success, warning and error. Errors are announced at once (role alert), the rest politely (role status). */
export function Alert({
  variant = "info",
  title,
  children,
  items,
  actions,
  trailing,
  emphasis,
  size = "md",
  bar = false,
  onClose,
  closeLabel,
  returnFocusTo,
  className,
}: Readonly<AlertProps>) {
  const rootRef = useRef<HTMLDivElement>(null);

  const dismiss = () => {
    const root = rootRef.current;
    const target = root ? resolveFocusTarget(root, returnFocusTo) : null;
    onClose?.();
    if (!target) return;
    // the banner usually unmounts with the state change: move focus once React has committed it
    queueMicrotask(() => {
      if (!target.isConnected) return;
      if (
        !target.hasAttribute("tabindex") &&
        !target.matches("a[href],button,input,select,textarea")
      ) {
        target.setAttribute("tabindex", "-1");
      }
      target.focus();
    });
  };

  return (
    <div
      ref={rootRef}
      role={variant === "error" ? "alert" : "status"}
      className={cx(
        "wz-status",
        "ui-banner",
        variant !== "info" && `wz-status--${variant}`,
        emphasis && `ui-banner--${emphasis}`,
        size === "sm" && "ui-banner--sm",
        bar && "ui-banner--bar",
        className
      )}
    >
      <span className="wz-icon" aria-hidden="true">
        {ICON[variant](size === "sm" ? 18 : 20)}
      </span>
      <div className="wz-status-body">
        {title ? <span className="wz-status-title">{title}</span> : null}
        {children ? <div className="wz-status-text">{children}</div> : null}
        {items && items.length > 0 ? (
          <ul className="ui-banner-list">
            {items.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        ) : null}
        {actions ? <div className="ui-banner-actions">{actions}</div> : null}
      </div>
      {trailing}
      {onClose ? (
        <button
          type="button"
          className="btn btn-ghost btn-icon ui-alert-close"
          onClick={dismiss}
          aria-label={closeLabel}
        >
          {Icon.X(18)}
        </button>
      ) : null}
    </div>
  );
}

/** Same component under its pattern name (c-banner): the Alert with actions, dismiss, emphasis and sizes. */
export const Banner = Alert;
