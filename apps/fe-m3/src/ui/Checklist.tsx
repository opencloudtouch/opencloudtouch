import { useId, type HTMLAttributes, type ReactNode, type Ref } from "react";
import { Badge } from "./Badge";
import { Icon } from "./Icon";
import { cx } from "./cx";

export interface ChecklistItem {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  checked: boolean;
  onChange?: (checked: boolean) => void;
  /** locked row: the box is disabled and the row carries its reason in the hint */
  locked?: boolean;
  disabled?: boolean;
  /** text badge at the end of the row ("required", "optional"): state as text, not only colour */
  badge?: string;
  badgeTone?: "neutral" | "warning" | "success" | "danger" | "info";
  /** padlock in front of the badge text (for locked required rows) */
  badgeLocked?: boolean;
}

export interface ChecklistHeading {
  heading: ReactNode;
}

export type ChecklistEntry = ChecklistItem | ChecklistHeading;

export interface ChecklistProps extends Omit<HTMLAttributes<HTMLFieldSetElement>, "children"> {
  /** visible group name; use hideLegend for a screen reader only legend */
  legend: ReactNode;
  hideLegend?: boolean;
  /** progress text, for example "2 of 3 done"; a polite status line */
  progress?: ReactNode;
  entries: ChecklistEntry[];
  ref?: Ref<HTMLFieldSetElement>;
}

function isHeading(e: ChecklistEntry): e is ChecklistHeading {
  return "heading" in e;
}

function Row({ item }: Readonly<{ item: ChecklistItem }>) {
  const id = useId();
  const hintId = item.hint != null ? `${id}-hint` : undefined;
  return (
    <label
      className={cx("ui-check", "ui-checklist-item", item.locked && "ui-checklist-item--locked")}
      htmlFor={id}
    >
      <input
        id={id}
        type="checkbox"
        checked={item.locked ? true : item.checked}
        disabled={item.locked || item.disabled}
        aria-describedby={hintId}
        onChange={(e) => {
          if (!item.locked && !item.disabled) item.onChange?.(e.target.checked);
        }}
      />
      <span className="ui-check-text">
        <span>{item.label}</span>
        {item.hint != null ? (
          <span className="ui-check-hint" id={hintId}>
            {item.hint}
          </span>
        ) : null}
      </span>
      {item.badge ? (
        <Badge
          size="small"
          variant={item.badgeTone ?? "neutral"}
          icon={item.badgeLocked ? Icon.Lock(12) : undefined}
        >
          {item.badge}
        </Badge>
      ) : null}
    </label>
  );
}

/** Input list: native checkboxes in a fieldset with an optional progress line, group headings, badges and locked rows. */
export function Checklist({
  legend,
  hideLegend = false,
  progress,
  entries,
  className,
  ...rest
}: Readonly<ChecklistProps>) {
  return (
    <fieldset {...rest} className={cx("ui-checklist", className)}>
      <legend className={hideLegend ? "visually-hidden" : "ui-checklist-legend"}>{legend}</legend>
      {progress != null ? (
        <p className="ui-checklist-progress" role="status">
          {progress}
        </p>
      ) : null}
      {entries.map((e, i) =>
        isHeading(e) ? (
          <p className="ui-checklist-heading" key={`h${i}`}>
            {e.heading}
          </p>
        ) : (
          <Row key={e.id} item={e} />
        )
      )}
    </fieldset>
  );
}

export type CheckResultStatus = "pass" | "fail" | "warn" | "pending";

export interface CheckResult {
  id?: string;
  status: CheckResultStatus;
  text: ReactNode;
  detail?: ReactNode;
}

export interface ChecklistResultsProps extends Omit<
  HTMLAttributes<HTMLUListElement>,
  "children" | "results"
> {
  results: CheckResult[];
  /** visible state word per status ("Passed", "Failed", ...): the state is never only an icon or a colour */
  statusLabels: Record<CheckResultStatus, string>;
  ref?: Ref<HTMLUListElement>;
}

const RESULT_ICON: Record<CheckResultStatus, () => ReactNode> = {
  pass: () => Icon.CircleCheck(20),
  fail: () => Icon.CircleX(20),
  warn: () => Icon.Alert(20),
  pending: () => Icon.Clock(20),
};

/** Result list (pass, fail, warning, pending) with icon and a visible state word per row. Name it with aria-label or aria-labelledby. */
export function ChecklistResults({
  results,
  statusLabels,
  className,
  ...rest
}: Readonly<ChecklistResultsProps>) {
  return (
    <ul {...rest} className={cx("ui-checklist-results", className)} role="list">
      {results.map((r, i) => (
        <li
          key={r.id ?? i}
          className={cx("ui-checklist-result", `ui-checklist-result--${r.status}`)}
        >
          <span className="ui-checklist-result-icon" aria-hidden="true">
            {RESULT_ICON[r.status]()}
          </span>
          <span className="ui-checklist-result-body">
            <span className="ui-checklist-result-text">{r.text}</span>
            {r.detail != null ? (
              <span className="ui-checklist-result-detail">{r.detail}</span>
            ) : null}
          </span>
          <span className="ui-checklist-result-status">{statusLabels[r.status]}</span>
        </li>
      ))}
    </ul>
  );
}

export interface ChecklistGroupProps extends HTMLAttributes<HTMLDivElement> {
  /** optional heading above each list; give each ChecklistResults below its own aria-label */
  children: ReactNode;
  ref?: Ref<HTMLDivElement>;
}

/** Wrapper that spaces several headed result lists. */
export function ChecklistGroup({ className, children, ...rest }: Readonly<ChecklistGroupProps>) {
  return (
    <div {...rest} className={cx("ui-checklist-group", className)}>
      {children}
    </div>
  );
}

export interface ChecklistHeadingProps extends HTMLAttributes<HTMLHeadingElement> {
  children: ReactNode;
}

/** h3 heading in the look of the checklist group heading, for result groups. */
export function ChecklistGroupHeading({
  className,
  children,
  ...rest
}: Readonly<ChecklistHeadingProps>) {
  return (
    <h3
      {...rest}
      className={cx("ui-checklist-heading", className)}
      style={{ margin: 0, ...rest.style }}
    >
      {children}
    </h3>
  );
}
