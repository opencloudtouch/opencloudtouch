import {
  useEffect,
  useRef,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";
import { Icon } from "./Icon";
import { cx } from "./cx";
import type { ToastItem, ToastQueue, ToastType } from "./useToastQueue";

const ICON = {
  info: Icon.Info,
  success: Icon.CircleCheck,
  warning: Icon.Alert,
  error: Icon.CircleX,
} as const;

export interface ToastProps {
  type?: ToastType;
  title?: ReactNode;
  message: ReactNode;
  /** a link-style action below the message */
  action?: { label: string; onAction: () => void };
  /** accessible name of the close button, e.g. "Close" from i18n */
  closeLabel: string;
  /**
   * Close request. restoreFocus is true when the user closed the toast (button, action or Esc) so focus must go back
   * to where it was before the toast took it.
   */
  onClose?: (restoreFocus: boolean) => void;
  /** pointer or focus enters / leaves: pause and restart the timer */
  onPause?: (reason: "hover" | "focus") => void;
  onResume?: (reason: "hover" | "focus") => void;
  /** exit move */
  leaving?: boolean;
  /** no entry animation (static matrix) */
  static?: boolean;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}

/** One toast: same four types as the Alert. Error = role alert (assertive), the rest role status (polite). */
export function Toast({
  type = "info",
  title,
  message,
  action,
  closeLabel,
  onClose,
  onPause,
  onResume,
  leaving = false,
  static: isStatic = false,
  className,
  ref,
}: Readonly<ToastProps>) {
  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onResume?.("focus");
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose?.(true);
    }
  };
  return (
    <div
      ref={ref}
      role={type === "error" ? "alert" : "status"}
      className={cx(
        "wz-status",
        "ui-toast",
        type !== "info" && `wz-status--${type}`,
        isStatic && "ui-toast--static",
        leaving && "ui-toast--leaving",
        className
      )}
      onMouseEnter={() => onPause?.("hover")}
      onMouseLeave={() => onResume?.("hover")}
      onFocus={() => onPause?.("focus")}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
    >
      <span className="wz-icon" aria-hidden="true">
        {ICON[type](22)}
      </span>
      <div className="wz-status-body">
        {title ? <span className="wz-status-title">{title}</span> : null}
        <p className="ui-toast-msg">{message}</p>
        {action ? (
          <div className="ui-toast-actions">
            <button
              type="button"
              className="ui-linkbtn"
              onClick={() => {
                action.onAction();
                onClose?.(true);
              }}
            >
              {action.label}
            </button>
          </div>
        ) : null}
      </div>
      <button
        type="button"
        className="btn btn-ghost btn-icon ui-toast-close"
        aria-label={closeLabel}
        onClick={() => onClose?.(true)}
      >
        {Icon.X(18)}
      </button>
    </div>
  );
}

export interface ToastRegionProps {
  /** the queue from useToastQueue */
  queue: ToastQueue;
  /** accessible name of the region, e.g. "Notifications" from i18n */
  label: string;
  /** accessible name of every close button */
  closeLabel: string;
  className?: string;
}

/** Fixed container (one per page, at the end of the body) that renders the visible toasts of a queue and keeps focus sane. */
export function ToastRegion({ queue, label, closeLabel, className }: Readonly<ToastRegionProps>) {
  const regionRef = useRef<HTMLDivElement>(null);
  const lastOutsideRef = useRef<HTMLElement | null>(null);

  // remember where focus was before it entered a toast, to give it back on close
  useEffect(() => {
    const onFocusIn = (e: globalThis.FocusEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && !regionRef.current?.contains(t)) lastOutsideRef.current = t;
    };
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, []);

  const close = (id: string, restoreFocus: boolean, toastEl: HTMLElement | null) => {
    const hadFocus = toastEl?.contains(document.activeElement) ?? false;
    if (hadFocus || restoreFocus) {
      const back = lastOutsideRef.current;
      if (back?.isConnected) back.focus();
      else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    }
    queue.dismiss(id);
  };

  return (
    <div
      ref={regionRef}
      className={cx("ui-toast-region", className)}
      role="region"
      aria-label={label}
    >
      {queue.visible.map((t: ToastItem) => (
        <ToastSlot key={t.id} item={t} queue={queue} closeLabel={closeLabel} close={close} />
      ))}
    </div>
  );
}

function ToastSlot({
  item,
  queue,
  closeLabel,
  close,
}: Readonly<{
  item: ToastItem;
  queue: ToastQueue;
  closeLabel: string;
  close: (id: string, restoreFocus: boolean, el: HTMLElement | null) => void;
}>) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <Toast
      ref={ref}
      type={item.type}
      title={item.title}
      message={item.message}
      action={item.action}
      closeLabel={closeLabel}
      leaving={queue.leaving.has(item.id)}
      onPause={(reason) => queue.pause(item.id, reason)}
      onResume={(reason) => queue.resume(item.id, reason)}
      onClose={(restore) => close(item.id, restore, ref.current)}
    />
  );
}
