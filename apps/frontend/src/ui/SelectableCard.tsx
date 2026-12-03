import {
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
  type CSSProperties,
  useId,
} from "react";
import { cx } from "./cx";
import { Icon } from "./Icon";
import { isThenable, useMounted } from "./player-utils";

export interface SelectableCardProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "children" | "size"
> {
  /** native input type: checkbox (several) or radio (one of a group) */
  type?: "checkbox" | "radio";
  /** name of the card, the first line */
  label: ReactNode;
  /** second line (model, ip, description) */
  meta?: ReactNode;
  /** badges such as the online state */
  badges?: ReactNode;
  /** visible reason why the card cannot be chosen; pair it with `disabled` */
  reason?: ReactNode;
  /** icon in front of the reason (default: lock) */
  reasonIcon?: ReactNode;
  /** large variant for wizard choices */
  large?: boolean;
  /** class of the label */
  className?: string;
  /** class of the input */
  inputClassName?: string;
  ref?: Ref<HTMLInputElement>;
}

/** A whole card as the label of a native checkbox or radio. Blocked cards say why. */
export function SelectableCard({
  type = "checkbox",
  label,
  meta,
  badges,
  reason,
  reasonIcon,
  large = false,
  className,
  inputClassName,
  ref,
  ...rest
}: Readonly<SelectableCardProps>) {
  return (
    <label className={cx("ui-selcard", large && "ui-selcard--lg", className)}>
      <input {...rest} ref={ref} type={type} className={cx("ui-selcard-input", inputClassName)} />
      <span className="ui-selcard-body">
        <span className="ui-selcard-name">{label}</span>
        {meta ? <span className="ui-selcard-meta">{meta}</span> : null}
        {badges ? <span className="ui-selcard-badges">{badges}</span> : null}
        {reason ? (
          <span className="ui-selcard-reason">
            {reasonIcon ?? Icon.Lock(14)}
            {reason}
          </span>
        ) : null}
      </span>
    </label>
  );
}

export interface SelectableCardGroupProps {
  /** visible name of the group (the fieldset legend) */
  legend: ReactNode;
  children: ReactNode;
  className?: string;
}

const GRID: CSSProperties = {
  display: "grid",
  gap: "var(--space-sm)",
  marginTop: "var(--space-sm)",
  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
};

/** Fieldset with a legend around selectable cards. */
export function SelectableCardGroup({
  legend,
  children,
  className,
}: Readonly<SelectableCardGroupProps>) {
  return (
    <fieldset className={cx("ui-radiogroup", className)}>
      <legend>{legend}</legend>
      <div style={GRID}>{children}</div>
    </fieldset>
  );
}

export interface ActionCardProps {
  /** short name: the accessible name of the button */
  label: string;
  /** longer description; it describes the button (aria-describedby), and is the visible reason when disabled */
  description: ReactNode;
  /**
   * The card was activated. Return a Promise for an automatic busy state until it settles
   * (not while busy or disabled).
   */
  onAction?: () => void | Promise<unknown>;
  /** shows the busy state and ignores clicks */
  busy?: boolean;
  /** not available: dashed look, stays focusable, the description says why */
  disabled?: boolean;
  /** the currently chosen card: ring, tint, aria-current and a check */
  current?: boolean;
  /** replaces the trailing icon (chevron; a check when current; a lock when disabled) */
  icon?: ReactNode;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}

/** A card with ONE action: a short-named button stretched over the card, the description as its description. */
export function ActionCard({
  label,
  description,
  onAction,
  busy = false,
  disabled = false,
  current = false,
  icon,
  className,
  ref,
}: Readonly<ActionCardProps>) {
  const [pending, setPending] = useState(false);
  const mountedRef = useMounted();
  const descId = useId();
  const isBusy = busy || pending;

  const activate = () => {
    if (isBusy || disabled) return;
    const result = onAction?.();
    if (isThenable(result)) {
      setPending(true);
      const done = () => {
        if (mountedRef.current) setPending(false);
      };
      Promise.resolve(result).then(done, done);
    }
  };

  const trailing =
    icon ?? (disabled ? Icon.Lock(20) : current ? Icon.Check(22) : Icon.ChevronRight(24));
  return (
    <div
      ref={ref}
      className={cx("ui-actcard", className)}
      aria-busy={isBusy ? true : undefined}
      data-current={current ? "" : undefined}
    >
      <button
        type="button"
        className="ui-actcard-btn"
        aria-describedby={descId}
        aria-disabled={disabled ? true : undefined}
        aria-current={current ? "true" : undefined}
        onClick={activate}
      >
        {label}
      </button>
      <p className="ui-actcard-desc" id={descId}>
        {disabled ? Icon.Lock(14) : null}
        {description}
      </p>
      <span className="ui-actcard-chevron">{trailing}</span>
    </div>
  );
}
