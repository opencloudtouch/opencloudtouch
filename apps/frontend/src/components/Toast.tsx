import { useState, useEffect, useRef, type FocusEvent, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import type { ToastAction, ToastType } from "../contexts/ToastContext";
import { Icon } from "./Icon";
import "./Toast.css";

/**
 * Toast Notification Component
 *
 * Displays temporary notifications below the header (top-right; full width on phones).
 *
 * Timing (WCAG 2.2.1):
 * - Auto-hides after `duration`; without one, the time scales with the message length (at least 6 s).
 * - The timer pauses while the pointer is over the toast or focus is inside it, and resumes
 *   with the remaining time.
 * - Error toasts, toasts with an action and persistent toasts never auto-hide.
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

const MIN_DURATION_MS = 6000;
const BASE_DURATION_MS = 4000;
const MS_PER_CHAR = 60;

/** Reading time for a message: at least 6 s, longer for long messages. */
export function defaultToastDuration(message: string): number {
  return Math.max(MIN_DURATION_MS, BASE_DURATION_MS + message.length * MS_PER_CHAR);
}

export default function Toast({
  message,
  type = "info",
  duration,
  persistent = false,
  action,
  onDismiss,
  onClose,
}: Readonly<ToastProps>) {
  const { t } = useTranslation();
  const [isVisible, setIsVisible] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);

  const autoHide = !persistent && !action && type !== "error";
  const totalMs = duration ?? defaultToastDuration(message);

  // Remaining time survives pauses and re-renders; reset when the duration itself changes.
  const remainingRef = useRef(totalMs);
  useEffect(() => {
    remainingRef.current = totalMs;
  }, [totalMs]);

  // Latest onClose without restarting the timer when the parent passes a new function.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const paused = hovered || focused;

  useEffect(() => {
    if (!autoHide || paused || !isVisible) return;
    const startedAt = Date.now();
    const timer = setTimeout(() => {
      remainingRef.current = 0;
      setIsVisible(false);
      onCloseRef.current?.();
    }, remainingRef.current);

    return () => {
      clearTimeout(timer);
      remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startedAt));
    };
  }, [autoHide, paused, isVisible, totalMs]);

  const handleBlur = (e: FocusEvent<HTMLElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
  };

  if (!isVisible) return null;

  const icons: Record<ToastType, ReactElement> = {
    success: Icon.CircleCheck(22),
    error: Icon.CircleX(22),
    warning: Icon.Alert(22),
    info: Icon.Info(22),
  };

  // Announced to screen readers: errors/warnings interrupt (alert), success/info wait (<output> = status)
  const isAlert = type === "error" || type === "warning";
  const Container = isAlert ? "div" : "output";

  return (
    <Container
      className={`toast toast-${type} toast-visible${action ? " toast--act" : ""}`}
      data-test="toast-notification"
      role={isAlert ? "alert" : undefined}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={handleBlur}
    >
      <div className="toast-icon" aria-hidden="true">
        {icons[type]}
      </div>
      <div className="toast-content">
        <p className="toast-message" data-test="toast-message">
          {message}
        </p>
      </div>
      {action && (
        <button type="button" className="toast-action" onClick={action.onClick}>
          {action.label}
        </button>
      )}
      <button
        className="toast-close"
        onClick={() => {
          setIsVisible(false);
          onDismiss?.();
          onClose?.();
        }}
        aria-label={t("common.close")}
        data-test="toast-close-button"
      >
        {Icon.X(18)}
      </button>
    </Container>
  );
}
