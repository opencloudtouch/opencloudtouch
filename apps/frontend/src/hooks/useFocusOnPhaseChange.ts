import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * A step that works through phases replaces its buttons and status boxes, and the pressed button goes with them.
 * When the phase changed and nothing has the focus any more, or only the last target of this hook, the focus moves
 * to the element of the new phase: the status box, or the next action when there is one. A focus that the user
 * placed somewhere else stays where it is.
 *
 * `area` is any element inside the step; `selector` names the target in the whole step (give a box tabIndex -1).
 */
export function useFocusOnPhaseChange(
  area: RefObject<HTMLElement | null>,
  phase: string,
  selector: string
) {
  const phaseRef = useRef(phase);
  const targetRef = useRef<Element | null>(null);

  useLayoutEffect(() => {
    if (phaseRef.current === phase) return;
    phaseRef.current = phase;
    const active = document.activeElement;
    if (active && active !== document.body && active !== targetRef.current) return;
    const step = area.current?.closest(".wizard-step") ?? area.current;
    const target = step?.querySelector<HTMLElement>(selector) ?? null;
    targetRef.current = target;
    target?.focus();
  }, [area, phase, selector]);
}
