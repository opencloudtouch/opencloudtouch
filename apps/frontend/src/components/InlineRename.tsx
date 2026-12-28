import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { getDeviceActionError } from "../utils/apiErrors";
import { Icon } from "./Icon";
import "./InlineRename.css";

/**
 * A name that is changed in place: the name is a button with a pencil, a click turns it into a text
 * field. Enter or leaving the field saves, Esc cancels. While saving the field is read-only with a
 * spinner; an error stays under it and the typed text is kept.
 *
 * Look: centred, 22px. A parent changes it with --rename-fs and --rename-align (flex-start).
 */
export default function InlineRename({
  name,
  onSave,
  maxLength,
  label,
  hint,
  headingLevel = 2,
  emptyName,
  disabled = false,
}: Readonly<{
  name: string;
  /** Saves the trimmed name and answers with the name that is valid now; a rejection is shown as an error */
  onSave: (name: string) => Promise<{ name: string }>;
  maxLength: number;
  /** Name of the text field, e.g. "Device name" */
  label: string;
  /** What a click does, e.g. "Click to rename"; tooltip and part of the button's name */
  hint: string;
  headingLevel?: 2 | 3 | 4;
  /** The default name: an emptied field saves "" and goes back to it. Without it an empty field is ignored. */
  emptyName?: string;
  /** The name cannot be changed at the moment */
  disabled?: boolean;
}>) {
  const { t } = useTranslation();
  const Heading = `h${headingLevel}` as const;
  const errorId = useId();
  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState(name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The answered name is shown until the list behind `name` was read again
  const [renamed, setRenamed] = useState<{ from: string; to: string } | null>(null);
  if (renamed && renamed.from !== name) setRenamed(null);
  const shownName = renamed?.from === name ? renamed.to : name;

  const inputRef = useRef<HTMLInputElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const refocusRef = useRef(false);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const [overflowPx, setOverflowPx] = useState(0);
  const [running, setRunning] = useState(true);

  // Only a name that does not fit scrolls (once out and back); it is never shrunk or wrapped.
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    const text = textRef.current;
    if (!wrap || !text) return;

    const measure = () => {
      const extra = text.scrollWidth - wrap.clientWidth;
      setOverflowPx(extra > 1 ? Math.ceil(extra) : 0);
    };

    measure();
    setRunning(true);
    const observer = new ResizeObserver(measure);
    observer.observe(wrap);
    return () => observer.disconnect();
  }, [shownName, editing]);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    } else if (refocusRef.current) {
      refocusRef.current = false;
      buttonRef.current?.focus();
    }
  }, [editing]);

  const startEditing = () => {
    setEditValue(shownName);
    setError(null);
    setEditing(true);
  };

  /** Back to the name. The button takes the focus unless the user already went elsewhere. */
  const close = () => {
    refocusRef.current = document.activeElement === inputRef.current;
    setEditing(false);
    setError(null);
  };

  const save = async () => {
    const trimmed = editValue.trim();
    if (trimmed === shownName || (!trimmed && emptyName === undefined)) {
      close();
      return;
    }
    if (trimmed.length > maxLength) {
      setError(t("deviceRename.tooLong", { max: maxLength }));
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const result = await onSave(trimmed);
      setRenamed({ from: name, to: result.name });
      close();
    } catch (err) {
      setError(getDeviceActionError(t, err, "deviceRename.failed"));
    } finally {
      setSaving(false);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (saving || e.repeat) return; // a held Enter that opened the field must not close it
    if (e.key === "Enter") {
      e.preventDefault();
      void save();
    } else if (e.key === "Escape") {
      close();
    }
  };

  const handleBlur = () => {
    // After an error the text stays for correction: leaving the field must not send it again
    if (saving || error) return;
    void save();
  };

  if (editing) {
    return (
      <div className="dne" data-test="device-name-editor">
        <Heading className="dne-heading">
          <span className="dne-field">
            <input
              ref={inputRef}
              className="ui-input dne-input"
              type="text"
              value={editValue}
              onChange={(e) => {
                setEditValue(e.target.value);
                setError(null);
              }}
              onKeyDown={handleKeyDown}
              onBlur={handleBlur}
              maxLength={maxLength}
              placeholder={emptyName}
              readOnly={saving} // not disabled: that would drop the focus and the caret
              aria-label={label}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              aria-busy={saving}
              data-test="device-name-input"
            />
            {saving && (
              <span className="dne-saving ui-spin" aria-hidden="true">
                {Icon.Loader(18)}
              </span>
            )}
          </span>
        </Heading>
        {error && (
          <span
            id={errorId}
            className="ui-field-error dne-error"
            role="alert"
            data-test="device-name-error"
          >
            {Icon.CircleX(16)}
            <span>{error}</span>
          </span>
        )}
      </div>
    );
  }

  const scrolling = overflowPx > 0 && running;

  return (
    <Heading className="dne-heading">
      <button
        ref={buttonRef}
        type="button"
        className="dne-btn"
        disabled={disabled}
        onClick={startEditing}
        onPointerEnter={() => setRunning(true)}
        onFocus={() => setRunning(true)}
        title={hint}
        data-test="device-name"
        aria-label={`${shownName} — ${hint}`}
      >
        <span ref={wrapRef} className="dne-text-wrap">
          <span
            ref={textRef}
            className={`dne-text${scrolling ? " dne-text--scrolling" : ""}`}
            onAnimationEnd={() => setRunning(false)}
            style={
              scrolling
                ? ({
                    "--marquee-distance": `-${overflowPx}px`,
                    animationDuration: `${Math.max(6, overflowPx / 10)}s`,
                  } as CSSProperties)
                : undefined
            }
          >
            {shownName}
          </span>
        </span>
        <span className="dne-icon" aria-hidden="true">
          {Icon.Pencil(16)}
        </span>
      </button>
    </Heading>
  );
}
