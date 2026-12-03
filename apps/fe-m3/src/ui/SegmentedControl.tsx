import {
  useId,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";
import { cx } from "./cx";
import { isThenable, useMounted } from "./player-utils";

export interface SegmentedOption {
  value: string;
  /** visible text; in the icon variant it is visually hidden but stays the accessible name */
  label: ReactNode;
  /** icon of the icon variants (decorative) */
  icon?: ReactNode;
  /** unavailable: dashed look, stays focusable, `reason` explains why */
  disabled?: boolean;
  /** shown in the status note while this disabled option has focus or was pressed */
  reason?: ReactNode;
  /** shown in the note while this option is being selected */
  busyText?: ReactNode;
  /** shown in the note (danger tone) after selecting this option failed */
  failedText?: ReactNode;
  /** force the busy / failed look from outside (the control also derives both from a Promise returned by onChange) */
  busy?: boolean;
  failed?: boolean;
}

export interface SegmentedControlProps {
  /** accessible name of the radiogroup */
  label: string;
  options: SegmentedOption[];
  value: string | null | undefined;
  /**
   * An option was chosen. Return a Promise to get the busy state (spinner, aria-busy, group locked) until it
   * settles; a rejection marks the option as failed, choosing it again retries.
   */
  onChange: (value: string) => void | Promise<unknown>;
  /** icon only (default), icon with a visible label, or joined text pill */
  variant?: "icon" | "labels" | "text";
  /** full width (text variant) */
  block?: boolean;
  /** `auto`: arrow keys also choose (cheap changes); `manual`: arrow keys only move focus (expensive changes) */
  activation?: "auto" | "manual";
  /** status line under the control (always rendered, reserved height, announced politely) */
  note?: ReactNode;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}

/** Choose exactly one option: ARIA radiogroup with roving tabindex. */
export function SegmentedControl({
  label,
  options,
  value,
  onChange,
  variant = "icon",
  block = false,
  activation = "auto",
  note,
  className,
  ref,
}: Readonly<SegmentedControlProps>) {
  const noteId = useId();
  const mountedRef = useMounted();
  const [rove, setRove] = useState<string | null>(null);
  const [pendingValue, setPendingValue] = useState<string | null>(null);
  const [failedValue, setFailedValue] = useState<string | null>(null);
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const buttons = new Map<string, HTMLButtonElement>();

  const isBusy = (o: SegmentedOption) => !!o.busy || pendingValue === o.value;
  const isFailed = (o: SegmentedOption) => !!o.failed || failedValue === o.value;
  const groupBusy = options.some(isBusy);

  const checked = options.find((o) => o.value === value);
  const tabStop = rove ?? checked?.value ?? options[0]?.value;

  const choose = (o: SegmentedOption) => {
    if (o.disabled) {
      setReasonFor(o.value);
      return;
    }
    if (groupBusy) return;
    if (o.value === value && !isFailed(o)) return;
    setFailedValue(null);
    const result = onChange(o.value);
    if (isThenable(result)) {
      setPendingValue(o.value);
      Promise.resolve(result).then(
        () => mountedRef.current && setPendingValue(null),
        () => {
          if (!mountedRef.current) return;
          setPendingValue(null);
          setFailedValue(o.value);
        }
      );
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const current = (e.target as HTMLElement).closest<HTMLElement>("[role=radio]");
    if (!current) return;
    const i = options.findIndex((o) => buttons.get(o.value) === current);
    if (i < 0) return;
    const n = options.length;
    let next: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (i + 1) % n;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = (i - 1 + n) % n;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = n - 1;
    if (next === null) return;
    e.preventDefault();
    const target = options[next];
    if (!target) return;
    setRove(target.value);
    buttons.get(target.value)?.focus();
    if (activation !== "manual") choose(target);
  };

  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setRove(null);
    setReasonFor(null);
  };

  const busyOption = options.find(isBusy);
  const failedOption = options.find((o) => isFailed(o) && !isBusy(o));
  const reasonOption = options.find((o) => o.value === reasonFor && o.disabled);
  let noteContent: ReactNode = note;
  let tone: "danger" | undefined;
  if (busyOption?.busyText) noteContent = busyOption.busyText;
  else if (failedOption?.failedText) {
    noteContent = failedOption.failedText;
    tone = "danger";
  } else if (reasonOption?.reason) noteContent = reasonOption.reason;

  return (
    <>
      <div
        ref={ref}
        className={cx(
          "ui-seg",
          variant === "text" ? "ui-seg--text" : "ui-seg--icon",
          variant === "labels" && "ui-seg--labels",
          block && "ui-seg--block",
          className
        )}
        role="radiogroup"
        aria-label={label}
        aria-busy={groupBusy ? true : undefined}
        data-activation={activation}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
      >
        {options.map((o) => {
          const busy = isBusy(o);
          const failed = isFailed(o);
          return (
            <button
              key={o.value}
              ref={(el) => {
                if (el) buttons.set(o.value, el);
              }}
              type="button"
              className="ui-seg-btn"
              role="radio"
              aria-checked={o.value === value}
              tabIndex={o.value === tabStop ? 0 : -1}
              aria-busy={busy ? true : undefined}
              aria-disabled={o.disabled ? true : undefined}
              aria-describedby={o.disabled || failed ? noteId : undefined}
              data-state={failed && !busy ? "failed" : undefined}
              onFocus={() => {
                setRove(o.value);
                setReasonFor(o.disabled ? o.value : null);
              }}
              onClick={() => choose(o)}
            >
              <span className="ui-seg-face">
                {variant !== "text" && o.icon ? (
                  <span className="ui-seg-icon">{o.icon}</span>
                ) : null}
              </span>
              <span className="ui-seg-label">{o.label}</span>
            </button>
          );
        })}
      </div>
      <p className="ui-seg-note" id={noteId} role="status" data-tone={tone}>
        {noteContent}
      </p>
    </>
  );
}
