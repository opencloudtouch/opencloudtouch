import {
  useState,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type ReactElement,
} from "react";
import { useTranslation } from "react-i18next";
import type { ToastAction, ToastType } from "../contexts/ToastContext";
import { useAnnounce } from "../contexts/AnnouncerContext";
import { Icon } from "./Icon";
import "./Toast.css";

/**
 * Toast Notification Component
 *
 * Displays temporary notifications below the header (top-right; full width on phones).
 * Auto-hides after specified duration (default 5s); pointing at it or focusing it stops the countdown.
 * A persistent one (ToastContext: every toast with an action) stays until its action or Close is used.
 * Read out through the announcer, so it carries no live region of its own; a landmark named by its
 * message makes it reachable.
 *
 * Types: success, error, info, warning
 */

interface ToastProps {
  message: string;
  type?: ToastType;
  duration?: number;
  persistent?: boolean;
  action?: ToastAction;
  onDismiss?: () => void;
  onClose?: () => void;
}

export default function Toast({
  message,
  type = "info",
  duration = 5000,
  persistent = false,
  action,
  onDismiss,
  onClose,
}: Readonly<ToastProps>) {
  const { t } = useTranslation();
  const announce = useAnnounce();
  const [isVisible, setIsVisible] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const toastRef = useRef<HTMLElement>(null);
  const messageId = useId();
  const cameFromRef = useRef<Element | null>(null);

  // Errors and warnings interrupt, success and info wait
  const tone = type === "error" || type === "warning" ? "assertive" : "polite";
  useEffect(() => announce(message, tone), [announce, message, tone]);

  // The countdown stops while the user points at the toast or has the focus in it, then starts anew
  const held = persistent || hovered || focused;
  useEffect(() => {
    if (held || !isVisible) return;
    const timer = setTimeout(() => setIsVisible(false), duration);
    return () => clearTimeout(timer);
  }, [duration, held, isVisible]);

  useEffect(() => {
    if (isVisible || !onClose) return;
    const timer = setTimeout(onClose, 300); // Wait for fade-out animation
    return () => clearTimeout(timer);
  }, [isVisible, onClose]);

  // A toast that goes away with the focus inside hands it back to where the user came from
  const handFocusBack = useCallback(() => {
    if (!toastRef.current?.contains(document.activeElement)) return;
    const target = cameFromRef.current;
    if (target instanceof HTMLElement && target.isConnected) target.focus();
    else document.getElementById("main-content")?.focus();
  }, []);
  useLayoutEffect(() => handFocusBack, [handFocusBack]); // replaced or hidden from outside

  if (!isVisible) return null;

  /** The user answered: the focus leaves the toast before its buttons go away. */
  const answer = (then?: () => void) => {
    handFocusBack();
    setIsVisible(false);
    then?.();
  };

  const icons: Record<ToastType, ReactElement> = {
    success: Icon.CircleCheck(22),
    error: Icon.CircleX(22),
    warning: Icon.Alert(22),
    info: Icon.Info(22),
  };

  return (
    <section
      ref={toastRef}
      aria-labelledby={messageId}
      className={`toast toast-${type} toast-visible${action ? " toast--act" : ""}`}
      data-test="toast-notification"
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) cameFromRef.current = e.relatedTarget;
        setFocused(true);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false);
      }}
    >
      <div className="toast-icon" aria-hidden="true">
        {icons[type]}
      </div>
      <div className="toast-content">
        <p id={messageId} className="toast-message" data-test="toast-message">
          {message}
        </p>
      </div>
      {action && (
        <button type="button" className="toast-action" onClick={() => answer(action.onClick)}>
          {action.label}
        </button>
      )}
      <button
        className="toast-close"
        onClick={() => answer(onDismiss)}
        aria-label={t("common.close")}
        title={t("common.close")}
        data-test="toast-close-button"
      >
        {Icon.X(18)}
      </button>
    </section>
  );
}
