/**
 * Stable test hooks on parts of library components.
 *
 * The library renders its inner buttons, dots and inputs itself and accepts no class or data attribute for them. The
 * Cypress specs (and some unit tests) select the app's established hooks (`data-testid="preset-play-2"`, `.ds-dot`,
 * `.rs-search`), so a screen tags the nodes it needs from a ref callback of the component root. Only attributes are
 * set; nothing here changes behaviour, styling or accessibility.
 */
export interface HookSpec {
  /** CSS selector of the part, evaluated inside the root (or the root itself when empty) */
  selector?: string;
  /** index inside the matches (default: all matches get the hook) */
  nth?: number;
  classes?: string[];
  attrs?: Record<string, string>;
}

export function applyHooks(root: Element | null, specs: HookSpec[]): void {
  if (!root) return;
  for (const spec of specs) {
    const nodes = spec.selector ? Array.from(root.querySelectorAll(spec.selector)) : [root];
    const targets = spec.nth === undefined ? nodes : nodes.slice(spec.nth, spec.nth + 1);
    for (const node of targets) {
      for (const cls of spec.classes ?? []) node.classList.add(cls);
      for (const [name, value] of Object.entries(spec.attrs ?? {})) node.setAttribute(name, value);
    }
  }
}
