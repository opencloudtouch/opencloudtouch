/**
 * Foundation audit (FOUND-01..04): global CSS rules for zoom, links and control borders.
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
    ["wizard .btn-secondary", wizardBase, ".btn-secondary"],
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
