/**
 * Contrast of the documented token pairs (WCAG 2.2): text >= 4.5:1, UI components, focus and borders of controls >= 3:1.
 * Reads the real values from src/ui/tokens.css, so a token change that breaks a pair fails here.
 */
import { beforeEach, describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const css = readFileSync(resolve(__dirname, "../../src/ui/tokens.css"), "utf-8").replace(
  /\/\*[\s\S]*?\*\//g,
  ""
);
const LIGHT_MARKER = ':root[data-theme="light"]';
const lightAt = css.indexOf(LIGHT_MARKER);
if (lightAt < 0) throw new Error("tokens.css has no light theme block");

function parse(block: string, into: Map<string, string>) {
  for (const m of block.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)) into.set(m[1], m[2].trim());
  return into;
}
/** dark values are the :root block, light values are the dark set overridden by the light block */
const DARK = parse(css.slice(0, lightAt), new Map());
const LIGHT = parse(css.slice(lightAt), new Map(DARK));

let tokens = DARK;

function value(name: string): string {
  const raw = tokens.get(name);
  if (!raw) throw new Error(`token ${name} is not defined in tokens.css`);
  const ref = /^var\((--[a-z0-9-]+)\)$/.exec(raw);
  return ref ? value(ref[1]) : raw;
}

function rgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => Number.parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

function luminance([r, g, b]: [number, number, number]): number {
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(rgb(a)), luminance(rgb(b))].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const SURFACES = [
  "--color-bg-dark",
  "--color-bg-card",
  "--color-surface-2",
  "--color-surface-3",
] as const;

/** every token is a plain #rrggbb here, except the documented references */
const hex = (token: string) => value(token);

describe.each([
  ["dark", DARK],
  ["light", LIGHT],
] as const)("token contrast (%s theme)", (_theme, set) => {
  beforeEach(() => {
    tokens = set;
  });

  it("defines every token the pairs below use as #rrggbb", () => {
    for (const t of [
      ...SURFACES,
      "--color-text-primary",
      "--color-text-secondary",
      "--color-text-tertiary",
      "--color-primary-text",
      "--color-focus",
      "--color-success",
      "--color-warning",
      "--color-danger-text",
    ]) {
      expect(hex(t), t).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it.each([
    ["--color-text-primary", SURFACES],
    ["--color-text-secondary", SURFACES],
    ["--color-text-tertiary", SURFACES],
    ["--color-primary-text", SURFACES],
    ["--color-success", SURFACES],
    ["--color-warning", SURFACES],
    ["--color-danger-text", SURFACES],
  ] as const)("text token %s reaches 4.5:1 on every surface", (fg, surfaces) => {
    for (const s of surfaces) {
      expect(contrast(hex(fg), hex(s)), `${fg} on ${s}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("white text on the accent and danger fills reaches 4.5:1 (also on hover)", () => {
    for (const fill of [
      "--color-accent",
      "--color-accent-hover",
      "--color-danger-fill",
      "--color-danger-fill-hover",
    ]) {
      expect(contrast(hex("--color-on-accent"), hex(fill)), fill).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("the focus ring reaches 3:1 on every surface", () => {
    for (const s of SURFACES)
      expect(contrast(hex("--color-focus"), hex(s)), s).toBeGreaterThanOrEqual(3);
  });

  it("the primary (line) blue and the danger icon red reach 3:1 on every surface", () => {
    for (const s of SURFACES) {
      expect(contrast(hex("--color-primary"), hex(s)), `primary on ${s}`).toBeGreaterThanOrEqual(3);
      expect(contrast(hex("--color-danger"), hex(s)), `danger on ${s}`).toBeGreaterThanOrEqual(3);
    }
  });

  it("the control border reaches 3:1 on the page background and on cards (where controls sit)", () => {
    for (const s of ["--color-bg-dark", "--color-bg-card"]) {
      expect(contrast(hex("--color-control-border"), hex(s)), s).toBeGreaterThanOrEqual(3);
    }
  });

  it("the fill blue is not usable as text on dark cards: documented limit (below 3:1)", () => {
    if (_theme === "dark")
      expect(contrast(hex("--color-accent"), hex("--color-bg-card"))).toBeLessThan(3);
  });

  it("status tints under the status text keep 4.5:1 for the primary text", () => {
    // worst case: 10 % tint of the status colour over the page background
    const over = (c: string, a: number, bg: string) =>
      "#" +
      rgb(c)
        .map((x, i) => Math.round(x * a + rgb(bg)[i] * (1 - a)).toString(16).padStart(2, "0"))
        .join("");
    for (const status of ["--color-success", "--color-warning", "--color-danger", "--color-primary"]) {
      const tint = over(hex(status), 0.12, hex("--color-bg-dark"));
      expect(contrast(hex("--color-text-primary"), tint), status).toBeGreaterThanOrEqual(4.5);
    }
  });
});
