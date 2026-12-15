import { createContext, use, useState, useCallback, useMemo, useRef, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import Toast from "../components/Toast";

/**
 * Toast Context
 *
 * Provides global toast notification functionality.
 * Any component can trigger toast messages via useToast() hook.
 *
 * Usage:
 *   const { show } = useToast()
 *   show('Message', 'warning')
 *
 * Types: info, success, warning, error
 *
 * Timing: without a duration the toast stays long enough to read (>= 6 s, longer for long
 * messages); it pauses on hover and focus. Error toasts and toasts with an action stay until
 * the user closes them.
 *
 * Screen readers (SHELL-08): a labelled region with two live regions is mounted empty together with
 * the provider. Errors and warnings go into the assertive one, success and info into the polite one,
 * so the announcement is a change of an existing live region, never a freshly mounted one.
 */

export type ToastType = "info" | "success" | "warning" | "error";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  /** Auto-hide delay in ms. Omit for a reading time based on the message length. */
  duration?: number;
  /** Stays until the user closes it (or another toast replaces it). */
  persistent?: boolean;
  action?: ToastAction;
  /** Called when the user closes the toast with its close button (not on auto-hide). */
  onDismiss?: () => void;
}

export interface ToastData extends ToastOptions {
  /** Unique per show() call, so every toast mounts fresh (own timer and visibility). */
  id: number;
  message: string;
  type: ToastType;
}

export interface ToastContextValue {
  show: (message: string, type?: ToastType, options?: number | ToastOptions) => void;
  hide: () => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

interface ToastProviderProps {
  children: ReactNode;
}

/** Errors and warnings interrupt; success and info wait. */
function isAssertive(type: ToastType): boolean {
  return type === "error" || type === "warning";
}

export function ToastProvider({ children }: Readonly<ToastProviderProps>) {
  const { t } = useTranslation();
  const [toast, setToast] = useState<ToastData | null>(null);
  const nextIdRef = useRef(0);

  const show = useCallback(
    (message: string, type: ToastType = "info", options: number | ToastOptions = {}) => {
      const opts = typeof options === "number" ? { duration: options } : options;
      nextIdRef.current += 1;
      setToast({ ...opts, id: nextIdRef.current, message, type });
    },
    []
  );

  const hide = useCallback(() => {
    setToast(null);
  }, []);

  // Closes only the toast that asked for it; a toast that replaced it stays.
  const closeToast = useCallback((id: number) => {
    setToast((current) => (current?.id === id ? null : current));
  }, []);

  const value = useMemo(() => ({ show, hide }), [show, hide]);

  const renderToast = (current: ToastData) => (
    <Toast
      key={current.id}
      message={current.message}
      type={current.type}
      duration={current.duration}
      persistent={current.persistent}
      action={current.action}
      onDismiss={current.onDismiss}
      onClose={() => closeToast(current.id)}
    />
  );

  return (
    <ToastContext value={value}>
      {children}
      <section className="toast-region" aria-label={t("shell.notificationsRegion")}>
        <div aria-live="polite" data-testid="toast-live-polite">
          {toast && !isAssertive(toast.type) && renderToast(toast)}
        </div>
        <div aria-live="assertive" data-testid="toast-live-assertive">
          {toast && isAssertive(toast.type) && renderToast(toast)}
        </div>
      </section>
    </ToastContext>
  );
}

export function useToast(): ToastContextValue {
  const context = use(ToastContext);
  if (!context) {
    throw new Error("useToast must be used within ToastProvider");
  }
  return context;
}
