/**
 * Regression test (final browser audit F2): component CSS must use design tokens, not hard-coded colours.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const read = (rel: string) => readFileSync(resolve(__dirname, "../../src", rel), "utf-8");

describe("design tokens in component CSS", () => {
  it("VolumeSlider uses no hard-coded hex colours (F2)", () => {
    const css = read("components/VolumeSlider.css").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
  });

  it("VolumeSlider.tsx sets no hard-coded colours inline (F2)", () => {
    const tsx = read("components/VolumeSlider.tsx").replace(/\/\/.*$/gm, "");
    expect(tsx.match(/"#[0-9a-fA-F]{3,8}"/g) ?? []).toEqual([]);
  });


  it("the wizard notice is the library Alert (warning) and the wizard CSS has no colour literals", () => {
    expect(read("components/wizard/WizardStep.tsx")).toMatch(/<Alert variant="warning"/);
    for (const file of [
      "components/wizard/wizard-base.css",
      "components/wizard/Step8Verification.css",
      "pages/SetupWizard.css",
    ]) {
      const css = read(file).replace(/\/\*[\s\S]*?\*\//g, "");
      expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(css).not.toMatch(/33, 150, 243|#64b5f6/i); // Material blue is not part of the palette
    }
  });

  it("vertical rhythm: Zones and the wizard use the same 24px gaps and title offset as the other pages", () => {
    // the page container (24px section gap, same padding as every page) is the library Page
    expect(read("pages/MultiRoom.tsx")).toMatch(/<Page\b/);
    expect(read("pages/SetupWizard.tsx")).toMatch(/<Page\b/);
  });

  it("every focused element gets the light-blue focus ring token, not the old #0066cc accent (found by the state measurement)", () => {
    expect(read("index.css")).toMatch(
      /\*:focus-visible \{[^}]*outline: 2px solid var\(--color-focus/
    );
  });

  it("wizard inputs are the library TextInput (shared focus border, danger token for invalid values)", () => {
    expect(read("components/wizard/WizardField.tsx")).toMatch(/<TextInput/);
    expect(read("components/wizard/wizard-base.css")).not.toMatch(/#f44336/i);
    expect(read("components/wizard/Step5ConfigModification.css")).not.toMatch(/#f44336/i);
  });

});

describe("font sizes come from the token scale", () => {
  it("no component CSS uses a literal px size that has a token (12, 13, 14, 15, 16, 17, 18, 20, 24, 26)", async () => {
    const { readdirSync, readFileSync, statSync } = await import("node:fs");
    const { join, relative } = await import("node:path");
    const root = resolve(__dirname, "../../src");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (name.endsWith(".css")) files.push(full);
      }
    };
    walk(root);
    const offenders = files
      .filter((f) =>
        /font-size:\s*(12|13|14|15|16|17|18|20|24|26)px/.test(readFileSync(f, "utf-8"))
      )
      .map((f) => relative(root, f));
    expect(offenders, "use var(--fs-xs|small|md|body|lg|h3|xl|h2|2xl|h1)").toEqual([]);
  });
});

describe("every font-size token that is used is defined", () => {
  it("each var(--fs-*) in a stylesheet has a definition in tokens.css", () => {
    const defined = new Set(
      [...read("ui/tokens.css").matchAll(/(--fs-[a-z0-9-]+)\s*:\s*\d+px/g)].map((m) => m[1])
    );
    const used = new Set<string>();
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (name.endsWith(".css"))
          for (const m of readFileSync(full, "utf-8").matchAll(/var\((--fs-[a-z0-9-]+)/g))
            used.add(m[1]);
      }
    };
    walk(resolve(__dirname, "../../src"));
    expect([...used].filter((token) => !defined.has(token))).toEqual([]);
  });
});

describe("colour literals live in tokens.css only", () => {
  const root = resolve(__dirname, "../../src");
  const listFiles = (dir: string, ext: RegExp, out: string[] = []): string[] => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) {
        if (name !== "generated" && name !== "__mocks__") listFiles(full, ext, out);
      } else if (ext.test(name) && !/\.test\./.test(name)) out.push(full);
    }
    return out;
  };
  const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const ALLOW = new Set([join(root, "ui/tokens.css")]);

  it("no #hex, rgb(), rgba(), hsl() literal in any stylesheet except tokens.css (rgba(var(--token), a) is fine)", () => {
    const offenders: string[] = [];
    for (const f of listFiles(root, /\.css$/).filter((x) => !ALLOW.has(x))) {
      const code = strip(readFileSync(f, "utf-8"));
      const hits = code.match(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(\s*\d/g) ?? [];
      if (hits.length) offenders.push(`${f.slice(root.length + 1)}: ${hits.slice(0, 3).join(" ")}`);
    }
    expect(offenders).toEqual([]);
  });

  it("no hard-coded colour string in a component or hook (use var(--token))", () => {
    const offenders: string[] = [];
    for (const f of listFiles(root, /\.(tsx?|jsx?)$/).filter((x) => !ALLOW.has(x))) {
      const code = strip(readFileSync(f, "utf-8"));
      const hits = code.match(/["'`]#[0-9a-fA-F]{3,8}["'`]|["'`](?:rgba?|hsla?)\(\s*\d/g) ?? [];
      if (hits.length) offenders.push(`${f.slice(root.length + 1)}: ${hits.slice(0, 3).join(" ")}`);
    }
    expect(offenders).toEqual([]);
  });

  it("the old wizard alias tokens are gone", () => {
    const alias =
      /(?<![\w-])--(?:text-primary|text-secondary|surface-color|bg-tertiary|border-color|primary-color|primary-rgb|primary-text|danger-text|warning-color|focus-ring|ui-control-border)(?![\w-])/;
    const offenders = [...listFiles(root, /\.(css|tsx?)$/)]
      .filter((f) => alias.test(readFileSync(f, "utf-8")))
      .map((f) => f.slice(root.length + 1));
    expect(offenders).toEqual([]);
  });
});

describe("spacing, radius and motion come from tokens", () => {
  const root = resolve(__dirname, "../../src");
  const css: Array<[string, string]> = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith(".css") && name !== "tokens.css")
        css.push([
          full.slice(root.length + 1),
          readFileSync(full, "utf-8").replace(/\/\*[\s\S]*?\*\//g, ""),
        ]);
    }
  };
  walk(root);

  it("no padding, margin or gap uses a px value that has a space token (4, 8, 12, 16, 20, 24, 32, 48)", () => {
    const re =
      /^\s*(?:padding|margin)[a-z-]*:[^;]*(?<![\w.-])(?:4|8|12|16|20|24|32|48)px|^\s*(?:row-|column-)?gap:[^;]*(?<![\w.-])(?:4|8|12|16|20|24|32|48)px/m;
    expect(css.filter(([, c]) => re.test(c)).map(([f]) => f)).toEqual([]);
  });

  it("no border-radius uses 4, 8, 12, 16, 20 or 999 px (use the radius tokens)", () => {
    const re = /border-radius:\s*(?:4|8|12|16|20|999)px/;
    expect(css.filter(([, c]) => re.test(c)).map(([f]) => f)).toEqual([]);
  });

  it("every stylesheet with transitions or animations handles prefers-reduced-motion", () => {
    const offenders = css
      .filter(([, c]) => /transition|animation/.test(c) && !/prefers-reduced-motion/.test(c))
      .map(([f]) => f);
    expect(offenders).toEqual([]);
  });

  it("the text scale has at most six distinct sizes", () => {
    const tokens = readFileSync(resolve(root, "ui/tokens.css"), "utf-8");
    const sizes = new Set(
      [...tokens.matchAll(/--fs-(?:xs|small|md|body|lg|h3|xl|h2|2xl|h1):\s*(\d+)px/g)].map(
        (m) => m[1]
      )
    );
    expect(sizes.size).toBe(6);
  });
});

describe("the ui module is self-contained", () => {
  const dir = resolve(__dirname, "../../src/ui");
  it("no file in src/ui imports from outside src/ui (so it can move into its own package)", () => {
    const offenders: string[] = [];
    for (const name of readdirSync(dir)) {
      if (!/\.(tsx?|css)$/.test(name)) continue;
      const code = readFileSync(join(dir, name), "utf-8");
      if (/(?:from\s+|import\s+|@import\s+)["']\.\.\//.test(code)) offenders.push(name);
      if (/from\s+["'](?:react-i18next|react-router|@tanstack\/react-query)/.test(code))
        offenders.push(`${name} (app dependency)`);
    }
    expect(offenders).toEqual([]);
  });
});
