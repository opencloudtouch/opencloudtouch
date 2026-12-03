import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

export type ToastType = "info" | "success" | "warning" | "error";

export interface ToastAction {
  label: string;
  onAction: () => void;
}

export interface ToastInput {
  type?: ToastType;
  /** optional bold first line */
  title?: ReactNode;
  message: ReactNode;
  action?: ToastAction;
  /** no timer: stays until closed or an action is used */
  persistent?: boolean;
  /** overrides the default time in ms */
  duration?: number;
}

export interface ToastItem extends ToastInput {
  id: string;
  type: ToastType;
}

export interface ToastQueueOptions {
  /** how many toasts are visible at once (default 3); the rest waits */
  max?: number;
  /** time before an unpaused toast closes, per type (defaults: 5000 info and success, 8000 warning and error) */
  durations?: Partial<Record<ToastType, number>>;
  /** length of the leave move before the toast is removed (default 220, 0 with reduced motion) */
  leaveMs?: number;
}

export interface ToastQueue {
  /** the toasts to render, at most `max` */
  visible: ToastItem[];
  /** how many are waiting */
  queued: number;
  /** ids that are moving out */
  leaving: ReadonlySet<string>;
  /** adds a toast and returns its id */
  push: (toast: ToastInput) => string;
  /** starts the leave move; the toast is removed afterwards and the next one moves up */
  dismiss: (id: string) => void;
  /** pause the timer of a toast (hover or focus); counted per reason */
  pause: (id: string, reason: "hover" | "focus") => void;
  resume: (id: string, reason: "hover" | "focus") => void;
  /** removes everything at once */
  clear: () => void;
}

export const DEFAULT_TOAST_DURATIONS: Record<ToastType, number> = {
  info: 5000,
  success: 5000,
  warning: 8000,
  error: 8000,
};

/** a paused toast always keeps at least this long after the pause ends, so text is never cut off the moment it is released */
const MIN_REMAINING_MS = 1200;

interface Timing {
  remaining: number;
  started: number;
  timer: ReturnType<typeof setTimeout> | null;
  hover: boolean;
  focus: boolean;
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
    : false;
}

/**
 * Headless toast queue (no markup, no text): at most `max` visible, timers per type, persistent toasts, pause on hover and
 * focus. Render it with <ToastRegion queue={...} />; the app's ToastContext wraps this hook.
 */
export function useToastQueue(options: ToastQueueOptions = {}): ToastQueue {
  const { max = 3, durations, leaveMs } = options;
  const [items, setItems] = useState<ToastItem[]>([]);
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(() => new Set());
  const timingsRef = useRef(new Map<string, Timing>());
  const leaveTimersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const counterRef = useRef(0);
  const durationOf = useCallback(
    (t: ToastItem) => t.duration ?? durations?.[t.type] ?? DEFAULT_TOAST_DURATIONS[t.type],
    [durations]
  );

  const remove = useCallback((id: string) => {
    timingsRef.current.delete(id);
    leaveTimersRef.current.delete(id);
    setItems((cur) => cur.filter((t) => t.id !== id));
    setLeaving((cur) => {
      if (!cur.has(id)) return cur;
      const next = new Set(cur);
      next.delete(id);
      return next;
    });
  }, []);

  const dismiss = useCallback(
    (id: string) => {
      if (leaveTimersRef.current.has(id)) return;
      const rec = timingsRef.current.get(id);
      if (rec?.timer) clearTimeout(rec.timer);
      if (rec) rec.timer = null;
      setLeaving((cur) => new Set(cur).add(id));
      const ms = leaveMs ?? (prefersReducedMotion() ? 0 : 220);
      leaveTimersRef.current.set(
        id,
        setTimeout(() => remove(id), ms)
      );
    },
    [leaveMs, remove]
  );

  const push = useCallback((toast: ToastInput) => {
    const id = `toast-${++counterRef.current}`;
    setItems((cur) => [...cur, { ...toast, type: toast.type ?? "info", id }]);
    return id;
  }, []);

  const startTimer = useCallback(
    (item: ToastItem, rec: Timing) => {
      if (
        item.persistent ||
        rec.timer ||
        rec.hover ||
        rec.focus ||
        leaveTimersRef.current.has(item.id)
      )
        return;
      rec.started = Date.now();
      rec.timer = setTimeout(() => dismiss(item.id), rec.remaining);
    },
    [dismiss]
  );

  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const setHold = useCallback(
    (id: string, reason: "hover" | "focus", held: boolean) => {
      const rec = timingsRef.current.get(id);
      if (!rec) return;
      rec[reason] = held;
      if (held) {
        if (rec.timer) {
          clearTimeout(rec.timer);
          rec.timer = null;
          rec.remaining = Math.max(MIN_REMAINING_MS, rec.remaining - (Date.now() - rec.started));
        }
      } else {
        const item = itemsRef.current.find((t) => t.id === id);
        if (item) startTimer(item, rec);
      }
    },
    [startTimer]
  );

  const pause = useCallback(
    (id: string, reason: "hover" | "focus") => setHold(id, reason, true),
    [setHold]
  );
  const resume = useCallback(
    (id: string, reason: "hover" | "focus") => setHold(id, reason, false),
    [setHold]
  );

  // start the timer of every toast that just became visible
  useEffect(() => {
    for (const item of items.slice(0, max)) {
      let rec = timingsRef.current.get(item.id);
      if (!rec) {
        rec = { remaining: durationOf(item), started: 0, timer: null, hover: false, focus: false };
        timingsRef.current.set(item.id, rec);
      }
      startTimer(item, rec);
    }
  }, [items, max, durationOf, startTimer]);

  const clear = useCallback(() => {
    for (const rec of timingsRef.current.values()) if (rec.timer) clearTimeout(rec.timer);
    for (const t of leaveTimersRef.current.values()) clearTimeout(t);
    timingsRef.current.clear();
    leaveTimersRef.current.clear();
    setItems([]);
    setLeaving(new Set());
  }, []);

  useEffect(() => {
    const t = timingsRef.current;
    const l = leaveTimersRef.current;
    return () => {
      for (const rec of t.values()) {
        if (rec.timer) clearTimeout(rec.timer);
        rec.timer = null;
      }
      for (const timer of l.values()) clearTimeout(timer);
      l.clear();
    };
  }, []);

  return useMemo(
    () => ({
      visible: items.slice(0, max),
      queued: Math.max(0, items.length - max),
      leaving,
      push,
      dismiss,
      pause,
      resume,
      clear,
    }),
    [items, max, leaving, push, dismiss, pause, resume, clear]
  );
}
