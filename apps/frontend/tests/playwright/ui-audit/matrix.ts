/**
 * The audit matrix. One axis at a time, not the cross product: all widths in German (the longest
 * of the main languages), all locales at the four design-rule widths, the rest at sensible widths.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Cell } from "./types";

export const BASE_LOCALE = "de";
export const LOCALES = ["en", "es", "fr", "it", "ja", "nl", "pl", "pt-BR", "sv"] as const;
export const PROFILES = [
  "widths",
  "heights",
  "landscape",
  "zoom",
  "text75",
  "text88",
  "text125",
  "text150",
  "text200",
  "locales",
  "motion",
  "forced",
  "axe",
  "focus",
  "screens",
] as const;
export type Profile = (typeof PROFILES)[number];

/** Font size set in the browser (default 16 px) in the profiles that change it. */
export const TEXT_SIZES: Partial<Record<string, number>> = {
  text75: 12,
  text88: 14,
  text125: 20,
  text150: 24,
  text200: 32,
};

const FIXED_WIDTHS = [320, 360, 375, 390, 414, 480, 600, 601, 768, 769, 1023, 1024, 1280, 1920];
const COMPACT_WIDTHS = [320, 375, 600, 768, 1280];
const LOCALE_WIDTHS = [320, 375, 768, 1024];
const COMPACT_LOCALE_WIDTHS = [320, 768];
const TEXT_WIDTHS = [320, 375, 768, 1280, 1920];
const COMPACT_TEXT_WIDTHS = [320, 1280];
export const SCREEN_WIDTHS = [320, 375, 768, 1280];
export const AXE_WIDTHS = [375, 1280];

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return cssFiles(path);
    return name.endsWith(".css") ? [path] : [];
  });
}

/** Both sides of every px breakpoint the stylesheets use, read from the source so it stays true. */
export function breakpointSides(axis: "width" | "height"): number[] {
  const css = cssFiles("src")
    .map((f) => readFileSync(f, "utf8"))
    .join("\n");
  const sides = new Set<number>();
  for (const [query] of css.matchAll(/@media[^{]*/g)) {
    for (const [, bound, px] of query.matchAll(new RegExp(`(min|max)-${axis}:\\s*(\\d+)px`, "g"))) {
      const value = Number(px);
      sides.add(value).add(bound === "max" ? value + 1 : value - 1);
    }
  }
  return [...sides].sort((a, b) => a - b);
}

/** Height of the sweep: a common phone height for phones, a laptop height above. */
export const heightFor = (width: number) => (width < 600 ? 740 : 800);

const cell = (profile: Profile, width: number, height = heightFor(width), locale = BASE_LOCALE) =>
  ({ profile, width, height, locale }) satisfies Cell;

const textCells = (widths: number[], locale: string) =>
  PROFILES.filter((p) => TEXT_SIZES[p]).flatMap((p) =>
    widths.map((w) => cell(p, w, heightFor(w), locale))
  );

const ascending = (values: number[]) => [...new Set(values)].sort((a, b) => a - b);

export function layoutCells(matrix: "full" | "compact"): Cell[] {
  const full = matrix === "full";
  const widths = full ? ascending([...FIXED_WIDTHS, ...breakpointSides("width")]) : COMPACT_WIDTHS;
  return [
    ...widths.map((w) => cell("widths", w)),
    ...(full
      ? breakpointSides("height").flatMap((h) => [
          cell("heights", 375, h),
          cell("heights", 1024, h),
        ])
      : []),
    ...(full
      ? [
          [568, 320],
          [667, 375],
          [844, 390],
        ]
      : [[667, 375]]
    ).map(([w, h]) => cell("landscape", w!, h!)),
    // 200 % zoom halves the CSS viewport: 1280x800 becomes 640x400; 320x256 is the WCAG 1.4.10 case.
    cell("zoom", 640, 400),
    cell("zoom", 320, 256),
    ...textCells(full ? TEXT_WIDTHS : COMPACT_TEXT_WIDTHS, BASE_LOCALE),
    cell("motion", 375),
    cell("forced", 375),
    cell("forced", 1280),
  ];
}

const enlarged = (profile: string) => (TEXT_SIZES[profile] ?? 0) > 16;

/** The cells of every other language: the usual text size, and larger ones, which need more room. */
export function localeCells(matrix: "full" | "compact", locale: string): Cell[] {
  const full = matrix === "full";
  return [
    ...(full ? LOCALE_WIDTHS : COMPACT_LOCALE_WIDTHS).map((w) =>
      cell("locales", w, heightFor(w), locale)
    ),
    ...textCells(full ? [320, 768, 1280] : [320], locale).filter((c) => enlarged(c.profile)),
  ];
}

export const cellName = (c: Cell) => `${c.profile}:${c.width}x${c.height}:${c.locale}`;
