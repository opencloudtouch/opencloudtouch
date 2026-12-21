/**
 * Narrow-screen polish found on a 320 px phone (re-test guide T127–T130): CSS rules that jsdom
 * cannot lay out are pinned here; the measurements live in tests/hardware-pw/narrow-polish.spec.ts.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (rel: string) =>
  readFileSync(resolve(__dirname, "../../src", rel), "utf-8").replace(/\/\*[\s\S]*?\*\//g, "");

/** Body of the first rule whose selector list matches `selector` inside `css`. */
const rule = (css: string, selector: RegExp) => {
  const m = css.match(new RegExp(`${selector.source}[^{]*\\{([^}]*)\\}`));
  return m?.[1] ?? "";
};

describe("gear menu items show hover and focus (T127)", () => {
  const css = read("components/DeviceGearMenu.css");

  it("the menu is a card surface, so the bg-tertiary hover differs from it like in the language menu", () => {
    expect(rule(css, /\.gm-pop /)).toMatch(/background: var\(--color-bg-card\)/);
    expect(rule(read("components/LanguageSelector.css"), /\.lang-dropdown /)).toMatch(
      /background: var\(--color-bg-card\)/
    );
  });

  it("hover and keyboard focus tint the row and brighten text and icons", () => {
    const hover = rule(css, /\.gm-item:hover,\s*\.gm-item:focus-visible /);
    expect(hover).toMatch(/background: var\(--bg-tertiary\)/);
    expect(hover).toMatch(/color: var\(--color-text-primary\)/);
    expect(css).toMatch(/\.gm-item:hover \.gm-item-icon/);
  });

  it("forced colours mark the hovered or focused item with a system outline", () => {
    const forced = css.slice(css.indexOf("@media (forced-colors: active)"));
    expect(forced).toMatch(
      /\.gm-item:hover,\s*\.gm-item:focus-visible \{[^}]*outline: 2px solid Highlight/
    );
  });
});

describe("top navigation fits its labels on phones (T128)", () => {
  const css = read("components/Navigation.css");
  const block = (query: string) => {
    const start = css.indexOf(`@media (${query})`);
    expect(start, query).toBeGreaterThan(-1);
    const next = css.indexOf("@media", start + 1);
    return css.slice(start, next === -1 ? undefined : next);
  };

  it("up to 480 px only the active entry shows its label, never squeezed below it", () => {
    const phone = block("max-width: 480px");
    expect(phone).toMatch(/\.nav-link:not\(\[aria-current="page"\]\) \.nav-label \{[^}]*clip:/);
    expect(phone).toMatch(/\.nav-link\[aria-current="page"\] \{[^}]*flex-shrink: 0/);
    expect(phone).toMatch(
      /\.nav-link\[aria-current="page"\] \.nav-label \{[^}]*white-space: nowrap/
    );
  });

  it("below 375 px the active label is visually hidden too, but stays for screen readers", () => {
    const narrow = block("max-width: 374px");
    expect(narrow).toMatch(/\.nav-link\[aria-current="page"\] \.nav-label \{[^}]*clip:/);
    expect(narrow).not.toMatch(/display: none/);
  });
});
