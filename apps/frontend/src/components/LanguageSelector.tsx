import {
  useRef,
  useState,
  useEffect,
  useCallback,
  useId,
  type KeyboardEvent,
  type FocusEvent,
} from "react";
import { useTranslation } from "react-i18next";
import "flag-icons/css/flag-icons.min.css";
import { changeLanguage, UI_LOCALES, LOCALE_CONFIGS, UILocale } from "../i18n";
import { Icon } from "./Icon";
import "./LanguageSelector.css";

/**
 * Language selector: a button that opens a listbox (APG "collapsible listbox").
 *
 * Keyboard: Enter/Space/ArrowDown/ArrowUp on the button open the list with focus on the
 * selected option. In the list there is one tab stop (roving tabindex); Arrow keys, Home, End
 * and typing a first letter move focus; Enter/Space select; Escape and Shift+Tab close and return
 * to the button; Tab or any focus loss closes the list.
 */
export default function LanguageSelector() {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [focusIndex, setFocusIndex] = useState(0);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listId = useId();

  const currentLocale = (
    UI_LOCALES.includes(i18n.language as UILocale) ? i18n.language : "en"
  ) as UILocale;

  const currentConfig = LOCALE_CONFIGS[currentLocale];
  const currentIndex = UI_LOCALES.indexOf(currentLocale);

  const close = useCallback(() => setOpen(false), []);

  const openList = useCallback(() => {
    setFocusIndex(currentIndex);
    setOpen(true);
  }, [currentIndex]);

  // Close on outside click (pointer on a non-focusable area does not move focus)
  useEffect(() => {
    if (!open) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        close();
      }
    };
    document.addEventListener("mousedown", handleMouseDown);
    return () => document.removeEventListener("mousedown", handleMouseDown);
  }, [open, close]);

  // Close on Escape while open (and hand focus back to the button if it was inside the list)
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        if (wrapperRef.current?.contains(document.activeElement)) buttonRef.current?.focus();
        close();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, close]);

  // Focus follows the roving tab stop while the list is open
  useEffect(() => {
    if (!open) return;
    const options = wrapperRef.current?.querySelectorAll<HTMLElement>('[role="option"]');
    options?.[focusIndex]?.focus();
  }, [open, focusIndex]);

  const handleSelect = (locale: UILocale) => {
    changeLanguage(locale);
    close();
    buttonRef.current?.focus();
  };

  const handleButtonKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      openList();
    }
  };

  // Typeahead: next option (after the focused one) whose native name starts with the key
  const findByChar = (char: string): number => {
    const lower = char.toLocaleLowerCase();
    for (let step = 1; step <= UI_LOCALES.length; step++) {
      const idx = (focusIndex + step) % UI_LOCALES.length;
      const locale = UI_LOCALES[idx];
      if (locale && LOCALE_CONFIGS[locale].nativeName.toLocaleLowerCase().startsWith(lower)) {
        return idx;
      }
    }
    return -1;
  };

  const handleOptionKeyDown = (e: KeyboardEvent<HTMLLIElement>, locale: UILocale) => {
    const last = UI_LOCALES.length - 1;
    switch (e.key) {
      case "Enter":
      case " ":
        e.preventDefault();
        handleSelect(locale);
        return;
      case "ArrowDown":
        e.preventDefault();
        setFocusIndex((i) => (i >= last ? 0 : i + 1));
        return;
      case "ArrowUp":
        e.preventDefault();
        setFocusIndex((i) => (i <= 0 ? last : i - 1));
        return;
      case "Home":
        e.preventDefault();
        setFocusIndex(0);
        return;
      case "End":
        e.preventDefault();
        setFocusIndex(last);
        return;
      case "Tab":
        // Forward Tab: the browser moves focus on and the focusout handler closes the list.
        if (e.shiftKey) {
          e.preventDefault();
          close();
          buttonRef.current?.focus();
        }
        return;
      default:
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const idx = findByChar(e.key);
          if (idx >= 0) {
            e.preventDefault();
            setFocusIndex(idx);
          }
        }
    }
  };

  // Close when focus leaves the list (Tab, click elsewhere, window switch)
  const handleListBlur = (e: FocusEvent<HTMLUListElement>) => {
    const next = e.relatedTarget as Node | null;
    if (next && e.currentTarget.contains(next)) return;
    if (next && next === buttonRef.current) return; // the button's own click toggles
    close();
  };

  return (
    <div className="lang-selector-wrapper" ref={wrapperRef}>
      {/* Loads every flag image up front (ES and BR are separate files): no blank flags when the list opens */}
      <span className="lang-flag-preload" aria-hidden="true">
        {UI_LOCALES.map((locale) => (
          <span key={locale} className={`fi fi-${LOCALE_CONFIGS[locale].flag}`} />
        ))}
      </span>
      {/* Name = visible code first, then purpose and current language (WCAG 2.5.3) */}
      <button
        ref={buttonRef}
        type="button"
        className="lang-selector"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listId : undefined}
        onClick={() => (open ? close() : openList())}
        onKeyDown={handleButtonKeyDown}
      >
        <span className={`fi fi-${currentConfig.flag} lang-flag`} aria-hidden="true" />
        <span className="lang-code">{currentConfig.shortCode}</span>
        <span className="visually-hidden">
          {" – "}
          {t("a11y.languageCurrent")}{" "}
          <span lang={currentConfig.code}>{currentConfig.nativeName}</span>
        </span>
      </button>

      {open && (
        <ul
          id={listId}
          className="lang-dropdown"
          role="listbox"
          aria-label={t("a11y.selectLanguage")}
          onBlur={handleListBlur}
        >
          {UI_LOCALES.map((locale, index) => {
            const config = LOCALE_CONFIGS[locale];
            const isActive = locale === currentLocale;
            return (
              <li
                key={locale}
                role="option"
                aria-selected={isActive}
                className={`lang-option${isActive ? " lang-option--active" : ""}`}
                tabIndex={index === focusIndex ? 0 : -1}
                onClick={() => handleSelect(locale)}
                onKeyDown={(e) => handleOptionKeyDown(e, locale)}
              >
                <span className={`fi fi-${config.flag} lang-option-flag`} aria-hidden="true" />
                <span className="lang-option-name" lang={config.code}>
                  {config.nativeName}
                </span>
                <span className="lang-option-code" aria-hidden="true">
                  {config.shortCode}
                </span>
                <span className="lang-option-check" aria-hidden="true">
                  {isActive && Icon.Check(18)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
