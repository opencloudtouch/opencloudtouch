import { useState, type ButtonHTMLAttributes, type ReactNode, type Ref } from "react";
import { cx } from "./cx";
import { isThenable, useMounted } from "./player-utils";

export interface IconToggleProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "aria-pressed" | "onClick" | "children"
> {
  /** current state (aria-pressed) */
  pressed: boolean;
  /**
   * Called with the requested state. Return a Promise to get an automatic busy state until it settles;
   * a rejected Promise leaves `pressed` as the parent has it.
   */
  onPressedChange?: (next: boolean) => void | Promise<unknown>;
  /** icon shown while off (and while on when `iconOn` is missing) */
  iconOff: ReactNode;
  /** icon shown while on */
  iconOn?: ReactNode;
  /** visible text per state: turns the toggle into a pill. Give both. The accessible name stays static (aria-label or this text). */
  textOff?: ReactNode;
  textOn?: ReactNode;
  /** green when on (power) instead of the neutral look (mute) */
  success?: boolean;
  /** check mark in the corner while on */
  mark?: boolean;
  /** shows the spinner and ignores clicks */
  busy?: boolean;
  /** not available now: dashed look, stays focusable and announces nothing on click; give the reason via aria-describedby */
  disabled?: boolean;
  /** native disabled (leaves the tab order) */
  nativeDisabled?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

/** One button for on/off (power, mute). The name stays the same; the state is aria-pressed plus icon, ring and optional text. */
export function IconToggle({
  pressed,
  onPressedChange,
  iconOff,
  iconOn,
  textOff,
  textOn,
  success = false,
  mark = false,
  busy = false,
  disabled = false,
  nativeDisabled,
  className,
  type = "button",
  ...rest
}: Readonly<IconToggleProps>) {
  const [pending, setPending] = useState(false);
  const mountedRef = useMounted();
  const isBusy = busy || pending;
  const labelled = textOff !== undefined || textOn !== undefined;

  const onClick = () => {
    if (isBusy || disabled || !onPressedChange) return;
    const result = onPressedChange(!pressed);
    if (isThenable(result)) {
      setPending(true);
      const done = () => {
        if (mountedRef.current) setPending(false);
      };
      Promise.resolve(result).then(done, done);
    }
  };

  return (
    <button
      {...rest}
      type={type}
      disabled={nativeDisabled}
      aria-pressed={pressed}
      aria-busy={isBusy ? true : undefined}
      aria-disabled={disabled ? true : undefined}
      onClick={onClick}
      className={cx(
        "ui-itoggle",
        success && "ui-itoggle--success",
        mark && "ui-itoggle--mark",
        labelled && "ui-itoggle--labelled",
        className
      )}
    >
      {labelled ? (
        <>
          {iconOff}
          <span className="ui-itoggle-text--off">{textOff}</span>
          <span className="ui-itoggle-text--on">{textOn}</span>
        </>
      ) : (
        <>
          <span className="ui-itoggle-icon--off">{iconOff}</span>
          <span className="ui-itoggle-icon--on">{iconOn ?? iconOff}</span>
        </>
      )}
    </button>
  );
}
