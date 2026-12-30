import { useCallback, useEffect, useMemo, useRef } from "react";
import { useToast, type ToastOptions, type ToastType } from "../contexts/ToastContext";

/**
 * Toasts with an action ("Retry") that belong to one owner: a speaker, or a part of a page. Such a
 * toast stays until the user answers it, so it must not outlive its owner: it goes away with the
 * component and when `owner` changes. A failure that arrives after that is shown without the action.
 */
export function useActionToast(owner: string | undefined) {
  const { show, hide } = useToast();
  const ownerRef = useRef<string | undefined>(undefined);
  const shownRef = useRef<{ id: number } | null>(null);

  /** Takes the toast of this owner away; a newer one of somebody else stays. */
  const close = useCallback(() => {
    if (shownRef.current) hide(shownRef.current.id);
    shownRef.current = null;
  }, [hide]);

  useEffect(() => {
    ownerRef.current = owner;
    return () => {
      ownerRef.current = undefined;
      close();
    };
  }, [owner, close]);

  const showAction = useCallback(
    (message: string, type: ToastType, options: ToastOptions) => {
      if (owner === undefined || ownerRef.current !== owner) {
        show(message, type);
        return;
      }
      shownRef.current = { id: show(message, type, options) };
    },
    [owner, show]
  );

  return useMemo(() => ({ show: showAction, close }), [showAction, close]);
}
