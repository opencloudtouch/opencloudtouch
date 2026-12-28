/**
 * Focus for a control that is about to disappear: the dialog it sits in, else the page.
 * Without this the browser drops the focus to <body>.
 */
export function focusSurroundings(element: Element | null): void {
  const target =
    element?.closest<HTMLElement>(".dlg-panel") ?? document.getElementById("main-content");
  if (!target) return;
  if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
  target.focus();
}
