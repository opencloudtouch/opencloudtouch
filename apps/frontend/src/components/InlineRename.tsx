import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "./Icon";

export interface InlineRenameProps {
  /** current name, shown on the button */
  readonly name: string;
  /** accessible name of the text field while editing */
  readonly inputLabel: string;
  readonly maxLength: number;
  /** renaming is not possible right now (busy, creating, degraded): the button keeps its focus */
  readonly disabled?: boolean;
  /** called with the trimmed name, only when it is not empty and differs from the current name */
  readonly onSave: (name: string) => void;
}

/**
 * Inline rename of zones and stereo pairs: the name is a button ("{{name}} umbenennen"); it turns into a text
 * field, Enter saves, Esc cancels, leaving the field saves. An empty name keeps the current one.
 * After Enter or Esc focus returns to the button; after a blur (focus moved elsewhere) it is left alone.
 */
export default function InlineRename({
  name,
  inputLabel,
  maxLength,
  disabled = false,
  onSave,
}: InlineRenameProps) {
  const { t } = useTranslation();
  const hintId = useId();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const inputRef = useRef<HTMLInputElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  // Esc or Enter already ended the edit: the blur caused by the unmount must not save again
  const endedRef = useRef(false);
  const returnFocusRef = useRef(false);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    } else if (returnFocusRef.current) {
      returnFocusRef.current = false;
      buttonRef.current?.focus();
    }
  }, [editing]);

  const save = () => {
    const next = draft.trim();
    if (next && next !== name) onSave(next);
  };

  const finish = (commit: boolean) => {
    endedRef.current = true;
    returnFocusRef.current = true;
    if (commit) save();
    setEditing(false);
  };

  const handleBlur = () => {
    if (endedRef.current) return;
    save();
    setEditing(false);
  };

  if (editing) {
    return (
      <h3 className="zn-title">
        <input
          ref={inputRef}
          className="ui-input zn-name-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={handleBlur}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              finish(true);
            } else if (e.key === "Escape") {
              // Esc must not also close a surrounding dialog
              e.stopPropagation();
              finish(false);
            }
          }}
          maxLength={maxLength}
          aria-label={inputLabel}
          aria-describedby={hintId}
        />
        <span id={hintId} className="ui-field-hint zn-name-hint">
          {t("rename.hint", "Enter speichert, Esc bricht ab.")}
        </span>
      </h3>
    );
  }

  const label = t("rename.button", "{{name}} umbenennen", { name });
  return (
    <h3 className="zn-title">
      <button
        ref={buttonRef}
        type="button"
        className="zn-name"
        aria-label={label}
        aria-disabled={disabled || undefined}
        title={disabled ? undefined : label}
        onClick={() => {
          if (disabled) return;
          endedRef.current = false;
          setDraft(name);
          setEditing(true);
        }}
      >
        <span className="zn-name-text">{name}</span>
        {!disabled && (
          <span className="zn-name-icon" aria-hidden="true">
            {Icon.Pencil(16)}
          </span>
        )}
      </button>
    </h3>
  );
}
