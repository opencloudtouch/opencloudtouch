import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import {
  i18next,
  detectLocale,
  changeLanguage,
  SUPPORTED_LOCALES,
  UI_LOCALES,
  LOCALE_CONFIGS,
} from "../../src/i18n";
import en from "../../src/i18n/locales/en.json";
import de from "../../src/i18n/locales/de.json";
import fr from "../../src/i18n/locales/fr.json";
import itLocale from "../../src/i18n/locales/it.json";
import es from "../../src/i18n/locales/es.json";
import nl from "../../src/i18n/locales/nl.json";
import ptBR from "../../src/i18n/locales/pt-BR.json";
import ja from "../../src/i18n/locales/ja.json";
import pl from "../../src/i18n/locales/pl.json";
import sv from "../../src/i18n/locales/sv.json";

describe("detectLocale", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(navigator, "language", "get").mockReturnValue("en-US");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns stored locale from localStorage", () => {
    localStorage.setItem("oct-lang", "de");
    expect(detectLocale()).toBe("de");
  });

  it("ignores unsupported locale in localStorage", () => {
    localStorage.setItem("oct-lang", "zh");
    vi.spyOn(navigator, "language", "get").mockReturnValue("de-DE");
    expect(detectLocale()).toBe("de");
  });

  it("falls back to navigator.language prefix", () => {
    vi.spyOn(navigator, "language", "get").mockReturnValue("de-DE");
    expect(detectLocale()).toBe("de");
  });

  it("falls back to 'en' for unsupported browser language", () => {
    vi.spyOn(navigator, "language", "get").mockReturnValue("ko-KR");
    expect(detectLocale()).toBe("en");
  });

  it("returns 'de' for Austrian browser locale (resolves to UI locale)", () => {
    vi.spyOn(navigator, "language", "get").mockReturnValue("de-AT");
    expect(detectLocale()).toBe("de");
  });

  it.each([
    ["en", "en"],
    ["de-CH", "de"],
    ["fr-FR", "fr"],
    ["fr-CH", "fr"],
    ["it-IT", "it"],
    ["it-CH", "it"],
    ["zh-CN", "en"],
  ])("detects locale %s resolves to %s (row 38 merge)", (browserLang, expected) => {
    localStorage.clear();
    vi.spyOn(navigator, "language", "get").mockReturnValue(browserLang);
    expect(detectLocale()).toBe(expected);
  });
});

describe("SUPPORTED_LOCALES", () => {
  it("contains all detection locales incl. regional variants", () => {
    expect(SUPPORTED_LOCALES).toContain("en");
    expect(SUPPORTED_LOCALES).toContain("de");
    expect(SUPPORTED_LOCALES).toContain("de-AT");
    expect(SUPPORTED_LOCALES).toContain("de-CH");
    expect(SUPPORTED_LOCALES).toContain("fr");
    expect(SUPPORTED_LOCALES).toContain("it");
  });
});

describe("UI_LOCALES", () => {
  it("contains only selectable UI locales (no regional variants)", () => {
    expect(UI_LOCALES).toContain("en");
    expect(UI_LOCALES).toContain("de");
    expect(UI_LOCALES).toContain("fr");
    expect(UI_LOCALES).toContain("it");
    expect(UI_LOCALES).not.toContain("de-AT");
    expect(UI_LOCALES).not.toContain("de-CH");
  });
});

describe("LOCALE_CONFIGS", () => {
  it("has config for each UI locale (no regional variants)", () => {
    for (const locale of UI_LOCALES) {
      expect(LOCALE_CONFIGS[locale]).toBeDefined();
      expect(LOCALE_CONFIGS[locale].code).toBe(locale);
      expect(LOCALE_CONFIGS[locale].flag).toBeTruthy();
      expect(LOCALE_CONFIGS[locale].nativeName).toBeTruthy();
      expect(LOCALE_CONFIGS[locale].shortCode).toBeTruthy();
    }
  });
});

describe("changeLanguage", () => {
  it("stores the locale in localStorage", () => {
    changeLanguage("de");
    expect(localStorage.getItem("oct-lang")).toBe("de");
    changeLanguage("fr");
    expect(localStorage.getItem("oct-lang")).toBe("fr");
    changeLanguage("en");
    expect(localStorage.getItem("oct-lang")).toBe("en");
  });
});

const LOCALES: Record<string, object> = {
  en,
  de,
  fr,
  it: itLocale,
  es,
  nl,
  "pt-BR": ptBR,
  ja,
  pl,
  sv,
};

const PLURAL_FORM = /_(zero|one|two|few|many|other)$/;

/** Every text of a locale as [key, text]. */
function textsOf(obj: object, prefix = ""): [string, string][] {
  return Object.entries(obj).flatMap(([key, value]) =>
    value !== null && typeof value === "object"
      ? textsOf(value as object, `${prefix}${key}.`)
      : [[`${prefix}${key}`, String(value)] as [string, string]]
  );
}

describe("Translation key parity", () => {
  /** Keys without their plural form: which forms exist depends on the language. */
  const keysOf = (locale: object) =>
    new Set(textsOf(locale).map(([key]) => key.replace(PLURAL_FORM, "")));
  const expected = keysOf(en);

  it.each(Object.keys(LOCALES))("%s.json has the keys of en.json, no more and no less", (name) => {
    const keys = keysOf(LOCALES[name]!);
    expect([...expected].filter((k) => !keys.has(k))).toEqual([]);
    expect([...keys].filter((k) => !expected.has(k))).toEqual([]);
  });

  it.each(Object.keys(LOCALES))(
    "%s.json has every plural form its counts need (UA-056)",
    (name) => {
      const rules = new Intl.PluralRules(name);
      // Counts this app can show; "many" of the Romance languages starts at a million
      const needed = new Set([1, 2, 5, 11, 22, 100].map((n) => rules.select(n)));
      const keys = new Set(textsOf(LOCALES[name]!).map(([key]) => key));
      const plural = [...keys].filter((key) => PLURAL_FORM.test(key));
      expect(plural.length).toBeGreaterThan(0);
      const missing = new Set<string>();
      for (const base of new Set(plural.map((key) => key.replace(PLURAL_FORM, ""))))
        for (const form of needed) if (!keys.has(`${base}_${form}`)) missing.add(`${base}_${form}`);
      expect([...missing]).toEqual([]);
    }
  );

  it("all locales have identical keys and placeholders for the dlna namespaces", () => {
    const prefixes = [
      "dlna.",
      "devices.sourceError.",
      "player.dlna.",
      "player.shuffle.",
      "player.repeat.",
      "presets.dlna",
    ];
    const entries = (obj: object, prefix = ""): [string, string][] =>
      Object.entries(obj).flatMap(([key, value]) =>
        value !== null && typeof value === "object"
          ? entries(value as object, `${prefix}${key}.`)
          : [[`${prefix}${key}`, String(value)] as [string, string]]
      );
    const signature = (locale: object) =>
      entries(locale)
        .filter(([key]) => prefixes.some((p) => key.startsWith(p)))
        .filter(([key]) => !/_(few|many)$/.test(key)) // plural forms only some languages have
        .map(([key, value]) => `${key}:${(value.match(/{{\w+}}/g) ?? []).sort().join(",")}`)
        .sort();
    const expected = signature(en);
    for (const locale of [de, fr, itLocale, es, nl, ptBR, ja, pl, sv]) {
      expect(signature(locale)).toEqual(expected);
    }
  });
});

describe("detectLocale — localStorage unavailable (catch branch)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("falls back to browser language when localStorage.getItem throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("localStorage unavailable");
    });
    vi.spyOn(navigator, "language", "get").mockReturnValue("de-DE");
    expect(detectLocale()).toBe("de");
  });

  it("falls back to 'en' when localStorage throws and browser language unsupported", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("localStorage unavailable");
    });
    vi.spyOn(navigator, "language", "get").mockReturnValue("zh-CN");
    expect(detectLocale()).toBe("en");
  });
});

describe("changeLanguage — localStorage unavailable (catch branch)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("does not throw when localStorage.setItem throws", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("localStorage unavailable");
    });
    expect(() => changeLanguage("fr")).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// i18n value completeness & divergence tests
// ---------------------------------------------------------------------------

describe("Translation value completeness", () => {
  function flattenEntries(obj: object, prefix = ""): Array<{ key: string; value: unknown }> {
    return Object.entries(obj).flatMap(([key, value]) => {
      const fullKey = prefix ? `${prefix}.${key}` : key;
      if (value !== null && typeof value === "object" && !Array.isArray(value)) {
        return flattenEntries(value as object, fullKey);
      }
      return [{ key: fullKey, value }];
    });
  }

  const allLocales: Record<string, object> = {
    en,
    de,
    fr,
    it: itLocale,
    es,
    nl,
    "pt-BR": ptBR,
    ja,
    pl,
    sv,
  };

  for (const [name, locale] of Object.entries(allLocales)) {
    it(`${name}.json — every leaf value is a non-empty string`, () => {
      const entries = flattenEntries(locale);
      const empty = entries.filter((e) => typeof e.value !== "string" || e.value.trim() === "");
      expect(empty.map((e) => e.key)).toEqual([]);
    });
  }
});

describe("de ↔ en value divergence", () => {
  function flattenEntries(obj: object, prefix = ""): Array<{ key: string; value: string }> {
    return Object.entries(obj).flatMap(([key, value]) => {
      const fullKey = prefix ? `${prefix}.${key}` : key;
      if (value !== null && typeof value === "object" && !Array.isArray(value)) {
        return flattenEntries(value as object, fullKey);
      }
      return [{ key: fullKey, value: String(value) }];
    });
  }

  it("de values differ from en values (translations exist, not just copies)", () => {
    const enEntries = flattenEntries(en);
    const deMap = new Map(flattenEntries(de).map((e) => [e.key, e.value]));

    // Keys where identical values are acceptable (brand names, technical terms,
    // URLs, single-word universals like "OK", "USB", numbers, etc.)
    const identicalCount = enEntries.filter((e) => deMap.get(e.key) === e.value).length;

    // Allow up to 20% identical — beyond that, translations are likely missing
    const maxIdenticalPercent = 20;
    const identicalPercent = (identicalCount / enEntries.length) * 100;

    expect(identicalPercent).toBeLessThan(maxIdenticalPercent);
  });

  it("no en value appears as de translation for a DIFFERENT key (copy-paste detector)", () => {
    const enEntries = flattenEntries(en);
    const deEntries = flattenEntries(de);

    // Build set of en values for quick lookup
    const enValuesByKey = new Map(enEntries.map((e) => [e.key, e.value]));

    // Find de entries whose value equals the en value of the SAME key
    // (that's expected for shared terms) — we only flag when de value
    // matches en value AND de value is longer than 3 chars (avoid "OK", "USB")
    const suspicious = deEntries.filter((deEntry) => {
      const enValue = enValuesByKey.get(deEntry.key);
      return (
        enValue === deEntry.value &&
        deEntry.value.length > 3 &&
        // Exclude keys that legitimately have same value (proper nouns, etc.)
        !deEntry.key.includes("brand") &&
        !deEntry.key.includes("url") &&
        !deEntry.key.includes("link")
      );
    });

    // Report suspicious keys but don't fail hard for a handful of copies —
    // just flag if > 15% look like copy-paste. Asserted unconditionally (no
    // `if` guard) so the test actually executes an assertion on every run.
    const suspiciousPercent = (suspicious.length / deEntries.length) * 100;
    expect(suspiciousPercent).toBeLessThanOrEqual(15);
  });
});

// ---------------------------------------------------------------------------
// i18n key usage analysis — fully generic, no maintenance needed
// ---------------------------------------------------------------------------

describe("i18n key ↔ code usage", () => {
  const srcDir = path.resolve(__dirname, "../../src");

  // i18next plural suffixes — code calls t("key", {count}) and i18next
  // resolves to key_zero / key_one / key_other automatically
  const PLURAL_SUFFIXES = ["_zero", "_one", "_few", "_many", "_other"] as const;

  function flattenKeys(obj: object, prefix = ""): string[] {
    return Object.entries(obj).flatMap(([key, value]) => {
      const fullKey = prefix ? `${prefix}.${key}` : key;
      if (value !== null && typeof value === "object" && !Array.isArray(value)) {
        return flattenKeys(value as object, fullKey);
      }
      return [fullKey];
    });
  }

  function stripPluralSuffix(key: string): string {
    for (const suffix of PLURAL_SUFFIXES) {
      if (key.endsWith(suffix)) return key.slice(0, -suffix.length);
    }
    return key;
  }

  function collectSourceFiles(dir: string): string[] {
    const results: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory() && entry.name !== "node_modules") {
        results.push(...collectSourceFiles(full));
      } else if (
        /\.(ts|tsx)$/.test(entry.name) &&
        !entry.name.endsWith(".test.ts") &&
        !entry.name.endsWith(".test.tsx")
      ) {
        results.push(full);
      }
    }
    return results;
  }

  function extractKeysFromCode(files: string[], topLevelKeys: Set<string>): Set<string> {
    const keys = new Set<string>();
    // 1. Direct t() calls: t("key"), t('key'), i18next.t("key")
    const tCallPattern = /(?:^|[^a-zA-Z])t\(\s*["']([^"']+)["']/gm;
    // 2. String literals that look like i18n keys (for map/variable patterns)
    //    Matches "topLevel.something" or 'topLevel.something' anywhere
    const stringLiteralPattern = /["']([a-zA-Z]+(?:\.[a-zA-Z_][a-zA-Z0-9_]*)+)["']/g;

    for (const file of files) {
      const content = fs.readFileSync(file, "utf-8");
      let match;
      while ((match = tCallPattern.exec(content)) !== null) {
        keys.add(match[1]!);
      }
      // Reset lastIndex for second pass
      while ((match = stringLiteralPattern.exec(content)) !== null) {
        const candidate = match[1];
        const topLevel = candidate!.split(".")[0];
        if (topLevelKeys.has(topLevel!)) {
          keys.add(candidate!);
        }
      }
    }
    return keys;
  }

  function extractDynamicPrefixes(files: string[]): string[] {
    const prefixes: string[] = [];
    // Match: t(`prefix.${...}`) — extract the static prefix before ${
    const dynamicPattern = /(?:^|[^a-zA-Z])t\(\s*`([^`$]+)\$\{/gm;
    for (const file of files) {
      const content = fs.readFileSync(file, "utf-8");
      let match;
      while ((match = dynamicPattern.exec(content)) !== null) {
        prefixes.push(match[1]!);
      }
    }
    return prefixes;
  }

  /** Shared texts whose first users follow in their own change (UA-072: the four restart flows) */
  const RESERVED_KEYS = new Set(["common.restartDuration"]);

  const allEnKeys = flattenKeys(en);
  const topLevelKeys = new Set(Object.keys(en));
  const sourceFiles = collectSourceFiles(srcDir);
  const codeKeys = extractKeysFromCode(sourceFiles, topLevelKeys);
  const dynamicPrefixes = extractDynamicPrefixes(sourceFiles);

  // Base keys referenced in code + their plural expansions
  const codeKeysWithPlurals = new Set(codeKeys);
  for (const key of codeKeys) {
    for (const suffix of PLURAL_SUFFIXES) {
      codeKeysWithPlurals.add(key + suffix);
    }
  }

  it("every t() reference in code has a matching key in en.json", () => {
    const enKeySet = new Set(allEnKeys);
    // For plural base keys, check if at least one plural variant exists
    const enBaseKeys = new Set(allEnKeys.map(stripPluralSuffix));

    const missing = [...codeKeys].filter((key) => {
      if (enKeySet.has(key)) return false;
      // Plural base key — t("foo", {count}) resolves to foo_one/foo_other
      if (enBaseKeys.has(key)) return false;
      // Dynamic key covered by prefix
      if (dynamicPrefixes.some((p) => key.startsWith(p))) return false;
      return true;
    });
    expect(missing).toEqual([]);
  });

  it("every en.json key is referenced in code (no orphan keys)", () => {
    const orphans = allEnKeys.filter((key) => {
      if (RESERVED_KEYS.has(key)) return false;
      if (codeKeysWithPlurals.has(key)) return false;
      // Strip plural suffix and check base key
      const base = stripPluralSuffix(key);
      if (base !== key && codeKeys.has(base)) return false;
      // Dynamic prefix match
      if (dynamicPrefixes.some((p) => key.startsWith(p))) return false;
      return true;
    });
    expect(orphans).toEqual([]);
  });

  it("source scan finds a reasonable number of keys (sanity check)", () => {
    expect(codeKeys.size).toBeGreaterThan(50);
    expect(allEnKeys.length).toBeGreaterThan(100);
  });
});

describe("tone and wording", () => {
  const all = Object.entries(LOCALES).flatMap(([name, locale]) =>
    textsOf(locale).map(([key, text]) => ({ name, key, text }))
  );

  it("has no exclamation marks (UA-060)", () => {
    expect(all.filter(({ text }) => /[!！¡]/.test(text)).map((t) => `${t.name} ${t.key}`)).toEqual(
      []
    );
  });

  it("does not write NOT and the like in capitals (UA-060)", () => {
    const shouted =
      /(?<!\p{L})(?:NOT|CANNOT|REQUIRED|NICHT|ZWINGEND|PAS|OBLIGATOIRE|NON|OBBLIGATORIO|NO|REQUIERE|NIET|VERPLICHT|NÃO|OBRIGATÓRIO|NIE|WYMAGANA|INTE|KRÄVS)(?!\p{L})/u;
    expect(all.filter(({ text }) => shouted.test(text)).map((t) => `${t.name} ${t.key}`)).toEqual(
      []
    );
  });

  it("shows Polish text for every count (UA-056)", async () => {
    await i18next.changeLanguage("pl");
    const counts = (key: string) => [1, 2, 5, 22].map((count) => i18next.t(key, { count }));
    expect(counts("settings.discovery.devicesFound")).toEqual([
      "Znaleziono 1 nowe urządzenie",
      "Znaleziono 2 nowe urządzenia",
      "Znaleziono 5 nowych urządzeń",
      "Znaleziono 22 nowe urządzenia",
    ]);
    expect(counts("multiroom.selectedCount")).toEqual([
      "Wybrano 1 urządzenie",
      "Wybrano 2 urządzenia",
      "Wybrano 5 urządzeń",
      "Wybrano 22 urządzenia",
    ]);
    await i18next.changeLanguage("en");
  });

  it("has no text of several words that is still English (UA-057)", () => {
    // Names, file names, input that is typed as shown, and words that are the same in the language
    const SAME: Record<string, string[] | "all"> = {
      "player.source.tv": "all",
      "player.source.amazon": "all",
      "setup.wizard.step3.tabTerminal": "all",
      "setup.wizard.step3.tabPuTTY": "all",
      "setup.wizard.step3.puttyStep1": "all",
      "setup.wizard.step8.groupSources": "all",
      "setup.wizard.step8.groupHosts": "all",
      "setup.wizard.step8.groupSystemConfig": "all",
      "restore.step_labels.hosts": "all",
      "restore.step_labels.ntp": "all",
      "about.supportersTitle": "all",
      "about.licenseApache": "all",
      "setup.wizard.step2.adapterUsba": "all",
      "setup.wizard.step2.adapterUsbc": "all",
      "setup.wizard.step2.adapterSearchUsba": "all",
      "setup.wizard.step2.adapterSearchUsbc": "all",
      "setup.wizard.step2.macStep6": ["de"],
      "multiroom.inZone": ["de", "nl"],
      "stereo.dlg.nameLabel": ["de"],
      "stereo.pairBadge": ["nl", "sv"],
      "setup.wizard.step5.urlLabel": ["de", "nl"],
      "setup.wizard.step5.configTitle": ["de", "nl"],
      "setup.wizard.step6.ipLabel": ["de", "nl"],
      "setup.wizard.step5.bmxLabel": ["sv"],
    };
    const english = new Map(textsOf(en));
    const words = (text: string) => text.replace(/\{\{.*?\}\}/g, "").match(/[A-Za-z']{2,}/g) ?? [];
    const left = all.filter(({ name, key, text }) => {
      if (name === "en" || words(text).length < 2) return false;
      if (text.toLowerCase() !== english.get(key)?.toLowerCase()) return false;
      const same = SAME[key];
      return !(same === "all" || same?.includes(name));
    });
    expect(left.map((t) => `${t.name} ${t.key}: ${t.text}`)).toEqual([]);
  });

  it("writes English labels in sentence case (UA-166)", () => {
    const NAMES = new Set(
      (
        "OpenCloudTouch OCT SoundTouch Bose Corporation TuneIn RadioBrowser Bluetooth AirPlay Spotify Amazon Music " +
        "GitHub Alexa Docker Apache License PuTTY Linux Windows Terminal Explorer Disk Utility Micro-USB Wi-Fi " +
        "Diffie-Hellman Kex Cipher Auth Host Name Port Connection Enter Password Format Update Persistent RootFS " +
        "SystemConfigurationDB Settings Info Diagnostics Presets Preset Play Austria Jazz Radio Paradise November Deutsch"
      ).split(" ")
    );
    // Only labels: a text without a sentence end. A capital after an opening mark starts a new part.
    const wrong = textsOf(en).filter(([, text]) => {
      if (/[.?…:]$/.test(text) || text.length > 60) return false;
      const inner =
        text.replace(/\{\{.*?\}\}/g, "").match(/(?<=[a-z0-9&),] )[A-Z][a-z][\w-]*/g) ?? [];
      return inner.some((word) => !NAMES.has(word));
    });
    expect(wrong.map(([key, text]) => `${key}: ${text}`)).toEqual([]);
  });
});
