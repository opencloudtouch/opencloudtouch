/** What can take over the focus: a block that is made for it, a named section, a dialog. */
const AREA =
  '[tabindex="-1"], section[aria-labelledby], section[aria-label], .dlg-panel, #main-content';

/*
 * Focus must not fall to <body>. Which helper for what:
 * - focusSurroundings: one control or message goes away and the area around it is good enough.
 *   LoadError and SettingRow do it for their Retry; callers need nothing of their own.
 * - useFocusOnRemoval: a whole block (card, bar) goes away; the focus goes to a named heading.
 * - useFocusOnPhaseChange: a wizard step stays, but its phase replaces the buttons in it.
 */

/**
 * Focus for a control that is about to disappear: the nearest named area around it (section,
 * dialog), else the page. Without this the browser drops the focus to <body>.
 */
export function focusSurroundings(element: Element | null): void {
  const target =
    element?.parentElement?.closest<HTMLElement>(AREA) ?? document.getElementById("main-content");
  if (!target) return;
  if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
  target.focus({ preventScroll: true });
}

const CONTROL = 'button, a[href], summary, input, select, textarea, [role="button"], [tabindex]';
let clicked: HTMLElement | null = null;
document.addEventListener(
  "click",
  (event) => {
    clicked = event.target instanceof Element ? event.target.closest<HTMLElement>(CONTROL) : null;
  },
  { capture: true }
);

/**
 * The control the user works with now, to give the focus back to it later. Safari does not focus a
 * clicked button: the focus is then on <body> or on an area around it, and the button counts.
 * Null when nothing was used, or when the control is gone.
 */
export function controlInUse(): HTMLElement | null {
  const active = document.activeElement;
  if (clicked?.isConnected && (!active || active.contains(clicked))) return clicked;
  return active instanceof HTMLElement && active !== document.body ? active : null;
}
