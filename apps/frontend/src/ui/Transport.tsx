import { createContext, use, type ButtonHTMLAttributes, type ReactNode, type Ref } from "react";
import { cx } from "./cx";
import { Icon } from "./Icon";
import { PlayerIcon } from "./player-icons";

type TransportState = "playing" | "paused" | "buffering" | "idle";

interface TransportContextValue {
  small: boolean;
  state?: TransportState;
}

const TransportContext = createContext<TransportContextValue>({ small: false });

export interface TransportBarProps {
  /** accessible name of the group */
  label: string;
  /** small keys (44/56 px) for mini players and dialogs */
  small?: boolean;
  /** playback state; `buffering` makes the play key spin */
  state?: TransportState;
  /** text instead of keys for sources that cannot be controlled (AUX); keeps the reserved row height */
  noControl?: ReactNode;
  children?: ReactNode;
  className?: string;
}

/** Row of transport keys. Always reserves its height so nothing jumps when keys drop out. */
export function TransportBar({
  label,
  small = false,
  state,
  noControl,
  children,
  className,
}: Readonly<TransportBarProps>) {
  const hasNote = noControl !== undefined && noControl !== null && noControl !== false;
  return (
    <TransportContext value={{ small, state }}>
      <div
        className={cx("ui-transport", small && "ui-transport--sm", className)}
        role="group"
        aria-label={label}
        data-state={state}
      >
        {hasNote ? (
          <p className="ui-transport-note">
            {Icon.Info(18)}
            <span>{noControl}</span>
          </p>
        ) : (
          children
        )}
      </div>
    </TransportContext>
  );
}

export interface TransportKeyProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "aria-label" | "children"
> {
  /** previous / play-pause (primary) / next / stop; sets the default icon and the look */
  kind: "prev" | "play" | "next" | "stop";
  /**
   * Accessible name. For the play key give the CURRENT action ("Pause" while playing, "Play" while paused):
   * one button whose name switches, no aria-pressed.
   */
  label: string;
  /** play key only: show the pause icon */
  playing?: boolean;
  /** replaces the default icon */
  icon?: ReactNode;
  /** this key spins and ignores clicks; the other keys stay usable. The play key spins on its own while the bar is buffering. */
  busy?: boolean;
  /** locked (standby, zone member): dashed look, stays focusable */
  disabled?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

/** One key of the transport bar. */
export function TransportKey({
  kind,
  label,
  playing = false,
  icon,
  busy,
  disabled = false,
  onClick,
  className,
  type = "button",
  ...rest
}: Readonly<TransportKeyProps>) {
  const { small, state } = use(TransportContext);
  const isBusy = busy ?? (kind === "play" && state === "buffering");
  const big = kind === "play" ? (small ? 24 : 32) : kind === "stop" ? 20 : small ? 20 : 24;
  const defaults: Record<TransportKeyProps["kind"], ReactNode> = {
    prev: Icon.SkipBack(big),
    play: playing ? Icon.Pause(big) : Icon.Play(big),
    next: Icon.SkipForward(big),
    stop: PlayerIcon.Stop(big),
  };
  return (
    <button
      {...rest}
      type={type}
      aria-label={label}
      aria-busy={isBusy ? true : undefined}
      aria-disabled={disabled ? true : undefined}
      data-tkey={kind}
      onClick={(e) => {
        if (isBusy || disabled) return;
        onClick?.(e);
      }}
      className={cx(
        "ui-transport-key",
        kind === "play" && "ui-transport-key--primary",
        kind === "stop" && "ui-transport-key--stop",
        className
      )}
    >
      {icon ?? defaults[kind]}
    </button>
  );
}
