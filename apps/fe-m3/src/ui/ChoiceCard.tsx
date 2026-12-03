import {
  useId,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
} from "react";
import { Icon } from "./Icon";
import { Spinner } from "./Spinner";
import { cx } from "./cx";

type ChoiceTone = "default" | "danger";

interface CardContent {
  icon?: ReactNode;
  /** description: read as the accessible description */
  description?: ReactNode;
  /** consequence line with its own icon; read as part of the description */
  consequence?: ReactNode;
  /** danger for irreversible choices; the consequence must then be given as text */
  tone?: ChoiceTone;
}

export interface ChoiceCardProps
  extends CardContent, Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "type" | "name"> {
  /** short name: becomes the accessible name of the card */
  name: ReactNode;
  /** busy: spinner instead of the arrow, aria-busy, clicks do nothing */
  busy?: boolean;
  /** trailing mark; defaults to an arrow, hidden from assistive tech */
  go?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

function Body({
  name,
  description,
  consequence,
  tone,
  nameId,
  descId,
  consId,
}: Readonly<
  Pick<CardContent, "description" | "consequence" | "tone"> & {
    name: ReactNode;
    nameId?: string;
    descId?: string;
    consId?: string;
  }
>) {
  return (
    <span className="ui-choice-body">
      <span className="ui-choice-name" id={nameId}>
        {name}
      </span>
      {description != null ? (
        <span className="ui-choice-desc" id={descId}>
          {description}
        </span>
      ) : null}
      {consequence != null ? (
        <span className="ui-choice-consequence" id={consId}>
          {tone === "danger" ? Icon.Alert(16) : Icon.Info(16)}
          <span>{consequence}</span>
        </span>
      ) : null}
    </span>
  );
}

/** Action card: a real button that leads on (mode choice, kind of restore). Name and description are linked separately. */
export function ChoiceCard({
  icon,
  name,
  description,
  consequence,
  tone = "default",
  busy = false,
  go,
  disabled,
  onClick,
  className,
  ...rest
}: Readonly<ChoiceCardProps>) {
  const id = useId();
  const nameId = `${id}-n`;
  const descId = description != null ? `${id}-d` : undefined;
  const consId = consequence != null ? `${id}-f` : undefined;
  const describedBy = [descId, consId].filter(Boolean).join(" ") || undefined;
  return (
    <button
      {...rest}
      type="button"
      disabled={disabled}
      aria-busy={busy ? true : undefined}
      aria-labelledby={nameId}
      aria-describedby={describedBy}
      onClick={(e) => {
        if (busy) {
          e.preventDefault();
          return;
        }
        onClick?.(e);
      }}
      className={cx(
        "ui-choice",
        tone === "danger" && "ui-choice--danger",
        disabled && "ui-choice--disabled",
        className
      )}
    >
      {icon ? (
        <span className="ui-choice-icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <Body
        name={name}
        description={description}
        consequence={consequence}
        tone={tone}
        nameId={nameId}
        descId={descId}
        consId={consId}
      />
      {busy || go !== undefined || !disabled ? (
        <span className="ui-choice-go" aria-hidden="true">
          {busy ? <Spinner size="sm" current /> : (go ?? Icon.ArrowRight(20))}
        </span>
      ) : null}
    </button>
  );
}

export interface ChoiceOptionProps
  extends CardContent, Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "children" | "name"> {
  /** radio group name (shared by all options of one ChoiceGroup) */
  name: string;
  /** visible card name; the native radio is labelled by the whole card */
  label: ReactNode;
  className?: string;
}

/** Option card: a native radio inside a card (mark = filled check). Arrow keys and Space work as for any radio group. */
export function ChoiceOption({
  name,
  label,
  icon,
  description,
  consequence,
  tone = "default",
  disabled,
  className,
  ...rest
}: Readonly<ChoiceOptionProps>) {
  return (
    <label
      className={cx(
        "ui-choice",
        "ui-choice--radio",
        tone === "danger" && "ui-choice--danger",
        disabled && "ui-choice--disabled",
        className
      )}
    >
      <input {...rest} className="ui-choice-input" type="radio" name={name} disabled={disabled} />
      {icon ? (
        <span className="ui-choice-icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <Body name={label} description={description} consequence={consequence} tone={tone} />
      <span className="ui-choice-mark" aria-hidden="true">
        {Icon.Check(16)}
      </span>
    </label>
  );
}

export interface ChoiceGridProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  ref?: Ref<HTMLDivElement>;
}

/** Grid of choice cards (one column on phones). */
export function ChoiceGrid({ className, children, ...rest }: Readonly<ChoiceGridProps>) {
  return (
    <div {...rest} className={cx("ui-choicegrid", className)}>
      {children}
    </div>
  );
}

export interface ChoiceGroupProps extends Omit<HTMLAttributes<HTMLFieldSetElement>, "children"> {
  /** the question; read as the group name */
  legend: ReactNode;
  hideLegend?: boolean;
  /** ChoiceOption cards */
  children: ReactNode;
  ref?: Ref<HTMLFieldSetElement>;
}

/** Fieldset with legend around option cards (radio group). */
export function ChoiceGroup({
  legend,
  hideLegend = false,
  className,
  children,
  ...rest
}: Readonly<ChoiceGroupProps>) {
  return (
    <fieldset {...rest} className={cx("ui-choicegroup", className)}>
      <legend className={hideLegend ? "visually-hidden" : undefined}>{legend}</legend>
      <ChoiceGrid>{children}</ChoiceGrid>
    </fieldset>
  );
}
