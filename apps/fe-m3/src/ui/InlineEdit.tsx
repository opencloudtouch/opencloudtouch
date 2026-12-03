import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";
import { Button } from "./Button";
import { cx } from "./cx";
import { Icon } from "./Icon";
import { useMounted } from "./player-utils";

export interface InlineEditProps {
  /** the saved value shown in display mode; the parent updates it after a successful save */
  value: string;
  /**
   * Saves the new (trimmed) value. Return a Promise: the field is locked while it runs; a rejection
   * shows the error line (`saveError`) and keeps the form open.
   */
  onSave: (next: string) => void | Promise<unknown>;
  /** accessible name of the input */
  label: string;
  /** visually hidden text after the value on the display button ("Change name"): the name reads "<value>, Change name" */
  editHint: string;
  /** accessible names of the icon buttons */
  saveLabel: string;
  cancelLabel: string;
  /** line under the field while editing ("Enter saves, Esc cancels") */
  hint: ReactNode;
  /** replaces the hint while saving */
  savingHint?: ReactNode;
  /** returns an error text for an invalid value, or null. Runs before onSave with the trimmed value. */
  validate?: (next: string) => ReactNode | null;
  /** error text when onSave rejects (required; never the raw error message: pass a translated text or a function of the error) */
  saveError: ReactNode | ((error: unknown) => ReactNode);
  /** text announced after a successful save */
  savedAnnouncement?: (saved: string) => string;
  maxLength?: number;
  /** open in edit mode (static state demos) */
  defaultEditing?: boolean;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}

/** Edit a short name in place. Enter saves, Esc cancels, leaving the field does NOT save. */
export function InlineEdit({
  value,
  onSave,
  label,
  editHint,
  saveLabel,
  cancelLabel,
  hint,
  savingHint,
  validate,
  saveError,
  savedAnnouncement,
  maxLength = 30,
  defaultEditing = false,
  className,
  ref,
}: Readonly<InlineEditProps>) {
  const [editing, setEditing] = useState(defaultEditing);
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<ReactNode>(null);
  const [live, setLive] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const displayRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef(false);
  const mountedRef = useMounted();
  const baseId = useId();
  const hintId = `${baseId}-hint`;
  const errorId = `${baseId}-error`;
  const hasError = error !== null && error !== undefined && error !== false;

  const mountedOnceRef = useRef(false);
  useEffect(() => {
    if (!mountedOnceRef.current) {
      mountedOnceRef.current = true; // no focus grab for a form that starts open
      return;
    }
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    } else if (returnFocusRef.current) {
      returnFocusRef.current = false;
      displayRef.current?.focus();
    }
  }, [editing]);

  const open = () => {
    setDraft(value);
    setError(null);
    setEditing(true);
  };

  const close = (focus: boolean) => {
    returnFocusRef.current = focus;
    setError(null);
    setEditing(false);
  };

  const save = async () => {
    if (saving) return;
    const next = draft.trim();
    const invalid = validate?.(next);
    if (invalid !== null && invalid !== undefined && invalid !== false) {
      setError(invalid);
      inputRef.current?.focus();
      return;
    }
    setSaving(true);
    try {
      await onSave(next);
      if (!mountedRef.current) return;
      setSaving(false);
      setLive(savedAnnouncement ? savedAnnouncement(next) : "");
      close(true);
    } catch (err) {
      if (!mountedRef.current) return;
      setSaving(false);
      // never the raw error text: the parent supplies the (translated) message
      setError(typeof saveError === "function" ? saveError(err) : saveError);
      // the input was disabled while saving: wait for it to be enabled again before focusing it
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      void save();
    } else if (e.key === "Escape") {
      e.preventDefault();
      if (!saving) close(true);
    }
  };

  const onInput = (e: ChangeEvent<HTMLInputElement>) => {
    setDraft(e.target.value);
    if (hasError) setError(null);
  };

  const count = draft.length;
  return (
    <div ref={ref} className={cx("ui-edit", className)} data-mode={editing ? "edit" : "display"}>
      <button
        ref={displayRef}
        type="button"
        className="ui-edit-display"
        title={value}
        hidden={editing}
        onClick={open}
      >
        <span className="ui-edit-text">{value}</span>
        <span className="visually-hidden">{` – ${editHint}`}</span>
        <span className="ui-edit-pencil">{Icon.Pencil(16)}</span>
      </button>
      <div className="ui-edit-form" hidden={!editing}>
        <div className="ui-edit-field" data-saving={saving ? "true" : "false"}>
          <input
            ref={inputRef}
            className="ui-input ui-edit-input"
            value={draft}
            maxLength={maxLength}
            aria-label={label}
            aria-describedby={hasError ? errorId : hintId}
            aria-invalid={hasError ? true : undefined}
            aria-busy={saving ? true : undefined}
            disabled={saving}
            autoComplete="off"
            onChange={onInput}
            onKeyDown={onKeyDown}
          />
        </div>
        <div className="ui-edit-actions">
          <Button
            iconOnly
            aria-label={saveLabel}
            aria-disabled={saving ? true : undefined}
            onClick={() => void save()}
          >
            {Icon.Check(20)}
          </Button>
          <Button
            iconOnly
            variant="secondary"
            aria-label={cancelLabel}
            aria-disabled={saving ? true : undefined}
            onClick={() => {
              if (!saving) close(true);
            }}
          >
            {Icon.X(20)}
          </Button>
        </div>
      </div>
      <div className="ui-edit-msg">
        <span className="ui-edit-hint" id={hintId} hidden={hasError}>
          {saving && savingHint ? savingHint : hint}
        </span>
        <span className="ui-field-error" id={errorId} hidden={!hasError}>
          {Icon.Alert(14)}
          <span>{error}</span>
        </span>
        <span
          className="ui-edit-count"
          aria-hidden="true"
          data-near={count >= maxLength - 4 ? "" : undefined}
        >
          {count}/{maxLength}
        </span>
      </div>
      <span className="visually-hidden" role="status">
        {live}
      </span>
    </div>
  );
}
