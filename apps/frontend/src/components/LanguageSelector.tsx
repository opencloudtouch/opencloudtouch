import { useRef, useState, useEffect, useCallback, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import "flag-icons/css/flag-icons.min.css";
import { changeLanguage, UI_LOCALES, LOCALE_CONFIGS, UILocale } from "../i18n";
import "./LanguageSelector.css";

export default function LanguageSelector() {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const currentLocale = (
    UI_LOCALES.includes(i18n.language as UILocale) ? i18n.language : "en"
  ) as UILocale;

  const currentConfig = LOCALE_CONFIGS[currentLocale];

  const close = useCallback(() => setOpen(false), []);

  // Close on outside click
  useEffect(() => {
    const handleMouseDown = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        close();
      }
    };
    document.addEventListener("mousedown", handleMouseDown);
    return () => document.removeEventListener("mousedown", handleMouseDown);
  }, [close]);

  // Close on Escape (and hand focus back to the button if it was inside the list)
  useEffect(() => {
    const handleKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        if (wrapperRef.current?.contains(document.activeElement)) buttonRef.current?.focus();
        close();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [close]);

  // A11y: moving focus into the list when it opens (active option first)
  useEffect(() => {
    if (!open) return;
    const options = wrapperRef.current?.querySelectorAll<HTMLElement>('[role="option"]');
    const active = wrapperRef.current?.querySelector<HTMLElement>(
      '[role="option"][aria-selected="true"]'
    );
    (active ?? options?.[0])?.focus();
  }, [open]);

  const handleSelect = (locale: UILocale) => {
    changeLanguage(locale);
    close();
    buttonRef.current?.focus();
  };

  // A11y: arrow-key navigation inside the listbox
  const moveFocus = (e: KeyboardEvent<HTMLLIElement>) => {
    if (e.key === "Tab") {
      // The list is one stop: Tab goes on from the button. Closed after the browser moved the focus.
      buttonRef.current?.focus();
      requestAnimationFrame(close);
      return;
    }
    const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
    if (!keys.includes(e.key)) return;
    e.preventDefault();
    const options = Array.from(
      wrapperRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? []
    );
    const idx = options.indexOf(e.currentTarget);
    let next: number;
    if (e.key === "Home") next = 0;
    else if (e.key === "End") next = options.length - 1;
    else {
      const step = e.key === "ArrowDown" ? 1 : -1;
      next = (idx + step + options.length) % options.length;
    }
    options[next]?.focus();
  };

  return (
    <div
      className="lang-selector-wrapper"
      ref={wrapperRef}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) close();
      }}
    >
      {/* Loads every flag image up front (ES and BR are separate files): no blank flags when the list opens */}
      <span className="lang-flag-preload" aria-hidden="true">
        {UI_LOCALES.map((locale) => (
          <span key={locale} className={`fi fi-${LOCALE_CONFIGS[locale].flag}`} />
        ))}
      </span>
      <button
        ref={buttonRef}
        className="lang-selector"
        // starts with the visible code and tells the current language
        aria-label={`${currentConfig.shortCode}, ${currentConfig.nativeName}, ${t("a11y.selectLanguage")}`}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
          e.preventDefault();
          setOpen(true);
        }}
      >
        <span className={`fi fi-${currentConfig.flag} lang-flag`} aria-hidden="true" />
        <span className="lang-code">{currentConfig.shortCode}</span>
      </button>

      {open && (
        <ul className="lang-dropdown" role="listbox" aria-label={t("a11y.selectLanguage")}>
          {UI_LOCALES.map((locale) => {
            const config = LOCALE_CONFIGS[locale];
            const isActive = locale === currentLocale;
            return (
              <li
                key={locale}
                role="option"
                aria-selected={isActive}
                className={`lang-option${isActive ? " lang-option--active" : ""}`}
                tabIndex={-1}
                onClick={() => handleSelect(locale)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleSelect(locale);
                  } else {
                    moveFocus(e);
                  }
                }}
              >
                <span className={`fi fi-${config.flag} lang-option-flag`} aria-hidden="true" />
                <span className="lang-option-name" lang={config.code}>
                  {config.nativeName}
                </span>
                <span className="lang-option-code" aria-hidden="true">
                  {config.shortCode}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
