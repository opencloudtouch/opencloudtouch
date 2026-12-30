/**
 * The checks that run inside the page. Bundled by globalSetup.ts, one call per audit cell.
 *
 * The base is collectLayoutIssues of the Cypress suites (imported, not copied). It compares whole
 * elements with each other; the checks here look inside an element (content against its own box),
 * and at what a user can reach: scrolling, covering bars, targets, focus.
 */
import { collectLayoutIssues } from "../../e2e/support/layoutAudit";
import type { RawIssue } from "./types";

const CONTROLS =
  'button, a[href], input:not([type="hidden"]), select, textarea, summary, [role="button"], ' +
  '[role="tab"], [role="option"], [role="menuitem"], [role="switch"], [role="slider"]';
const FOCUSABLE = `${CONTROLS}, [tabindex]:not([tabindex="-1"])`;
const TARGET_MIN = 44;
const TARGET_GAP = 8;
/** Text rectangles hold ascent and descent of the font and differ from the ink by a pixel or two. */
const TEXT_TOLERANCE = 2;

type Box = { left: number; right: number; top: number; bottom: number };

const style = (el: Element) => getComputedStyle(el);
const textOf = (el: Element) => (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
const round = (n: number) => Math.round(n * 10) / 10;

/** Digits and state classes out, so that rows of a list and all locales share one selector. */
const generic = (name: string) => name.replace(/[A-F0-9]{12}/g, "*").replace(/\d+/g, "#");
function own(el: Element): string {
  const tag = el.tagName.toLowerCase();
  const test = el.getAttribute("data-testid") ?? el.getAttribute("data-test");
  if (test) return `${tag}[${generic(test)}]`;
  const classes = [...el.classList].filter((c) => !/^fi(-|$)/.test(c)).slice(0, 3);
  if (classes.length) return `${tag}.${classes.join(".")}`;
  if (el.id && !/[«»:_]r/.test(el.id)) return `${tag}#${generic(el.id)}`;
  const type = el.getAttribute("type");
  return type ? `${tag}[type=${type}]` : tag;
}
/** Stable, locale-free name: the element and its nearest named ancestor. */
export function selectorOf(el: Element): string {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (p.classList.length || p.hasAttribute("data-test") || p.hasAttribute("data-testid"))
      return `${own(p)} ${own(el)}`;
  }
  return own(el);
}

function visuallyHidden(el: Element): boolean {
  const r = el.getBoundingClientRect();
  return r.width <= 1 && r.height <= 1;
}
function visible(el: Element): boolean {
  if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false;
  if (el.closest("[inert]")) return false;
  for (let p: Element | null = el; p && p !== document.body; p = p.parentElement)
    if (visuallyHidden(p) && style(p).overflow !== "visible") return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

const openDialog = () =>
  [...document.querySelectorAll<HTMLDialogElement>("dialog[open]")]
    .filter((d) => d.matches(":modal"))
    .at(-1);
/** An open menu that lies over the page (scenario.popup.overlay): the only thing in use then. */
let overlay: string | null = null;
/** What the user can work with now: the top modal dialog, else an open menu, else the page. */
const topLayer = (): Element | null =>
  openDialog() ?? (overlay === null ? null : document.querySelector(overlay));
const activeLayer = (): Element => topLayer() ?? document.body;

/**
 * Hides the page behind a dialog or menu from collectLayoutIssues for the time of the call. It
 * knows no layers and would compare their content with the covered page.
 */
function withoutBackground<T>(run: () => T): T {
  const changed: Element[] = [];
  for (let el = topLayer(); el && el !== document.body; el = el.parentElement)
    for (const sibling of el.parentElement?.children ?? [])
      if (sibling !== el && !sibling.hasAttribute("inert")) {
        sibling.setAttribute("inert", "");
        changed.push(sibling);
      }
  try {
    return run();
  } finally {
    changed.forEach((el) => el.removeAttribute("inert"));
  }
}

/**
 * collectLayoutIssues asks for the same few styles once per pair of elements; on long lists that is
 * most of the run time. It gets a window whose styles are read once per element and call.
 */
function cachingWindow(): Window {
  const cache = new Map<Element, CSSStyleDeclaration>();
  const cached = (el: Element) => {
    let entry = cache.get(el);
    if (!entry) {
      const { display, visibility, opacity, position, overflowX, overflowY, textOverflow } =
        style(el);
      entry = {
        display,
        visibility,
        opacity,
        position,
        overflowX,
        overflowY,
        textOverflow,
      } as CSSStyleDeclaration;
      cache.set(el, entry);
    }
    return entry;
  };
  return { document, getComputedStyle: cached } as unknown as Window;
}

function baseIssues(): RawIssue[] {
  const strip = (s: string) => generic(s.replace(/ ".*$/s, "").replace(/#[«_:]?r[^. ]*/g, ""));
  const toast = (name?: string) => /toast/.test(name ?? "");
  return (
    withoutBackground(() => collectLayoutIssues(cachingWindow()))
      // a toast lies over the page by design; what it hides is counted once by reachIssues
      .filter((i) => i.kind !== "overlap" || toast(i.selector) === toast(i.other))
      .map((i) => ({
        kind: i.kind,
        selector: strip(i.selector),
        detail: i.detail,
        ...(i.other ? { other: strip(i.other) } : {}),
        text: / "([^"]*)"/.exec(i.selector)?.[1] ?? "",
      }))
  );
}

function textNodes(root: Element): { node: Text; parent: Element }[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const found: { node: Text; parent: Element }[] = [];
  const seen = new Map<Element, boolean>();
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const parent = node.parentElement;
    if (!parent || !node.data.trim() || parent.closest("svg, option, script, style")) continue;
    let ok = seen.get(parent);
    if (ok === undefined) seen.set(parent, (ok = visible(parent)));
    if (ok) found.push({ node, parent });
  }
  return found;
}
function rectOf(node: Text): Box | null {
  const range = document.createRange();
  range.selectNodeContents(node);
  const rects = [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5);
  if (!rects.length) return null;
  return {
    left: Math.min(...rects.map((r) => r.left)),
    right: Math.max(...rects.map((r) => r.right)),
    top: Math.min(...rects.map((r) => r.top)),
    bottom: Math.max(...rects.map((r) => r.bottom)),
  };
}
const transparent = (color: string) => color === "transparent" || /, 0\)$/.test(color);
/** A box the user sees as one: a control, or anything with a border or a background of its own. */
function isPaintedBox(el: Element): boolean {
  if (el.matches(CONTROLS)) return true;
  const s = style(el);
  if (s.display === "inline" || s.display === "contents") return false;
  return !transparent(s.backgroundColor) || parseFloat(s.borderLeftWidth) > 0;
}
const animates = (el: Element) =>
  el.getAnimations({ subtree: true }).some((a) => a.playState === "running");

/** Text and icons against the box that should hold them, and against what cuts them off. */
function contentIssues(layer: Element): RawIssue[] {
  const issues: RawIssue[] = [];
  const contents = [
    ...textNodes(layer).map(({ node, parent }) => ({ el: parent, box: rectOf(node), icon: false })),
    ...[...layer.querySelectorAll(":is(button, a, [role=button]) :is(svg, img)")]
      .filter(visible)
      .map((el) => ({ el, box: el.getBoundingClientRect() as Box, icon: true })),
  ];
  for (const { el, box, icon } of contents) {
    if (!box) continue;
    for (let p: Element | null = el; p && p !== document.body; p = p.parentElement) {
      const s = style(p);
      const r = p.getBoundingClientRect();
      const scrolls = /(auto|scroll)/.test(s.overflowX + s.overflowY);
      const outX = Math.max(box.right - r.right, r.left - box.left);
      const cutX = /(hidden|clip)/.test(s.overflowX) && outX > TEXT_TOLERANCE;
      const cutY = /(hidden|clip)/.test(s.overflowY) && box.bottom > r.bottom + TEXT_TOLERANCE + 1;
      if (cutX || cutY) {
        const ellipsis = s.textOverflow === "ellipsis" || s.webkitLineClamp !== "none";
        // Truncation with an ellipsis is judged by truncationIssues; a running marquee shows it all.
        if (!ellipsis && !animates(p)) {
          const amount = round(cutX ? outX : box.bottom - r.bottom);
          issues.push({
            kind: cutX ? "text-cut-horizontal" : "text-cut-vertical",
            selector: selectorOf(p),
            detail: `${amount}px of the content is cut off`,
            text: textOf(el),
            amount,
          });
        }
        break;
      }
      if (scrolls) break; // the rest is reachable by scrolling
      if (!isPaintedBox(p)) continue;
      const over = Math.max(
        r.left - box.left,
        box.right - r.right,
        // above and below the letters a line has about a quarter of the font size of empty room
        icon
          ? 0
          : Math.max(r.top - box.top, box.bottom - r.bottom) - parseFloat(style(el).fontSize) / 4
      );
      const control = p.matches(CONTROLS);
      if (over > (icon ? 1 : TEXT_TOLERANCE)) {
        issues.push({
          kind: control ? "control-overflow" : "box-overflow",
          selector: selectorOf(p),
          detail:
            `content ${round(box.left)}..${round(box.right)} x ${round(box.top)}..${round(box.bottom)}, ` +
            `box ${round(r.left)}..${round(r.right)} x ${round(r.top)}..${round(r.bottom)}`,
          text: textOf(p),
          amount: round(over),
        });
      } else if (control && !icon) {
        const into = Math.max(
          r.left + parseFloat(s.paddingLeft) - box.left,
          box.right - (r.right - parseFloat(s.paddingRight))
        );
        if (into > TEXT_TOLERANCE + 2 && s.display !== "inline")
          issues.push({
            kind: "control-padding-eaten",
            selector: selectorOf(p),
            detail: `text runs ${round(into)}px into the control's padding`,
            text: textOf(p),
            amount: round(into),
          });
      }
      break;
    }
  }
  return issues;
}

/**
 * Text in too little room: a word split over two lines without a hyphen, or a column of a few
 * letters per line. Very long compounds and names must break somewhere, they do not count.
 */
function narrowText(layer: Element): RawIssue[] {
  const issues: RawIssue[] = [];
  const japanese = document.documentElement.lang.startsWith("ja"); // breaks anywhere, and is denser
  for (const { node, parent } of textNodes(layer)) {
    if (parent.closest("code, pre, .ui-mono")) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    // Lines a clamp cuts off are not on screen; truncationIssues reports them.
    const end = parent.getBoundingClientRect().bottom + TEXT_TOLERANCE;
    const lineTops = () =>
      new Set([...range.getClientRects()].filter((r) => r.top < end).map((r) => Math.round(r.top)));
    const lines = lineTops().size;
    if (lines < 2) continue;
    const base = { selector: selectorOf(parent), text: textOf(parent) };
    const length = node.data.trim().length;
    const clamped = style(parent).webkitLineClamp !== "none";
    if (!clamped && lines >= 5 && length / lines < (japanese ? 6 : 12))
      issues.push({
        ...base,
        kind: "text-column-too-narrow",
        detail: `${length} characters on ${lines} lines, ${round(parent.getBoundingClientRect().width)}px wide`,
        amount: lines,
      });
    if (japanese || style(parent).hyphens === "auto") continue;
    for (const m of node.data.matchAll(/[\p{L}\p{N}]{5,}/gu)) {
      if (m[0].length > 20) continue;
      range.setStart(node, m.index);
      range.setEnd(node, m.index + m[0].length);
      const tops = lineTops();
      if (tops.size < 2) continue;
      issues.push({
        ...base,
        kind: "word-broken",
        detail: `"${m[0]}" is split over ${tops.size} lines`,
        amount: tops.size,
      });
      break;
    }
  }
  return issues;
}

/** Shortened text: is the full text available, and also without a mouse? */
function truncationIssues(layer: Element): RawIssue[] {
  const issues: RawIssue[] = [];
  for (const el of layer.querySelectorAll("*")) {
    const s = style(el);
    const clamp = s.webkitLineClamp !== "none" && el.scrollHeight > el.clientHeight + 2;
    const dots = s.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1;
    if ((!clamp && !dots) || el.matches("input, select") || !visible(el) || !textOf(el)) continue;
    const full = textOf(el);
    let titled = false;
    for (let p: Element | null = el; p && p !== layer; p = p.parentElement)
      if (p.getAttribute("title")?.replace(/\s+/g, " ").startsWith(full.slice(0, 40)))
        titled = true;
    issues.push({
      kind: titled ? "truncated-title-only" : "truncated-no-full-text",
      selector: selectorOf(el),
      detail: titled
        ? "full text only in a title tooltip (not on touch, not by keyboard)"
        : "no way to read the full text",
      text: full,
      amount: clamp ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth,
    });
  }
  return issues;
}

const effectiveTarget = (el: Element): Element[] => {
  if (!el.matches('input[type="checkbox"], input[type="radio"], [role="switch"]')) return [el];
  return [el, ...((el as HTMLInputElement).labels ?? [])];
};
const union = (boxes: Box[]): Box => ({
  left: Math.min(...boxes.map((b) => b.left)),
  right: Math.max(...boxes.map((b) => b.right)),
  top: Math.min(...boxes.map((b) => b.top)),
  bottom: Math.max(...boxes.map((b) => b.bottom)),
});
const inlineLink = (el: Element) => el.tagName === "A" && style(el).display === "inline";

const isPinned = (el: Element): Element | null => {
  for (let p: Element | null = el; p && p !== document.body; p = p.parentElement)
    if (/^(fixed|sticky)$/.test(style(p).position) && p.tagName !== "DIALOG") return p;
  return null;
};

/**
 * Scrolls every control into view and looks at what is on top of it there: a control nobody can
 * click is under a pinned bar, under another element, or outside of what can be scrolled to.
 * Measures the target size at the same time, because hit testing needs the control on screen.
 */
function reachIssues(layer: Element): RawIssue[] {
  const issues: RawIssue[] = [];
  const scrollers = [...document.querySelectorAll("*")].filter((e) => e.scrollTop || e.scrollLeft);
  const before = scrollers.map((e) => [e, e.scrollTop, e.scrollLeft] as const);
  const touched = new Set<Element>();
  const underToast: string[] = [];
  for (const el of layer.querySelectorAll(CONTROLS)) {
    if (!visible(el) || style(el).pointerEvents === "none") continue;
    if (el.matches(".skip-link:not(:focus)")) continue; // off screen until focused, see shell-skip-link
    if (style(el).opacity === "0" && !(el as HTMLInputElement).labels?.length) continue;
    const parts = effectiveTarget(el).filter(visible);
    el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    for (let p = el.parentElement; p; p = p.parentElement)
      if (p.scrollTop || p.scrollLeft) touched.add(p);
    const r = union(parts.map((p) => p.getBoundingClientRect()));
    const cx = (r.left + r.right) / 2;
    const cy = (r.top + r.bottom) / 2;
    const isHit = (x: number, y: number) => {
      const hit = document.elementFromPoint(x, y);
      return !!hit && parts.some((p) => p.contains(hit));
    };
    const base = {
      selector: selectorOf(el),
      text: textOf(el) || el.getAttribute("aria-label") || "",
    };
    if (cx < 0 || cy < 0 || cx > innerWidth || cy > innerHeight) {
      issues.push({
        ...base,
        kind: openDialog() ? "dialog-control-unreachable" : "control-unreachable",
        detail: `centre ${round(cx)},${round(cy)} stays outside ${innerWidth}x${innerHeight}`,
      });
      continue;
    }
    // Text that wraps leaves the middle of an inline link empty: test its first line instead.
    const line = inlineLink(el) ? el.getClientRects()[0] : undefined;
    const [px, py] = line ? [line.left + line.width / 2, line.top + line.height / 2] : [cx, cy];
    if (!isHit(px, py)) {
      const top = document.elementFromPoint(px, py);
      const bar = top && isPinned(top);
      if (top?.closest(".toast")) {
        // A toast that stays makes room (useToastRoom): the control may be clear further down
        el.scrollIntoView({ block: "start", inline: "center", behavior: "instant" });
        const now = (line ? el : (parts[0] ?? el)).getBoundingClientRect();
        if (!isHit((now.left + now.right) / 2, (now.top + now.bottom) / 2))
          underToast.push(base.text);
      } else if (top && !top.contains(el))
        issues.push({
          ...base,
          kind: bar ? "covered-by-pinned" : "covered",
          other: selectorOf(bar ?? top),
          detail: `not clickable even when scrolled to the middle of the screen`,
        });
      continue;
    }
    if (inlineLink(el)) {
      if (r.bottom - r.top < 24)
        issues.push({
          ...base,
          kind: "target-inline-link",
          detail: `text link ${round(r.right - r.left)}x${round(r.bottom - r.top)}`,
        });
      continue;
    }
    // A small box may still have a large hit area (pseudo-element, padding of the label).
    const reach = TARGET_MIN / 2 - 0.5;
    const width = r.right - r.left;
    const height = r.bottom - r.top;
    const wide = width >= TARGET_MIN - 0.5 || (isHit(cx - reach, cy) && isHit(cx + reach, cy));
    const high = height >= TARGET_MIN - 0.5 || (isHit(cx, cy - reach) && isHit(cx, cy + reach));
    if (!wide || !high)
      issues.push({
        ...base,
        kind: Math.min(width, height) < 24 ? "target-under-24" : "target-under-44",
        detail: `${round(width)}x${round(height)}`,
        amount: round(TARGET_MIN - Math.min(width, height)),
      });
  }
  // One entry for the toast, for all controls that no scrolling brings out from under it.
  if (underToast.length)
    issues.push({
      kind: "covered-by-toast",
      selector: ".toast",
      detail: `${underToast.length} controls stay under the toast: ${underToast.join(" | ")}`.slice(
        0,
        300
      ),
      amount: underToast.length,
    });
  touched.forEach((e) => e.scrollTo({ top: 0, left: 0, behavior: "instant" }));
  before.forEach(([e, top, left]) => e.scrollTo({ top, left, behavior: "instant" }));
  return issues;
}

function spacingIssues(layer: Element): RawIssue[] {
  const issues: RawIssue[] = [];
  const targets = [...layer.querySelectorAll(CONTROLS)]
    .filter((el) => visible(el) && !inlineLink(el))
    .map((el) => ({
      el,
      pinned: isPinned(el),
      box: union(
        effectiveTarget(el)
          .filter(visible)
          .map((p) => p.getBoundingClientRect())
      ),
    }));
  for (let i = 0; i < targets.length; i++)
    for (let j = i + 1; j < targets.length; j++) {
      const a = targets[i]!;
      const b = targets[j]!;
      if (a.el.contains(b.el) || b.el.contains(a.el) || a.pinned !== b.pinned) continue;
      const dx = Math.max(a.box.left, b.box.left) - Math.min(a.box.right, b.box.right);
      const dy = Math.max(a.box.top, b.box.top) - Math.min(a.box.bottom, b.box.bottom);
      if (dx > 0 && dy > 0) continue; // diagonal neighbours
      const gap = Math.max(dx, dy);
      if (gap >= TARGET_GAP - 0.5 || gap < -1) continue; // overlaps are the overlap check's job
      const kin = own(a.el) === own(b.el) && gap <= 2;
      issues.push({
        // Segments and stacked list rows touch on purpose: listed apart, so they can be judged once.
        kind: kin ? "target-gap-joined" : "target-gap",
        selector: selectorOf(a.el),
        other: selectorOf(b.el),
        detail: `gap ${round(gap)}px`,
        text: `${textOf(a.el)} | ${textOf(b.el)}`,
        amount: round(TARGET_GAP - gap),
      });
    }
  return issues;
}

/** Room left for scrolling content between the pinned parts. */
function roomIssues(layer: Element): RawIssue[] {
  const issues: RawIssue[] = [];
  for (const el of layer.querySelectorAll("*")) {
    if (!/(auto|scroll)/.test(style(el).overflowY) || el.scrollHeight <= el.clientHeight + 4)
      continue;
    if (el.matches("textarea, pre") || !visible(el)) continue;
    const { top, height } = el.getBoundingClientRect();
    const bottom = top + height;
    let free = Math.min(height, innerHeight);
    for (const bar of el.querySelectorAll("*")) {
      const s = style(bar);
      if (s.position !== "sticky" && s.position !== "fixed") continue;
      const b = bar.getBoundingClientRect();
      if (b.top <= top + 1 || b.bottom >= bottom - 1)
        free -= Math.max(0, Math.min(b.bottom, bottom) - Math.max(b.top, top));
    }
    if (free < Math.min(120, innerHeight * 0.4))
      issues.push({
        kind: "scroll-area-too-small",
        selector: selectorOf(el),
        detail: `${round(free)}px of ${innerHeight}px left for ${el.scrollHeight}px of content`,
        amount: round(120 - free),
      });
  }
  return issues;
}

/**
 * Scrolling into nothing: an area that scrolls further than its visible content reaches. The usual
 * cause is a visually hidden element without a positioned parent; the dialog then slides away.
 */
function emptyScrollIssues(layer: Element): RawIssue[] {
  const issues: RawIssue[] = [];
  const isScroller = (el: Element) => /(auto|scroll)/.test(style(el).overflowY);
  const dialog = openDialog();
  const scrollers = [...layer.querySelectorAll("*")].filter(
    (el) => isScroller(el) && el.scrollHeight > el.clientHeight + 8 && visible(el)
  );
  if (!dialog) scrollers.push(...[document.scrollingElement].filter((e) => e !== null));
  for (const el of scrollers) {
    if (el.matches("textarea, select") || el.scrollHeight <= el.clientHeight + 8) continue;
    const top = el.getBoundingClientRect().top - el.scrollTop;
    let bottom = 0;
    const visit = (parent: Element) => {
      for (const child of parent.children) {
        if (visuallyHidden(child) || style(child).display === "none") continue;
        bottom = Math.max(bottom, child.getBoundingClientRect().bottom - top);
        // the overflow of <body> belongs to the window: body itself clips nothing
        if (child === document.body || style(child).overflowY === "visible") visit(child);
      }
    };
    visit(el);
    const blank = el.scrollHeight - bottom - parseFloat(style(el).paddingBottom);
    if (bottom > 0 && blank > 24)
      issues.push({
        kind: "empty-scroll-space",
        selector: selectorOf(el),
        detail: `scrolls ${round(blank)}px further than its content`,
        amount: round(blank),
      });
  }
  return issues;
}

/** Text that touches the edge of the screen: its container lost the side padding. */
function edgeIssues(layer: Element): RawIssue[] {
  const issues: RawIssue[] = [];
  const width = document.documentElement.clientWidth;
  for (const { node, parent } of textNodes(layer)) {
    const box = rectOf(node);
    if (!box || box.bottom < 0 || box.top > innerHeight) continue;
    const gap = Math.min(box.left, width - box.right);
    if (gap < -TEXT_TOLERANCE || gap >= 6) continue; // beyond the edge is edge-overflow
    // Text that scrolls sideways (code, the station name) passes the edge by design.
    let sideways = false;
    for (let p: Element | null = parent; p && p !== document.body; p = p.parentElement)
      sideways ||= style(p).overflowX !== "visible" && p.scrollWidth > p.clientWidth + 1;
    if (sideways) continue;
    issues.push({
      kind: "text-at-screen-edge",
      selector: selectorOf(parent),
      detail: `${round(gap)}px from the edge of the screen`,
      text: textOf(parent),
      amount: round(6 - gap),
    });
  }
  return issues;
}

function typographyIssues(layer: Element, tokensDoubled: boolean): RawIssue[] {
  const issues: RawIssue[] = [];
  const root = style(document.documentElement);
  const tokens = new Set<string>();
  for (const name of FONT_TOKENS) tokens.add(root.getPropertyValue(name).trim());
  const seen = new Set<string>();
  const report = (kind: string, el: Element, detail: string) => {
    const key = kind + selectorOf(el);
    if (!seen.has(key)) issues.push({ kind, selector: selectorOf(el), detail, text: textOf(el) });
    seen.add(key);
  };
  for (const { parent } of textNodes(layer)) {
    const size = style(parent).fontSize;
    if (!tokens.has(size)) report("font-size-off-token", parent, size);
  }
  if (!tokensDoubled)
    for (const el of layer.querySelectorAll("input, select, textarea")) {
      if (el.matches('[type="checkbox"], [type="radio"]') || !visible(el)) continue;
      if (parseFloat(style(el).fontSize) < 16)
        report("input-font-under-16", el, `${style(el).fontSize} (iOS zooms the page on focus)`);
    }
  return issues;
}
const FONT_TOKENS = [
  ...["2xs", "xs", "small", "md", "body", "lg", "h3", "xl", "h2", "2xl", "h1", "hero", "herolg"],
  ...["glyphsm", "glyphmd", "glyphlg", "glyphxl"],
].map((n) => `--fs-${n}`);

/** Structure rules of docs/design/DESIGN_RULES.md that a machine can decide. */
function designIssues(layer: Element): RawIssue[] {
  const issues: RawIssue[] = [];
  const primary = [...layer.querySelectorAll(".btn-primary")].filter(visible);
  if (primary.length > 1)
    issues.push({
      kind: "several-primary-buttons",
      selector: selectorOf(primary[1]!),
      detail: `${primary.length} primary buttons: ${primary.map(textOf).join(" | ")}`.slice(0, 200),
      amount: primary.length,
    });
  const toast = document.querySelector(".toast");
  if (toast && openDialog())
    issues.push({
      kind: "toast-behind-dialog",
      selector: ".toast",
      detail: "the toast lies under the modal dialog's backdrop and cannot be used",
      text: textOf(toast),
    });
  // React keeps the handlers on the node; a click handler on a plain element has no keyboard way.
  for (const el of layer.querySelectorAll("div, span, li, p, img, section, article")) {
    const key = Object.keys(el).find((k) => k.startsWith("__reactProps$"));
    const props = key ? (el as unknown as Record<string, { onClick?: unknown }>)[key] : undefined;
    if (!props?.onClick || !visible(el) || el.hasAttribute("role") || el.hasAttribute("tabindex"))
      continue;
    issues.push({
      kind: "click-without-keyboard",
      selector: selectorOf(el),
      detail: "click handler on an element without role and focus",
      text: textOf(el),
    });
  }
  return issues;
}

/** With "reduce motion" nothing may move; colour fades are fine. */
function motionIssues(layer: Element): RawIssue[] {
  return document
    .getAnimations()
    .filter((a) => a.playState === "running" && a.effect instanceof KeyframeEffect)
    .flatMap((a) => {
      const effect = a.effect as KeyframeEffect;
      const moves = effect
        .getKeyframes()
        .some((k) =>
          ["transform", "translate", "rotate", "scale", "left", "top", "width"].some((p) => p in k)
        );
      const target = effect.target;
      if (!moves || !target || !layer.contains(target) || !visible(target)) return [];
      return [
        {
          kind: "motion-not-reduced",
          selector: own(target),
          detail: `animation ${a instanceof CSSAnimation ? a.animationName : a.id || "script"} still moves`,
        },
      ];
    });
}

/** In forced colours backgrounds and shadows go: a chosen element must still differ from its siblings. */
function forcedColorIssues(layer: Element): RawIssue[] {
  const issues: RawIssue[] = [];
  const ON =
    '[aria-pressed="true"], [aria-current]:not([aria-current="false"]), [aria-selected="true"], [aria-checked="true"]';
  const look = (el: Element) => {
    const parts = [el, el.firstElementChild, el.lastElementChild].filter((e) => e !== null);
    const of = (e: Element, pseudo?: string) => {
      const s = getComputedStyle(e, pseudo);
      return [
        s.backgroundColor,
        s.color,
        s.borderTopColor,
        s.borderTopWidth,
        s.borderTopStyle,
        s.outlineStyle,
        s.content,
        s.fontWeight,
      ].join();
    };
    return parts.map((e) => of(e) + of(e, "::before") + of(e, "::after")).join("|");
  };
  for (const el of layer.querySelectorAll(ON)) {
    // The wizard strip fills up to the current step in every colour mode; the step is named in words.
    if (!visible(el) || el.matches(".progress-segment")) continue;
    const siblings = [...(el.parentElement?.parentElement?.querySelectorAll(el.tagName) ?? [])];
    const off = siblings.find(
      (s) =>
        s !== el &&
        !s.matches(ON) &&
        !/--(on|active|selected)\b/.test(s.className) && // on without an ARIA state, like "repeat"
        visible(s) &&
        s.classList[0] === el.classList[0]
    );
    if (off && look(off) === look(el))
      issues.push({
        kind: "forced-colors-state-lost",
        selector: selectorOf(el),
        detail: "the chosen element looks like the others",
        text: textOf(el),
      });
  }
  for (const el of layer.querySelectorAll("button.btn, input, select, textarea, .ui-card")) {
    if (!visible(el) || el.matches(".btn-ghost, [type=checkbox], [type=radio], [role=switch]"))
      continue;
    if (parseFloat(style(el).borderTopWidth) === 0 && parseFloat(style(el).borderBottomWidth) === 0)
      issues.push({
        kind: "forced-colors-no-edge",
        selector: selectorOf(el),
        detail: "no border: its shape disappears with the background",
        text: textOf(el),
      });
  }
  return issues;
}

function run(options: { profile: string; overlay: string | null }): RawIssue[] {
  overlay = options.overlay;
  const layer = activeLayer();
  const doubled = options.profile === "text200";
  return [
    ...baseIssues(),
    ...contentIssues(layer),
    ...narrowText(layer),
    ...truncationIssues(layer),
    ...reachIssues(layer),
    ...spacingIssues(layer),
    ...roomIssues(layer),
    ...emptyScrollIssues(layer),
    ...edgeIssues(layer),
    ...typographyIssues(layer, doubled),
    ...designIssues(layer),
    ...(options.profile === "motion" ? motionIssues(layer) : []),
    ...(options.profile === "forced" ? forcedColorIssues(layer) : []),
  ];
}

/** Longer animations are content (the scrolling station name), not a transition. */
const LONGEST_TRANSITION = 1000;

/**
 * Lets the page lay out and jumps to the end of every transition, so each cell measures a state at
 * rest. Waiting would not do: framer-motion starts its animations at the app's clock, which is
 * ahead of the browser's timeline after an advance(), and they would hang in their first frame.
 */
async function settle(): Promise<void> {
  const frame = () => new Promise<void>((done) => window.__audit.raf(() => done()));
  await frame();
  await frame();
  for (let round = 0; round < 3; round++) {
    const transitions = document
      .getAnimations()
      .filter(
        (a) =>
          a.playState === "running" &&
          Number(a.effect?.getComputedTiming().endTime ?? 0) <= LONGEST_TRANSITION
      );
    if (transitions.length === 0) return;
    transitions.forEach((a) => a.finish());
    await frame(); // the end of one may start the next
  }
}

interface I18n {
  language: string;
  changeLanguage: (lang: string) => Promise<unknown>;
}
/** The app's i18n object, found in the hook state of its own components. */
function findI18n(): I18n | null {
  const isI18n = (v: unknown): v is I18n =>
    typeof v === "object" && v !== null && "changeLanguage" in v && "language" in v;
  for (const el of document.querySelectorAll("#root *")) {
    const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
    let fiber = key ? (el as unknown as Record<string, unknown>)[key] : null;
    for (let depth = 0; fiber && depth < 12; depth++) {
      const f = fiber as { memoizedState?: unknown; return?: unknown };
      let hook = f.memoizedState as { memoizedState?: unknown; next?: unknown } | null | undefined;
      for (let i = 0; hook && typeof hook === "object" && i < 25; i++) {
        const value = hook.memoizedState;
        const candidates = Array.isArray(value) ? value : [value];
        for (const c of candidates) {
          if (isI18n(c)) return c;
          if (typeof c === "object" && c !== null && "i18n" in c && isI18n(c.i18n)) return c.i18n;
        }
        hook = hook.next as typeof hook;
      }
      fiber = f.return;
    }
  }
  return null;
}
let i18n: I18n | null = null;
async function setLanguage(lang: string): Promise<boolean> {
  i18n ??= findI18n();
  if (!i18n) return false;
  await i18n.changeLanguage(lang);
  await settle();
  return true;
}

export interface Phrase {
  /** The German text as a pattern, its placeholders as groups, and the translation with $1, $2 … */
  pattern: string;
  /** Longest fixed part: a quick test before the pattern. */
  part: string;
  translation: string;
}
const germanText = new Map<Text, string>();
/**
 * Some states keep their message as text (a toast, a stored error), so it stays German when the
 * language changes. A user who sees such a state in another language has it in that language: the
 * text is exchanged in place. Returns the number of exchanged texts.
 */
function translateLeftovers(phrases: Phrase[]): number {
  let exchanged = 0;
  for (const { node } of textNodes(document.body)) {
    const german = germanText.get(node) ?? node.data;
    let text = german;
    for (const { part, pattern, translation } of phrases)
      if (text.includes(part)) text = text.replace(new RegExp(pattern), translation);
    if (text === german) continue;
    germanText.set(node, german);
    node.data = text;
    exchanged++;
  }
  return exchanged;
}
function restoreGerman() {
  germanText.forEach((german, node) => (node.data = german));
  germanText.clear();
}

/** Text-only zoom: every size token doubled, as a browser's text zoom would do. */
function doubleText(on: boolean) {
  const root = document.documentElement;
  for (const name of FONT_TOKENS) root.style.removeProperty(name);
  if (!on) return;
  for (const name of FONT_TOKENS) {
    const value = parseFloat(style(root).getPropertyValue(name));
    root.style.setProperty(name, `${value * 2}px`);
  }
}
/** Share of visible texts that grow with the root font size (the browser's text size setting). */
function textFollowsRootSize(): { total: number; grown: number } {
  const root = document.documentElement;
  const parents = [...new Set(textNodes(document.body).map((t) => t.parent))];
  const before = parents.map((p) => parseFloat(style(p).fontSize));
  root.style.fontSize = "200%";
  const grown = parents.filter((p, i) => parseFloat(style(p).fontSize) > before[i]! * 1.5).length;
  root.style.fontSize = "";
  return { total: parents.length, grown };
}

/* ---------- focus walk ---------- */

const focusLook = (el: Element): string => {
  // The ring may be drawn on the wrapper, on a part (slider thumb) or next to a hidden native input.
  const parts = [
    el,
    el.parentElement,
    el.nextElementSibling,
    el.closest("label"),
    ...[...el.children].slice(0, 6),
  ];
  return parts
    .map((p) => {
      if (!p) return "";
      const s = style(p);
      const after = getComputedStyle(p, "::after");
      return [
        s.outlineStyle === "none" ? "" : s.outlineWidth + s.outlineColor,
        s.boxShadow,
        s.borderTopColor + s.borderTopWidth,
        s.backgroundColor,
        after.boxShadow + after.outlineStyle + after.borderTopColor,
      ].join(";");
    })
    .join("|");
};

export interface FocusStop {
  selector: string;
  text: string;
  isBody: boolean;
  repeated: boolean;
  outsideDialog: boolean;
  /** Position in the scrolled content, for the order check. */
  box: Box;
  /** The scrolling area it belongs to; "" for a fixed element. Positions compare only inside one. */
  scroller: string;
  obscured: string | null;
}
let previousStop: { el: Element; focused: string } | null = null;
let visited = new Set<Element>();
const lost: RawIssue[] = [];

function startFocusWalk() {
  previousStop = null;
  visited = new Set();
  lost.length = 0;
  const dialog = openDialog();
  (document.activeElement as HTMLElement | null)?.blur();
  document.querySelectorAll("main, .dlg-body, .rs-scroll").forEach((e) => (e.scrollTop = 0));
  // start before the first control of the layer
  const start = dialog ?? document.body;
  start.setAttribute("tabindex", "-1");
  start.focus({ preventScroll: true });
  start.removeAttribute("tabindex");
}

async function focusStop(): Promise<FocusStop> {
  // WebKit scrolls to the new focus with its next frames, not with the key
  for (let i = 0; i < 2; i++) await new Promise<void>((done) => window.__audit.raf(() => done()));
  const el = document.activeElement ?? document.body;
  if (previousStop && previousStop.el !== el) {
    if (focusLook(previousStop.el) === previousStop.focused && visible(previousStop.el))
      lost.push({
        kind: "focus-invisible",
        selector: selectorOf(previousStop.el),
        detail: "looks the same with and without focus",
        text: textOf(previousStop.el),
      });
  }
  const isBody = el === document.body || el === document.documentElement || el === openDialog();
  const repeated = visited.has(el);
  visited.add(el);
  previousStop = isBody ? null : { el, focused: focusLook(el) };
  const r = union(effectiveTarget(el).map((p) => p.getBoundingClientRect()));
  let sx = 0;
  let sy = 0;
  let scroller = el.closest(".toast") ? "" : "page";
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (scroller === "page" && /(auto|scroll)/.test(style(p).overflowY)) scroller = selectorOf(p);
    sx += p.scrollLeft;
    sy += p.scrollTop;
  }
  let obscured: string | null = null;
  if (!isBody) {
    const points = [0.5, 0.15, 0.85].flatMap((fx) =>
      [0.5, 0.15, 0.85].map(
        (fy) => [r.left + (r.right - r.left) * fx, r.top + (r.bottom - r.top) * fy] as const
      )
    );
    const parts = effectiveTarget(el);
    const hits = points.map(([x, y]) => document.elementFromPoint(x, y));
    if (!hits.some((h) => h && (parts.some((p) => p.contains(h)) || h.contains(el)))) {
      const cover = hits.find((h) => h);
      obscured = cover ? selectorOf(isPinned(cover) ?? cover) : "outside the screen";
    }
  }
  const dialog = openDialog();
  return {
    selector: selectorOf(el),
    text: textOf(el) || el.getAttribute("aria-label") || "",
    isBody,
    repeated,
    outsideDialog: !!dialog && !isBody && !dialog.contains(el),
    box: { left: r.left + sx, right: r.right + sx, top: r.top + sy, bottom: r.bottom + sy },
    scroller,
    obscured,
  };
}

/** After the walk: rings that never showed, and controls Tab never reached. */
function endFocusWalk(complete: boolean): RawIssue[] {
  if (!complete) return [...lost];
  const missed = [...activeLayer().querySelectorAll(FOCUSABLE)].filter((el) => {
    if (visited.has(el) || !visible(el) || el.matches(":disabled, [aria-disabled=true]"))
      return false;
    if ((el as HTMLElement).tabIndex < 0) {
      // Roving tabindex: another member of the group takes the focus.
      const group = el.closest(
        '[role="menu"], [role="listbox"], [role="radiogroup"], [role="tablist"], [role="group"], fieldset.si-b'
      );
      return !group || ![...visited].some((v) => group.contains(v));
    }
    // One stop per radio group is correct.
    if (el instanceof HTMLInputElement && el.type === "radio")
      return ![...visited].some((v) => v instanceof HTMLInputElement && v.name === el.name);
    return true;
  });
  return [
    ...lost,
    ...missed.map((el) => ({
      // tabindex=-1 is a decision of the author: listed apart, to check that there is another way
      kind: (el as HTMLElement).tabIndex < 0 ? "taken-out-of-tab-order" : "not-reached-by-tab",
      selector: selectorOf(el),
      detail: "visible and enabled, but no Tab stop",
      text: textOf(el),
    })),
  ];
}

/** Where the focus is after a dialog closed, compared with the element that opened it. */
function focusAfterClose(): { returned: boolean; now: string; opener: string } {
  const opener = window.__audit.openers.at(-1);
  const active = document.activeElement;
  return {
    returned: !!active && active !== document.body && (!opener?.isConnected || opener === active),
    now: active ? selectorOf(active) : "nothing",
    opener: opener ? selectorOf(opener) : "unknown",
  };
}

const STALE_PROPS = [
  ...["display", "visibility", "position", "top", "color", "backgroundColor", "fontSize"],
  ...["fontWeight", "minHeight", "maxWidth", "rowGap", "columnGap", "flexWrap", "overflowY"],
  ...["Top", "Right", "Bottom", "Left"].flatMap((side) => [
    `padding${side}`,
    `margin${side}`,
    `border${side}Width`,
    `border${side}Color`,
  ]),
] as const;

/**
 * Styles the browser forgot to update: WebKit does not evaluate some :has() rules again when the
 * page changes (F-02). Compares every element before and after all rules were applied afresh. One
 * task without a frame in between, so no observer of the app sees the page without its styles.
 */
async function staleStyles(): Promise<RawIssue[]> {
  await settle(); // a transition on its way is not a forgotten style
  const elements = [...document.querySelectorAll("#root *, dialog[open] *")].filter(visible);
  const read = (el: Element) => {
    const s = style(el) as unknown as Record<string, string>;
    return STALE_PROPS.map((prop) => s[prop] ?? "");
  };
  const scrolled = [...document.querySelectorAll("*")]
    .filter((el) => el.scrollTop || el.scrollLeft)
    .map((el) => [el, el.scrollTop, el.scrollLeft] as const);
  const before = elements.map(read);
  const still = document.head.appendChild(document.createElement("style"));
  still.textContent = "*, ::before, ::after { transition: none !important; }";
  const sheets = [...document.styleSheets].filter((sheet) => sheet.ownerNode !== still);
  sheets.forEach((sheet) => (sheet.disabled = true));
  read(document.body);
  sheets.forEach((sheet) => (sheet.disabled = false));
  const after = elements.map(read);
  still.remove();
  scrolled.forEach(([el, top, left]) => el.scrollTo({ top, left, behavior: "instant" }));
  return elements.flatMap((el, i) => {
    if (animates(el)) return [];
    const changed = STALE_PROPS.flatMap((prop, k) =>
      before[i]![k] === after[i]![k] ? [] : [`${prop} ${before[i]![k]}, should be ${after[i]![k]}`]
    );
    if (!changed.length) return [];
    return [
      {
        kind: "stale-style",
        selector: selectorOf(el),
        detail: changed.join("; "),
        text: textOf(el),
      },
    ];
  });
}

const api = {
  run,
  staleStyles,
  settle,
  setLanguage,
  translateLeftovers,
  restoreGerman,
  doubleText,
  textFollowsRootSize,
  startFocusWalk,
  focusStop,
  endFocusWalk,
  focusAfterClose,
};
export type InPageApi = typeof api;
window.__checks = api;
