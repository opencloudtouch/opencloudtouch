import { describe, it, expect } from "vitest";
import i18next from "i18next";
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

const PLURAL_SUFFIX_RE = /_(zero|one|two|few|many|other)$/;

function flatten(obj: object, prefix = ""): Record<string, string> {
  return Object.entries(obj).reduce<Record<string, string>>((acc, [key, value]) => {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === "object") {
      Object.assign(acc, flatten(value as object, fullKey));
    } else {
      acc[fullKey] = String(value);
    }
    return acc;
  }, {});
}

/** Plural base keys of a locale mapped to the CLDR categories present for them. */
function pluralGroups(locale: object): Map<string, Set<string>> {
  const groups = new Map<string, Set<string>>();
  for (const key of Object.keys(flatten(locale))) {
    const match = PLURAL_SUFFIX_RE.exec(key);
    if (!match) continue;
    const base = key.slice(0, -match[0].length);
    if (!groups.has(base)) groups.set(base, new Set());
    groups.get(base)!.add(match[1]!);
  }
  return groups;
}

const enPluralBases = [...pluralGroups(en).keys()].sort();

describe("Plural forms per locale (CLDR categories)", () => {
  it("en defines plural keys (sanity check)", () => {
    expect(enPluralBases.length).toBeGreaterThan(0);
  });

  for (const [name, locale] of Object.entries(LOCALES)) {
    it(`${name}.json has exactly the plural categories Intl.PluralRules needs`, () => {
      const required = [...new Intl.PluralRules(name).resolvedOptions().pluralCategories].sort();
      const groups = pluralGroups(locale);
      expect([...groups.keys()].sort()).toEqual(enPluralBases);
      for (const base of enPluralBases) {
        expect({ base, categories: [...(groups.get(base) ?? [])].sort() }).toEqual({
          base,
          categories: required,
        });
      }
    });
  }

  it("pl resolves every count to a Polish string (no English fallback)", async () => {
    const t = i18next.createInstance();
    await t.init({
      lng: "pl",
      fallbackLng: "en",
      resources: { en: { translation: en }, pl: { translation: pl } },
      interpolation: { escapeValue: false },
    });
    const enT = t.getFixedT("en");
    for (const count of [0, 1, 2, 3, 4, 5, 12, 21, 22, 25, 1000000]) {
      const text = t.t("settings.discovery.devicesFound", { count });
      expect(text).not.toBe(enT("settings.discovery.devicesFound", { count }));
      expect(text).toContain(String(count));
    }
    expect(t.t("settings.discovery.devicesFound", { count: 1 })).toBe(
      "Znaleziono 1 nowe urządzenie"
    );
    expect(t.t("settings.discovery.devicesFound", { count: 3 })).toBe(
      "Znaleziono 3 nowe urządzenia"
    );
    expect(t.t("settings.discovery.devicesFound", { count: 5 })).toBe(
      "Znaleziono 5 nowych urządzeń"
    );
  });

  it("fr/es/it/pt-BR do not fall back to English for counts in the 'many' category", async () => {
    for (const lng of ["fr", "es", "it", "pt-BR"]) {
      const t = i18next.createInstance();
      await t.init({
        lng,
        fallbackLng: "en",
        resources: {
          en: { translation: en },
          [lng]: { translation: LOCALES[lng]! },
        },
        interpolation: { escapeValue: false },
      });
      const text = t.t("settings.discovery.devicesFound", { count: 1000000 });
      expect(text).not.toBe(
        t.getFixedT("en")("settings.discovery.devicesFound", { count: 1000000 })
      );
    }
  });
});
