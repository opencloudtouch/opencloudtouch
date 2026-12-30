import { createContext, use, useState, useCallback, useMemo, useRef, ReactNode } from "react";
import Toast from "../components/Toast";
import { useToastRoom } from "../hooks/useToastRoom";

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
 * A toast goes away after 5 s. One with an action stays until the user takes the action, closes it or
 * another toast replaces it (WCAG 2.2.1): show it through useActionToast, which ties it to its speaker.
 */

export type ToastType = "info" | "success" | "warning" | "error";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  duration?: number;
  /** Stays until the user answers it (or another toast replaces it). Default: with an action. */
  persistent?: boolean;
  action?: ToastAction;
  /** Called when the user closes the toast with its close button (not on auto-hide). */
  onDismiss?: () => void;
}

export interface ToastData extends ToastOptions {
  message: string;
  type: ToastType;
  duration: number;
}

interface ShownToast extends ToastData {
  id: number;
  close: () => void;
}

export interface ToastContextValue {
  show: (message: string, type?: ToastType, options?: number | ToastOptions) => number;
  /** With an id (the answer of show) only that toast, otherwise the one that is shown. */
  hide: (id?: number) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

interface ToastProviderProps {
  children: ReactNode;
}

export function ToastProvider({ children }: Readonly<ToastProviderProps>) {
  const [toast, setToast] = useState<ShownToast | null>(null);
  const lastIdRef = useRef(0);

  const show = useCallback(
    (message: string, type: ToastType = "info", options: number | ToastOptions = 5000) => {
      const opts = typeof options === "number" ? { duration: options } : options;
      const id = ++lastIdRef.current;
      setToast({
        ...opts,
        persistent: opts.persistent ?? opts.action !== undefined,
        message,
        type,
        duration: opts.duration ?? 5000,
        id,
        // an old toast that finishes fading must not take a newer one with it
        close: () => setToast((current) => (current?.id === id ? null : current)),
      });
      return id;
    },
    []
  );

  const hide = useCallback((id?: number) => {
    setToast((current) => (id === undefined || current?.id === id ? null : current));
  }, []);

  useToastRoom(toast?.id, toast?.persistent === true);

  const value = useMemo(() => ({ show, hide }), [show, hide]);

  return (
    <ToastContext value={value}>
      {children}
      {toast && (
        <Toast
          key={toast.id} // every message starts its own countdown
          message={toast.message}
          type={toast.type}
          duration={toast.duration}
          persistent={toast.persistent}
          action={toast.action}
          onDismiss={toast.onDismiss}
          onClose={toast.close}
        />
      )}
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
