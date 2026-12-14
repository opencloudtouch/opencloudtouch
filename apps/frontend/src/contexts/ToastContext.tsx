import { createContext, use, useState, useCallback, useMemo, useRef, ReactNode } from "react";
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

export function ToastProvider({ children }: Readonly<ToastProviderProps>) {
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

  return (
    <ToastContext value={value}>
      {children}
      {toast && (
        <Toast
          key={toast.id}
          message={toast.message}
          type={toast.type}
          duration={toast.duration}
          persistent={toast.persistent}
          action={toast.action}
          onDismiss={toast.onDismiss}
          onClose={() => closeToast(toast.id)}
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
