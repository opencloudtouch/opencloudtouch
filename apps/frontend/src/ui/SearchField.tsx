import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";
import { Icon } from "./Icon";
import { Spinner } from "./Spinner";
import { cx } from "./cx";

export interface SearchFieldProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "value" | "defaultValue" | "onChange" | "children" | "role"
> {
  /** visible label */
  label: ReactNode;
  /** text of the field (controlled) */
  value?: string;
  defaultValue?: string;
  /** every change of the text */
  onChange?: (value: string) => void;
  /**
   * Called with the trimmed query after a pause of `debounceMs`, at once on Enter, and with "" when the field is
   * cleared or shorter than `minLength` (reset the results).
   */
  onSearch?: (query: string) => void;
  /** pause after typing before onSearch fires (default 300) */
  debounceMs?: number;
  /** shortest query that is searched (default 3) */
  minLength?: number;
  /** accessible name of the clear button, e.g. "Clear search" from i18n */
  clearLabel: string;
  /** hint under the field */
  hint?: ReactNode;
  /** replaces the hint while the text is shorter than minLength: (characters missing, minLength) => text */
  minLengthHint?: (missing: number, minLength: number) => ReactNode;
  /** error text: marks the input invalid and is read with the label */
  error?: ReactNode;
  /** a search is running: magnifier becomes a spinner, aria-busy */
  busy?: boolean;
  /** text of the live region, e.g. "12 results for "radio"" or "Searching ..." */
  resultCount?: ReactNode;
  /** accessible name of the search landmark (defaults to the label when it is a string) */
  landmarkLabel?: string;
  inputRef?: Ref<HTMLInputElement>;
}

/** Search field: type=search, magnifier, clear button, busy spinner, debounced onSearch, min-length hint and a live result count. */
export function SearchField({
  label,
  value: valueProp,
  defaultValue = "",
  onChange,
  onSearch,
  debounceMs = 300,
  minLength = 3,
  clearLabel,
  hint,
  minLengthHint,
  error,
  busy = false,
  resultCount,
  landmarkLabel,
  inputRef,
  id,
  className,
  disabled,
  onKeyDown,
  ...rest
}: Readonly<SearchFieldProps>) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const controlled = valueProp !== undefined;
  const [inner, setInner] = useState(defaultValue);
  const value = controlled ? valueProp : inner;
  const localRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const searchRef = useRef(onSearch);
  useEffect(() => {
    searchRef.current = onSearch;
  });
  useEffect(() => () => clearTimeout(timerRef.current), []);

  const setRefs = (el: HTMLInputElement | null) => {
    localRef.current = el;
    if (typeof inputRef === "function") inputRef(el);
    else if (inputRef) inputRef.current = el;
  };

  const run = (text: string) => {
    clearTimeout(timerRef.current);
    const q = text.trim();
    searchRef.current?.(q.length >= minLength ? q : "");
  };

  const update = (text: string, immediate: boolean) => {
    if (!controlled) setInner(text);
    onChange?.(text);
    clearTimeout(timerRef.current);
    if (immediate) run(text);
    else timerRef.current = setTimeout(() => run(text), debounceMs);
  };

  const missing = value.length > 0 && value.length < minLength ? minLength - value.length : 0;
  const hintNode = missing > 0 && minLengthHint ? minLengthHint(missing, minLength) : hint;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const countId = `${inputId}-count`;
  const describedBy =
    [hintNode ? hintId : null, error ? errorId : null, countId].filter(Boolean).join(" ") ||
    undefined;

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented) return;
    if (e.key === "Enter") {
      e.preventDefault();
      run(e.currentTarget.value);
    } else if (e.key === "Escape" && e.currentTarget.value) {
      e.preventDefault();
      e.stopPropagation();
      update("", true);
    }
  };

  return (
    <div
      className={cx("ui-search", className)}
      role="search"
      aria-label={landmarkLabel ?? (typeof label === "string" ? label : undefined)}
    >
      <label className="ui-label" htmlFor={inputId}>
        {label}
      </label>
      <div className="ui-search-box" aria-busy={busy ? true : undefined}>
        <span className="ui-search-icon" aria-hidden="true">
          {Icon.Search(18)}
          <Spinner size="sm" />
        </span>
        <input
          autoComplete="off"
          enterKeyHint="search"
          {...rest}
          ref={setRefs}
          id={inputId}
          type="search"
          className="ui-input ui-search-input"
          value={value}
          disabled={disabled}
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
          onChange={(e: ChangeEvent<HTMLInputElement>) => update(e.target.value, false)}
          onKeyDown={handleKeyDown}
        />
        <button
          type="button"
          className="btn btn-ghost btn-icon ui-search-clear"
          aria-label={clearLabel}
          hidden={!value || disabled}
          onClick={() => {
            update("", true);
            localRef.current?.focus();
          }}
        >
          {Icon.X(18)}
        </button>
      </div>
      {hintNode ? (
        <span className="ui-field-hint" id={hintId}>
          {hintNode}
        </span>
      ) : null}
      {error ? (
        <span className="ui-field-error" id={errorId}>
          {Icon.Alert(14)}
          <span>{error}</span>
        </span>
      ) : null}
      <p className="ui-search-count" id={countId} role="status" aria-live="polite">
        {resultCount}
      </p>
    </div>
  );
}
