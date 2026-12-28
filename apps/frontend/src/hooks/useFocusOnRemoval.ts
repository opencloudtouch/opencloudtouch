import { useLayoutEffect, type RefObject } from "react";

/**
 * For a block that goes away together with the button that was pressed in it (a dissolved zone, the
 * selection bar): the focus moves to the heading with `targetId` instead of falling to <body>.
 */
export function useFocusOnRemoval(blockRef: RefObject<HTMLElement | null>, targetId: string): void {
  useLayoutEffect(() => {
    const block = blockRef.current;
    return () => {
      if (!block?.contains(document.activeElement)) return;
      document.getElementById(targetId)?.focus({ preventScroll: true });
    };
  }, [blockRef, targetId]);
}
