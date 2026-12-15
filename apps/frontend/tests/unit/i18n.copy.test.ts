import { describe, it, expect } from "vitest";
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

/**
 * Copy rules from docs/design/DESIGN_RULES.md §5: calm voice (no exclamation
 * marks, no all-caps shouting), sentence case in English, no login wording in
 * an app without login, and safety-relevant setup/restore texts translated.
 */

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
const NON_EN = Object.entries(LOCALES).filter(([name]) => name !== "en");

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

const enFlat = flatten(en);

describe("Calm voice (I18N-06)", () => {
  // Acronyms and technical names that are written in capitals by convention.
  const ALLOWED_CAPS = new Set([
    "AAC",
    "AES",
    "API",
    "AUX",
    "BBC",
    "BMX",
    "CSV",
    "DHCP",
    "DLNA",
    "DNS",
    "DOS",
    "FAT",
    "FAQ",
    "FLAC",
    "HDMI",
    "HTTP",
    "HTTPS",
    "JPEG",
    "JPG",
    "LAN",
    "MAC",
    "MIT",
    "NAS",
    "NHK",
    "NTP",
    "OCT",
    "OTG",
    "PNG",
    "RMF",
    "SOUNDTOUCH",
    "SSH",
    "SWR",
    "TRADEMARK",
    "UPNP",
    "URL",
    "USB",
    "UUID",
    "VLAN",
    "WLAN",
    "WPS",
    "XML",
  ]);

  for (const [name, locale] of Object.entries(LOCALES)) {
    it(`${name}.json has no exclamation marks`, () => {
      const offenders = Object.entries(flatten(locale))
        .filter(([, value]) => /[!！¡]/.test(value))
        .map(([key]) => key);
      expect(offenders).toEqual([]);
    });

    it(`${name}.json has no all-caps shouting`, () => {
      const offenders = Object.entries(flatten(locale)).flatMap(([key, value]) =>
        (value.match(/(?<![\p{L}\d.-])\p{Lu}{3,}(?![\p{L}\d])/gu) ?? [])
          .filter((word) => !ALLOWED_CAPS.has(word.toUpperCase()))
          .map((word) => `${key}: ${word}`)
      );
      expect(offenders).toEqual([]);
    });
  }
});

describe("English sentence case (I18N-07)", () => {
  // Proper nouns, product names and literal UI/keyboard labels that keep
  // their capital letter inside a sentence.
  const PROPER_NOUNS = new Set([
    "Amazon",
    "Apache",
    "Austria",
    "Bluetooth",
    "Bose",
    "Connection",
    "Corporation",
    "Diagnostics",
    "Diffie-Hellman",
    "Disk",
    "Docker",
    "Enter",
    "Esc",
    "Explorer",
    "Germany",
    "GitHub",
    "Host",
    "Jazz",
    "License",
    "Micro-USB",
    "Music",
    "Name",
    "OpenCloudTouch",
    "OverrideSdkPrivateCfg",
    "Paradise",
    "Password",
    "Persistent",
    "Play",
    "Port",
    "Preset",
    "Presets",
    "Radio",
    "Rock",
    "Settings",
    "SoundTouch",
    "SystemConfigurationDB",
    "TuneIn",
    "Update",
    "Utility",
    "Volume",
    "Wi-Fi",
  ]);

  it("en.json uses sentence case, not Title Case", () => {
    const offenders = Object.entries(enFlat).flatMap(([key, value]) => {
      // Quoted UI labels, placeholders and markup are not checked.
      const text = value.replace(/\{\{\w+\}\}|<[^>]+>|"[^"]*"|'[^']*'|“[^”]*”/g, "");
      return text
        .split(/[.:?!→—–•\n(]|\s-\s/)
        .flatMap((sentence) => {
          const words = sentence.match(/[A-Za-z][\w'’-]*/g) ?? [];
          return words.slice(1).filter((w) => /^[A-Z][a-z]/.test(w) && !PROPER_NOUNS.has(w));
        })
        .map((word) => `${key}: ${word}`);
    });
    expect(offenders).toEqual([]);
  });
});

describe("No login wording (I18N-14)", () => {
  it("errors.unauthorized does not ask the user to log in", () => {
    expect(enFlat["errors.unauthorized"]).not.toMatch(/log\s?in|sign\s?in/i);
    expect(flatten(de)["errors.unauthorized"]).not.toMatch(/anmeld|autorisiert/i);
  });

  it("no English text mentions logging in", () => {
    const offenders = Object.entries(enFlat)
      .filter(([, value]) => /\blog\s?in again\b|\bplease log\s?in\b/i.test(value))
      .map(([key]) => key);
    expect(offenders).toEqual([]);
  });

  it("manualIpModal.invalidFormat shows an example address in every locale", () => {
    for (const [name, locale] of Object.entries(LOCALES)) {
      expect({ name, value: flatten(locale)["manualIpModal.invalidFormat"] }).toEqual({
        name,
        value: expect.stringMatching(/\{\{ips\}\}.*192\.168\.1\.10/),
      });
    }
  });
});

// Locale-specific values that are correctly spelled the same as in English.
const ALLOWED_IDENTICAL = new Set([
  "nl:setup.wizard.step5.configTitle", // "OpenCloudTouch server URL"
  "nl:setup.wizard.step6.ipLabel", // "OpenCloudTouch server IP:"
]);

describe("Setup and restore texts are translated (I18N-02)", () => {
  // Values that are identical in every language (file paths, product and
  // file names, loanwords used as UI terms).
  const TECHNICAL = /^(\/|Sources\.xml$|SystemConfigurationDB\.xml$|Presets$|Backup:?$)/;
  const PREFIXES = ["setup.", "restore."];
  // Literal labels of English-only third-party UIs (PuTTY).
  const LITERAL_UI_KEYS = new Set(["setup.wizard.step3.puttyStep1"]);

  for (const [name, locale] of NON_EN) {
    it(`${name}.json translates every setup/restore text`, () => {
      const flat = flatten(locale);
      const untranslated = Object.entries(enFlat)
        .filter(([key]) => PREFIXES.some((p) => key.startsWith(p)))
        .filter(([key, value]) => flat[key] === value)
        // Only texts with real words; pure technical tokens are exempt.
        .filter(([, value]) => /\b[a-z]{4,}\b/.test(value) && !TECHNICAL.test(value))
        .filter(([key]) => !LITERAL_UI_KEYS.has(key) && !ALLOWED_IDENTICAL.has(`${name}:${key}`))
        .map(([key]) => key);
      expect(untranslated).toEqual([]);
    });
  }
});
