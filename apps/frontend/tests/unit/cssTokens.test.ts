/**
 * Regression test (final browser audit F2): component CSS must use design tokens, not hard-coded colours.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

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

  it("Licenses rows keep a 44px touch target on phones (F3)", () => {
    const css = read("pages/Licenses.css");
    expect(css).toMatch(/@media \(max-width: 599px\)[\s\S]*\.lic-name::after[\s\S]*inset: 0/);
    expect(css).toMatch(/\.lic-link[\s\S]*min-height: var\(--touch-target-min\)/);
  });

  it("the wizard banner is the same box as .wz-status and uses tokens (found by the colour and spacing measurement)", () => {
    const base = read("components/wizard/wizard-base.css");
    const banner = base.slice(
      base.indexOf(".wizard-warning {"),
      base.indexOf(".wizard-warning-text")
    );
    expect(banner).toMatch(/padding: var\(--space-md\);/);
    expect(banner).toMatch(/border-radius: var\(--border-radius-md\)/);
    expect(banner).toMatch(/color: var\(--warning-color\)/);
    expect(banner).not.toMatch(/#ffc107/i);
    const step8 = read("components/wizard/Step8Verification.css");
    expect(step8).not.toMatch(/33, 150, 243|#64b5f6/i); // Material blue is not part of the palette
  });

  it("vertical rhythm: Zones and the wizard use the same 24px gaps and title offset as the other pages", () => {
    expect(read("pages/MultiRoom.css")).toMatch(
      /@media \(min-width: 769px\)[\s\S]*?\.mr \{[^}]*gap: var\(--space-lg\)/
    );
    expect(read("components/wizard/wizard-base.css")).toMatch(
      /@media \(min-width: 769px\)[\s\S]*?\.setup-wizard-page \{[^}]*padding-top: var\(--space-lg\)/
    );
  });

  it("every focused element gets the light-blue focus ring token, not the old #0066cc accent (found by the state measurement)", () => {
    expect(read("index.css")).toMatch(
      /\*:focus-visible \{[^}]*outline: 2px solid var\(--focus-ring/
    );
  });

  it("wizard inputs share the focus border and use the danger token for invalid values", () => {
    const base = read("components/wizard/wizard-base.css");
    expect(base).toMatch(
      /\.hosts-input:focus,\s*\.ntp-input:focus \{[^}]*border-color: var\(--primary-color\)/
    );
    expect(base).not.toMatch(/#f44336/i);
    expect(read("components/wizard/Step5ConfigModification.css")).not.toMatch(/#f44336/i);
  });

  it("the 404 title uses the page title size token", () => {
    expect(read("pages/NotFound.css")).toMatch(/\.nf-title \{[^}]*font-size: var\(--fs-h1\)/);
  });

  it("the menu has the same side padding as the pages from 769px", () => {
    expect(read("components/Navigation.css")).toMatch(
      /@media \(min-width: 769px\)[\s\S]*\.nav-inner[\s\S]*padding-inline: var\(--space-lg\)/
    );
  });
});

describe("font sizes come from the token scale", () => {
  it("no component CSS uses a literal px size that has a token (12, 13, 14, 15, 16, 17, 18, 20, 24, 26)", () => {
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
  it("each var(--fs-*) in a stylesheet has a definition in index.css", () => {
    const defined = new Set(
      [...read("index.css").matchAll(/(--fs-[a-z0-9]+)\s*:\s*[^;]*\d/g)].map((m) => m[1])
    );
    const used = new Set<string>();
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (name.endsWith(".css"))
          for (const m of readFileSync(full, "utf-8").matchAll(/var\((--fs-[a-z0-9]+)/g))
            used.add(m[1]!);
      }
    };
    walk(resolve(__dirname, "../../src"));
    expect([...used].filter((token) => !defined.has(token))).toEqual([]);
  });
});

/** Every stylesheet of src, comments removed. */
function stylesheets(): { file: string; css: string }[] {
  const root = resolve(__dirname, "../../src");
  const out: { file: string; css: string }[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith(".css"))
        out.push({
          file: relative(root, full).replace(/\\/g, "/"),
          css: readFileSync(full, "utf-8").replace(/\/\*[\s\S]*?\*\//g, ""),
        });
    }
  };
  walk(root);
  return out;
}

/** "file: declaration" of every declaration that matches, except in the named files. */
function offenders(pattern: RegExp, except: string[] = []): string[] {
  return stylesheets()
    .filter(({ file }) => !except.includes(file))
    .flatMap(({ file, css }) =>
      [...css.matchAll(new RegExp(pattern.source, "g" + pattern.flags.replace("g", "")))].map(
        (m) => `${file}: ${m[0].replace(/\s+/g, " ").trim()}`
      )
    );
}

describe("touch and busy controls", () => {
  it("the page allows pinch zoom next to vertical panning (UA-006)", () => {
    expect(
      offenders(/touch-action: (?!none)[^;]*;/).filter(
        (hit) => hit.includes("pan-y") && !hit.includes("pinch-zoom")
      )
    ).toEqual([]);
  });

  it("aria-disabled looks like disabled (UA-009)", () => {
    const css = read("ui-base.css");
    expect(css).toMatch(/\.btn:is\(:disabled, \[aria-disabled="true"\]\) \{/);
    expect(css).not.toMatch(/\.btn[\w-]*:hover:not\(:disabled\) /);
    expect(read("index.css")).toMatch(/button:where\(\[aria-disabled="true"\]/);
  });
});

describe("movement ends (UA-016)", () => {
  it("no text scrolls or shines forever", () => {
    expect(
      offenders(/animation: [^;]*(?:marquee|sheen)[^;]*;/).filter((hit) => hit.includes("infinite"))
    ).toEqual([]);
  });

  // The browser tests wait for every finite animation except a marquee (tests/e2e/support/animations.ts)
  it("a finite animation of a second or more is a marquee, and there is one marquee", () => {
    const long = /animation: (?=[^;]*(?<![\d.])(?:[1-9]\d*(?:\.\d+)?s|\d{4,}ms))[^;]*;/;
    expect(offenders(long).filter((hit) => !hit.includes("infinite"))).toEqual([]);
    // utils/marquee.ts sets its duration, so it is known by the names animations.ts looks for
    expect(offenders(/@keyframes [\w-]*marquee[\w-]*/)).toEqual([
      "utils/marquee.css: @keyframes marquee-out",
      "utils/marquee.css: @keyframes marquee-back",
    ]);
  });
});

describe("one definition per primitive (UA-053)", () => {
  it("wizard-base.css repeats no button, spinner, status box or progress bar of ui-base.css", () => {
    const own = read("components/wizard/wizard-base.css").replace(/\/\*[\s\S]*?\*\//g, "");
    const repeated = own.match(
      /^\s*\.(?:btn(?:-[a-z]+)?|spinner(?:-small)?|wz-status(?:--\w+|-body|-title|-text)?|wz-icon|wz-spinner|wz-progress(?:-bar)?|inline-link-button)(?=\s*[,{])/gm
    );
    expect(repeated ?? []).toEqual([]);
    expect(own).not.toMatch(/@keyframes (?:spin|wz-indeterminate)\b/);
  });
});

describe("tokens (UA-158)", () => {
  // Set by a component: in its own rule, in an inline style or by a script
  const LOCAL =
    /^--(?:c|bg|bd|i|key[\w-]*|np-[\w-]+|sb-[\w-]+|ds-[\w-]+|marquee-distance|rename-\w+|scrollbar-w|toast-[\w-]+|page-pad-max|wz-frame)$/;

  it("every var() in a stylesheet is defined", () => {
    const defined = new Set([...read("index.css").matchAll(/^\s+(--[\w-]+):/gm)].map((m) => m[1]));
    const missing = offenders(/var\((--[\w-]+)/).filter((hit) => {
      const name = hit.slice(hit.indexOf("--"));
      return !defined.has(name) && !LOCAL.test(name);
    });
    expect(missing).toEqual([]);
  });

  it("tokens are defined once, in index.css only", () => {
    const names = [...read("index.css").matchAll(/^\s+(--[\w-]+):/gm)].map((m) => m[1]);
    expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
    expect(offenders(/:root\s*\{/, ["index.css"])).toEqual([]);
  });
});

describe("spacing tokens (UA-162)", () => {
  it("gap, padding and margin use --space-* where a token has the value", () => {
    const decl = /(?<![\w-])(?:row-gap|column-gap|gap|padding[a-z-]*|margin[a-z-]*):\s*([^;{}]*)/;
    // Negative margins are hit areas or frame compensation and stay in px
    expect(offenders(decl).filter((hit) => /[\s(](?:4|8|16|24|32)px\b/.test(hit))).toEqual([]);
  });
});

describe("state colours", () => {
  it("no outline uses the accent: it has only 2.8:1 on the card (UA-011)", () => {
    expect(offenders(/outline(?:-color)?:[^;]*--color-accent[^;]*;/)).toEqual([]);
  });

  it("no border uses --color-disabled: it has only 1.8:1 on the card (UA-042)", () => {
    expect(offenders(/border[\w-]*:[^;]*var\(--color-disabled\)[^;]*;/)).toEqual([]);
  });

  it("red text in the wizard uses --danger-text, --color-danger is for icons and edges (UA-044)", () => {
    const hits = offenders(/[^{}]*\{[^{}]*(?<![\w-])color: var\(--color-danger\)/).filter((hit) =>
      hit.startsWith("components/wizard/")
    );
    expect(hits.filter((hit) => !/icon|svg/.test(hit.slice(0, hit.indexOf("{"))))).toEqual([]);
  });

  it("tints come from the state tokens, no second warning, red or green (UA-156)", () => {
    expect(offenders(/255, 152, 0|76, 175, 80|244, 67, 54|#f44336|#4caf50|234, 179, 8/i)).toEqual(
      []
    );
  });

  it("no raw colour outside the tokens (UA-157)", () => {
    expect(offenders(/#[0-9a-f]{3,8}\b|rgba?\((?!var\(--[\w-]+-rgb\))/i, ["index.css"])).toEqual(
      []
    );
  });
});

describe("text follows the font size of the browser (UA-147)", () => {
  const px = Object.fromEntries(
    [...read("index.css").matchAll(/^\s+--fs-([a-z0-9]+): ([\d.]+)rem;/gm)].map((m) => [
      m[1],
      Number(m[2]) * 16,
    ])
  );

  it("the type tokens are rem and keep their sizes at the default of 16 px", () => {
    expect(px).toEqual({
      ...{ h1: 26, "2xl": 24, h2: 20, xl: 18, h3: 17, lg: 16, body: 15, md: 14, small: 13 },
      ...{ xs: 12, "2xs": 11, hero: 28, herolg: 34, glyphsm: 56, glyphlg: 72 },
    });
  });

  it("other sizes have rem and a limit in px: fields a lower one, letters in a graphic an upper one", () => {
    const limited = [...read("index.css").matchAll(/^\s+--fs-([a-z0-9]+): (m[^;]*);/gm)];
    expect(Object.fromEntries(limited.map((m) => [m[1], m[2]]))).toEqual({
      field: "max(16px, 1rem)",
      initials: "min(0.875rem, 18px)",
      initialslg: "min(0.9375rem, 20px)",
      mark: "min(0.75rem, 14px)",
    });
    expect(limited).toHaveLength(
      [...read("index.css").matchAll(/^\s+--fs-/gm)].length - Object.keys(px).length
    );
  });

  it("text fields use the size that never goes below 16 px (iOS zooms the page on focus)", () => {
    const fields =
      /[^{}]*(?:(?<![\w-])(?:input|textarea|select)\b(?!\[type="(?:radio|checkbox))|-(?:input|textarea|select|search)\b)[^{}]*\{[^{}]*(?<![\w-])font(?:-size)?: [^;]*;/;
    const hits = offenders(fields).filter(
      (hit) => !/[+~] ?(?:label|\.)|::|option|label/.test(hit.slice(0, hit.indexOf("{")))
    );
    expect(hits.length).toBeGreaterThan(2);
    expect(hits.filter((hit) => !hit.includes("var(--fs-field)"))).toEqual([]);
  });

  it("nothing sets the root font size, and no line height is a number of px", () => {
    expect(offenders(/(?:^|[}\s,])(?:html|:root)[^{}]*\{[^{}]*(?<![\w-])font(?:-size)?:/)).toEqual(
      []
    );
    // the "1" on the repeat key: a graphic of fixed size
    expect(offenders(/line-height: \d+px;/)).toEqual([
      "components/DeviceCard.css: line-height: 18px;",
    ]);
  });
});

describe("type and shape", () => {
  it("font sizes come from the scale, also in the font shorthand (UA-159)", () => {
    expect(offenders(/(?<![\w-])font(?:-size)?:[^;]*\d(?:px|r?em)[^;]*;/)).toEqual([]);
    expect(offenders(/(?<![\w-])font:[^;]*\binherit;/).filter((hit) => /\d/.test(hit))).toEqual([]);
    expect(offenders(/(?<![\w-])font(?:-family)?:[^;]*monospace/)).toEqual([]);
  });

  it("no numeric weights and no text forced to capitals (UA-160)", () => {
    expect(offenders(/font-weight: (?:\d+|bold|normal);/)).toEqual([]);
    expect(offenders(/text-transform: uppercase/)).toEqual([]);
  });

  it("radii are sm, md, lg or pill; px only for bars up to 3 px (UA-163)", () => {
    expect(
      offenders(/border-radius:[^;]*;/).filter((hit) => /(?:[4-9]|\d\d+)px/.test(hit))
    ).toEqual([]);
  });
});

describe("layers, motion and elevation (UA-164)", () => {
  it("z-index uses the layer tokens; 1 only orders the parts of one component", () => {
    expect(offenders(/z-index: (?!var\(--z-|1;)[^;]*;/)).toEqual([]);
  });

  it("transitions use the time and easing tokens; only progress bars run linear", () => {
    const hits = offenders(/transition:[^;]*;/).filter(
      (hit) => !/: (?:none|width 1s linear);/.test(hit)
    );
    expect(hits.length).toBeGreaterThan(20);
    expect(hits.filter((hit) => !/var\(--motion-base\) var\(--ease-out\)/.test(hit))).toEqual([]);
    expect(hits.filter((hit) => /\d(?:ms|s)\b/.test(hit))).toEqual([]);
  });

  it("shadows of floating things come from --elev-*", () => {
    expect(offenders(/var\(--shadow-\w+\)/, ["index.css"])).toEqual([]);
  });
});

describe("selected state (UA-112, UA-155)", () => {
  const rule = (file: string, selector: string) => {
    const css = read(file).replace(/\/\*[\s\S]*?\*\//g, "");
    const start = css.indexOf(`${selector} {`);
    expect(start, selector).toBeGreaterThan(-1);
    return css.slice(start, css.indexOf("}", start));
  };

  it("chosen radio rows have the tint of 20 % and a 2 px primary edge", () => {
    const radio = rule("components/wizard/wizard-base.css", ".wz-radio--on");
    expect(radio).toMatch(/background: rgba\(var\(--primary-rgb\), 0\.2\)/);
    expect(radio).toMatch(/box-shadow: inset 0 0 0 1px var\(--primary-color\)/);
  });

  it("the chosen option of a dropdown has an edge and no check mark", () => {
    expect(rule("ui-base.css", ".ui-select option:checked")).toMatch(
      /box-shadow: inset 3px 0 0 var\(--primary-color\)/
    );
    expect(rule("ui-base.css", ".ui-select option::checkmark")).toMatch(/display: none/);
  });

  it("running text in notes and hints keeps a readable line length (UA-052)", () => {
    for (const selector of [".wz-status-text", ".wz-status-body > p", ".ui-field-hint"]) {
      expect(rule("ui-base.css", selector)).toMatch(/max-width: 70ch;\s*text-wrap: pretty/);
    }
  });
});

describe("4 px grid (UA-161)", () => {
  it("no gap, padding or margin of 6, 10, 14, 18 or 30 px; negative hit areas stay", () => {
    const hits = offenders(
      /(?<![\w-])(?:row-gap|column-gap|gap|padding[a-z-]*|margin[a-z-]*):[^;{}]*;/
    );
    expect(hits.filter((hit) => /[\s(](?:6|10|14|18|30)px/.test(hit))).toEqual([]);
  });
});
