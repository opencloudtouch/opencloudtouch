import { createContext, use, useCallback, useMemo, useRef, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ToastRegion, useToastQueue, type ToastQueue } from "../ui";

/**
 * Toast Context
 *
 * Provides global toast notification functionality on top of the library queue (useToastQueue) and region
 * (ToastRegion). Any component can trigger toast messages via useToast() hook.
 *
 * Usage:
 *   const { show } = useToast()
 *   show('Message', 'warning')
 *
 * Types: info, success, warning, error. At most three toasts are visible, the rest waits in the queue.
 */

export type ToastType = "info" | "success" | "warning" | "error";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  /** Time in ms before the toast closes (default: 5 s for info and success, 8 s for warning and error). */
  duration?: number;
  /** Stays until the user closes it (or hide() is called). */
  persistent?: boolean;
  action?: ToastAction;
  /** Called when the user closes the toast with its close button or Esc (not on auto-hide, not after the action). */
  onDismiss?: () => void;
}

export interface ToastContextValue {
  show: (message: string, type?: ToastType, options?: number | ToastOptions) => void;
  /** Closes the toast that was shown last. */
  hide: () => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

interface ToastProviderProps {
  children: ReactNode;
}

/** Bookkeeping per toast that the library queue does not know about. */
interface ToastMeta {
  onDismiss?: () => void;
  actionUsed: boolean;
}

const MAX_TRACKED = 50;

export function ToastProvider({ children }: ToastProviderProps) {
  const { t } = useTranslation();
  const queue = useToastQueue();
  const { push, dismiss } = queue;
  const metaRef = useRef(new Map<string, ToastMeta>());
  const orderRef = useRef<string[]>([]);

  const show = useCallback(
    (message: string, type: ToastType = "info", options: number | ToastOptions = {}) => {
      const opts = typeof options === "number" ? { duration: options } : options;
      const meta: ToastMeta = { onDismiss: opts.onDismiss, actionUsed: false };
      const { action } = opts;
      const id = push({
        message,
        type,
        duration: opts.duration,
        persistent: opts.persistent,
        action: action
          ? {
              label: action.label,
              onAction: () => {
                meta.actionUsed = true;
                action.onClick();
              },
            }
          : undefined,
      });
      metaRef.current.set(id, meta);
      orderRef.current.push(id);
      if (orderRef.current.length > MAX_TRACKED) {
        const old = orderRef.current.shift();
        if (old) metaRef.current.delete(old);
      }
    },
    [push]
  );

  const hide = useCallback(() => {
    const id = orderRef.current.pop();
    if (!id) return;
    metaRef.current.delete(id);
    dismiss(id);
  }, [dismiss]);

  // the region calls dismiss for every close the USER makes (button, Esc, action): that is where onDismiss belongs
  const regionQueue = useMemo<ToastQueue>(
    () => ({
      ...queue,
      dismiss: (id: string) => {
        const meta = metaRef.current.get(id);
        if (meta && !meta.actionUsed) meta.onDismiss?.();
        metaRef.current.delete(id);
        queue.dismiss(id);
      },
    }),
    [queue]
  );

  const value = useMemo(() => ({ show, hide }), [show, hide]);

  return (
    <ToastContext value={value}>
      {children}
      <ToastRegion
        queue={regionQueue}
        label={t("toast.regionLabel", "Notifications")}
        closeLabel={t("common.close")}
      />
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
