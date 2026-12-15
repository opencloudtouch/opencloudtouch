/**
 * Foundation audit (FOUND-01..06, 08, 11, 20, 30): global CSS rules for zoom, links, control borders,
 * forced colours, duplicated wizard primitives, danger text and badges.
 * Contrast is computed from the token values in index.css / ui-base.css (WCAG 2.x relative luminance).
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (rel: string) =>
  readFileSync(resolve(__dirname, "../../src", rel), "utf-8").replace(/\/\*[\s\S]*?\*\//g, "");

const indexCss = read("index.css");
const uiBase = read("ui-base.css");
const wizardBase = read("components/wizard/wizard-base.css");
const step4Css = read("components/wizard/Step4Backup.css");
const step5Css = read("components/wizard/Step5ConfigModification.css");

function token(name: string): string {
  const re = new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})\\s*;`);
  const hex = (uiBase.match(re) ?? indexCss.match(re))?.[1];
  if (!hex) throw new Error(`token ${name} not found`);
  return hex;
}

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi = 0, lo = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** body of the first rule whose selector list is exactly `selector` */
function rule(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`rule ${selector} not found`);
  return css.slice(start, css.indexOf("}", start));
}

function borderToken(body: string): string {
  const m = body.match(/border(?:-color)?:[^;]*var\((--[\w-]+)\)/);
  if (!m?.[1]) throw new Error(`no border token in ${body}`);
  return m[1];
}

const surfaces = { page: token("--color-bg-dark"), card: token("--color-bg-card") };

describe("FOUND-01 pinch-zoom", () => {
  it("no app-wide touch-action on html/body/#root", () => {
    expect(rule(indexCss, "body")).not.toMatch(/touch-action/);
    expect(indexCss).not.toMatch(/(?:^|[\s,])(?:html|#root)\s*\{[^}]*touch-action/);
  });
});

describe("FOUND-02 links in running text", () => {
  it("bare links get an underline and the link colour; classed links stay unstyled", () => {
    const bare = rule(indexCss, ":where(a:not([class]))");
    expect(bare).toMatch(/text-decoration:\s*underline/);
    expect(bare).toMatch(/color:\s*var\(--primary-text\)/);
    expect(rule(indexCss, ":where(a)")).toMatch(/text-decoration:\s*none/);
    expect(indexCss).not.toMatch(/(?:^|\n)a\s*\{/); // a plain `a {}` would outrank the :where() rule
  });

  it("the link colour has >= 4.5:1 on the page and the card", () => {
    for (const bg of Object.values(surfaces)) {
      expect(contrast(token("--primary-text"), bg)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("FOUND-03/04 control borders", () => {
  const cases: Array<[string, string, string]> = [
    ["ui-base .btn-secondary", uiBase, ".btn-secondary"],
    ["wizard .device-reboot-btn", wizardBase, ".device-reboot-btn"],
    ["wizard text inputs", wizardBase, ".config-input,\n.hosts-input,\n.ntp-input"],
  ];

  it.each(cases)("%s: resting border >= 3:1 on page and card", (_label, css, selector) => {
    const hex = token(borderToken(rule(css, selector)));
    for (const bg of Object.values(surfaces)) {
      expect(contrast(hex, bg)).toBeGreaterThanOrEqual(3);
    }
  });

  it("disabled secondary buttons have a weaker border than enabled ones", () => {
    const enabled = token(borderToken(rule(uiBase, ".btn-secondary")));
    const disabled = token(borderToken(rule(uiBase, ".btn-secondary:disabled")));
    const reboot = token(
      borderToken(rule(wizardBase, ".device-reboot-btn:disabled:not(.device-reboot-btn--sent)"))
    );
    for (const bg of Object.values(surfaces)) {
      expect(contrast(disabled, bg)).toBeLessThan(contrast(enabled, bg));
      expect(contrast(reboot, bg)).toBeLessThan(contrast(enabled, bg));
    }
  });
});

describe("FOUND-05 checkbox in forced colours", () => {
  /** body of `selector` inside the forced-colors block that styles .ui-check */
  function forcedRule(selector: string): string {
    // each media block ends at the first unindented closing brace
    const blocks = uiBase
      .split("@media (forced-colors: active)")
      .slice(1)
      .map((b) => b.slice(0, b.indexOf("\n}")));
    const block = blocks.find((b) => b.includes(".ui-check {"));
    if (!block) throw new Error("no forced-colors block for .ui-check");
    return rule(block, selector);
  }

  it("draws the box itself with system colours (no forced Canvas on the fill and the tick)", () => {
    const box = forcedRule(".ui-check");
    expect(box).toMatch(/forced-color-adjust:\s*none/);
    expect(box).toMatch(/border-color:\s*CanvasText/);
    expect(box).toMatch(/background:\s*Canvas\b/);
  });

  it("a checked box differs from an unchecked one: Highlight fill and a HighlightText tick", () => {
    const checked = forcedRule(".ui-check:checked");
    expect(checked).toMatch(/background:\s*Highlight\b/);
    expect(checked).toMatch(/border-color:\s*Highlight\b/);
    const tick = forcedRule(".ui-check::after");
    expect(tick).toMatch(/background:\s*HighlightText/);
    // the tick stays hidden (opacity 0) unless checked: the base rules decide that
    expect(rule(uiBase, ".ui-check::after")).toMatch(/opacity:\s*0/);
    expect(rule(uiBase, ".ui-check:checked::after")).toMatch(/opacity:\s*1/);
  });
});

/** colour of `rgba(r, g, b, a)` painted over the opaque `bg` */
function blend(rgba: [number, number, number, number], bg: string): string {
  const [r, g, b, a] = rgba;
  return (
    "#" +
    [r, g, b]
      .map((c, i) => {
        const under = parseInt(bg.slice(1 + i * 2, 3 + i * 2), 16);
        return Math.round(c * a + under * (1 - a))
          .toString(16)
          .padStart(2, "0");
      })
      .join("")
  );
}

/** all forced-colors blocks of ui-base.css joined (each ends at the first unindented closing brace) */
const forcedCss = uiBase
  .split("@media (forced-colors: active)")
  .slice(1)
  .map((b) => b.slice(0, b.indexOf("\n}")))
  .join("\n");

describe("FOUND-06 progress, spinners and skeletons in forced colours", () => {
  it("the progress bar draws its track and fill with system colours", () => {
    const track = rule(forcedCss, ".wz-progress");
    expect(track).toMatch(/forced-color-adjust:\s*none/);
    expect(track).toMatch(/border:\s*1px solid CanvasText/);
    expect(track).toMatch(/background:\s*Canvas\b/);
    expect(rule(forcedCss, ".wz-progress-bar")).toMatch(/background:\s*Highlight\b/);
  });

  it("spinners keep a visible moving head (not a uniform forced ring)", () => {
    const spin = rule(forcedCss, ".spinner,\n  .spinner-small,\n  .wz-spinner");
    expect(spin).toMatch(/forced-color-adjust:\s*none/);
    expect(spin).toMatch(/border-color:\s*GrayText/);
    expect(spin).toMatch(/border-top-color:\s*currentColor/);
  });

  it("skeleton blocks get a system colour fill instead of the dropped gradient", () => {
    const sk = rule(forcedCss, ".ui-skeleton");
    expect(sk).toMatch(/forced-color-adjust:\s*none/);
    expect(sk).toMatch(/background:\s*GrayText/);
  });
});

describe("FOUND-08 no dead copies of ui-base primitives in wizard-base.css", () => {
  /** selector lists of all rules (including nested ones), whitespace-normalised */
  const selectors = (css: string) =>
    new Set([...css.matchAll(/([^{}]+)\{[^{}]*\}/g)].map((m) => m[1]!.trim().replace(/\s+/g, " ")));

  it("wizard-base.css defines none of the shared primitives again", () => {
    const ui = selectors(uiBase);
    const shared = [...selectors(wizardBase)].filter(
      (s) => ui.has(s) && !/^(?:\d+%|from|to)$/.test(s)
    );
    expect(shared).toEqual([]);
    expect(wizardBase).not.toMatch(/@keyframes (?:spin|wz-indeterminate)\b/);
  });

  it("ui-base.css still defines every primitive the wizard relies on", () => {
    for (const sel of [
      ".btn",
      ".btn-primary",
      ".btn-secondary",
      ".btn-outline",
      ".btn-ghost",
      ".spinner",
      ".wz-status",
      ".wz-status--error",
      ".wz-status-body > p",
      ".wz-spinner",
      ".wz-progress",
      ".wz-progress-bar",
      ".inline-link-button",
    ]) {
      expect(() => rule(uiBase, sel)).not.toThrow();
    }
  });
});

describe("FOUND-11 red text uses the text-safe danger token", () => {
  const danger = { red: [244, 67, 54] as const, soft: [239, 83, 80] as const };
  const cases: Array<[string, string, string, string]> = [
    // label, css, selector, background the text sits on
    [
      "device reboot error",
      wizardBase,
      ".device-reboot-btn--error",
      blend([...danger.red, 0.12], token("--surface-color")),
    ],
    [
      "failed backup title",
      step4Css,
      ".backup-error .error-content strong",
      blend([...danger.red, 0.16], token("--color-bg-card")),
    ],
    [
      "Next after a failed backup",
      step4Css,
      ".wizard-step:has(.backup-error) .wizard-btn-next",
      blend([...danger.red, 0.12], token("--color-bg-card")),
    ],
    [
      "config change 'from' value",
      step5Css,
      ".config-change-from code",
      blend([...danger.soft, 0.12], token("--color-bg-darker")),
    ],
  ];

  it.each(cases)("%s: text colour is --danger-text with >= 4.5:1", (_label, css, selector, bg) => {
    const body = rule(css, selector);
    expect(body).toMatch(/(?:^|[\s;{])color:\s*var\(--danger-text\)/);
    expect(contrast(token("--danger-text"), bg)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("FOUND-20 checked checkbox", () => {
  it("the checked box edge has >= 3:1 on page and card, and the tick >= 3:1 on the fill", () => {
    const body = rule(uiBase, ".ui-check:checked");
    const edge = token(borderToken(body));
    for (const bg of Object.values(surfaces)) {
      expect(contrast(edge, bg)).toBeGreaterThanOrEqual(3);
    }
    const fill = token(body.match(/background:\s*var\((--[\w-]+)\)/)![1]!);
    const tick = token(
      rule(uiBase, ".ui-check::after").match(/background:\s*var\((--[\w-]+)\)/)![1]!
    );
    expect(contrast(tick, fill)).toBeGreaterThanOrEqual(3);
  });

  it("the focus ring uses the focus token", () => {
    expect(rule(uiBase, ".ui-check:focus-visible")).toMatch(
      /outline:\s*2px solid var\(--focus-ring\)/
    );
  });
});

describe("FOUND-30 badges wrap on narrow screens", () => {
  it("long badge words wrap instead of overflowing", () => {
    const badge = rule(uiBase, ".ui-badge");
    expect(badge).not.toMatch(/white-space:\s*nowrap/);
    expect(badge).toMatch(/overflow-wrap:\s*anywhere/);
  });
});
