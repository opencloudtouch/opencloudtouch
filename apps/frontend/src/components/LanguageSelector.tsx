import { useTranslation } from "react-i18next";
import "flag-icons/css/flag-icons.min.css";
import { changeLanguage, UI_LOCALES, LOCALE_CONFIGS, UILocale } from "../i18n";
import { Listbox, type ListboxOption } from "../ui";
import "./LanguageSelector.css";

/** Language menu of the header: the library listbox (one tab stop, arrow keys, Esc, focus return). */
export default function LanguageSelector() {
  const { t, i18n } = useTranslation();

  const currentLocale = (
    UI_LOCALES.includes(i18n.language as UILocale) ? i18n.language : "en"
  ) as UILocale;
  const currentConfig = LOCALE_CONFIGS[currentLocale];

  const options: ListboxOption[] = UI_LOCALES.map((locale) => {
    const config = LOCALE_CONFIGS[locale];
    return {
      value: locale,
      textValue: config.nativeName,
      meta: config.shortCode,
      label: (
        <>
          <span className={`fi fi-${config.flag} lang-flag`} aria-hidden="true" />
          {config.nativeName}
        </>
      ),
    };
  });

  return (
    <>
      {/* Loads every flag image up front (ES and BR are separate files): no blank flags when the list opens */}
      <span className="lang-flag-preload" aria-hidden="true">
        {UI_LOCALES.map((locale) => (
          <span key={locale} className={`fi fi-${LOCALE_CONFIGS[locale].flag}`} />
        ))}
      </span>
      <Listbox
        className="lang-selector"
        label={`${t("a11y.selectLanguage")}: ${currentConfig.nativeName} (${currentConfig.shortCode})`}
        listLabel={t("a11y.selectLanguage")}
        value={currentLocale}
        onChange={(value) => changeLanguage(value as UILocale)}
        options={options}
        icon={<span className={`fi fi-${currentConfig.flag} lang-flag`} aria-hidden="true" />}
        triggerText={currentConfig.shortCode}
      />
    </>
  );
}
