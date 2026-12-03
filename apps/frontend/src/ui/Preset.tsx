import { useEffect, useState, type ReactNode, type Ref } from "react";
import { Avatar } from "./Avatar";
import { cx } from "./cx";
import { Icon } from "./Icon";
import { isThenable, useMounted } from "./player-utils";
import { PlayerIcon } from "./player-icons";
import { TruncatedText } from "./TruncatedText";

export type PresetState =
  | "idle"
  | "playing"
  | "paused"
  | "starting"
  | "failed"
  | "empty"
  | "disabled";

export interface PresetTileProps {
  /** slot number shown on the tile */
  number: number | string;
  /** station name; omit for an empty slot */
  name?: string;
  /** logo URL; without it the logo is the initials of the name */
  logoSrc?: string;
  /** state of the tile; the frame, icon and text change, never the size */
  state?: PresetState;
  /** visible state text, part of the accessible name ("Playing", "Starting ..."). Empty for idle and empty. */
  stateText?: ReactNode;
  /** override of the default state icon (playing: volume, paused: pause, failed: x, disabled: lock) */
  stateIcon?: ReactNode;
  /** text of an empty slot ("Assign preset 5") */
  emptyText?: ReactNode;
  /** accessible name of the change button; without it no change button renders */
  editLabel?: string;
  /**
   * The tile was pressed (not while starting or disabled). Return a Promise to show `starting`
   * automatically until it settles; a rejection shows `failed`.
   */
  onSelect?: () => void | Promise<unknown>;
  /** the change button was pressed (stays available when the tile is disabled) */
  onEdit?: () => void;
  className?: string;
  ref?: Ref<HTMLLIElement>;
}

const STATE_ICON: Partial<Record<PresetState, () => ReactNode>> = {
  playing: () => PlayerIcon.Volume(16),
  paused: () => Icon.Pause(16),
  failed: () => Icon.CircleX(16),
  disabled: () => Icon.Lock(16),
};

/** One preset key (an `li`). The name, number and state text are the accessible name of the main button. */
export function PresetTile({
  number,
  name,
  logoSrc,
  state = "idle",
  stateText,
  stateIcon,
  emptyText,
  editLabel,
  onSelect,
  onEdit,
  className,
  ref,
}: Readonly<PresetTileProps>) {
  const [override, setOverride] = useState<PresetState | null>(null);
  const mountedRef = useMounted();
  useEffect(() => setOverride(null), [state]);
  const shown = override ?? state;
  const empty = shown === "empty";

  const press = () => {
    if (shown === "starting" || shown === "disabled") return;
    const result = onSelect?.();
    if (isThenable(result)) {
      setOverride("starting");
      Promise.resolve(result).then(
        () => mountedRef.current && setOverride(null),
        () => mountedRef.current && setOverride("failed")
      );
    }
  };

  const icon = stateIcon ?? STATE_ICON[shown]?.();
  return (
    <li className={cx("ui-preset", className)} data-state={shown} ref={ref}>
      <button
        type="button"
        className="ui-preset-main"
        title={name}
        aria-pressed={empty || shown === "disabled" ? undefined : shown === "playing"}
        aria-busy={shown === "starting" ? true : undefined}
        aria-disabled={shown === "disabled" ? true : undefined}
        onClick={press}
      >
        <span className="ui-preset-num" aria-hidden="true">
          {number}
        </span>
        {!empty && name ? (
          <Avatar size={40} name={name} src={logoSrc} className="ui-preset-logo" />
        ) : null}
        <span className="ui-preset-body">
          {empty || !name ? (
            <span className="ui-preset-name">
              {Icon.Plus(18)}
              <span>{emptyText}</span>
            </span>
          ) : (
            <TruncatedText bare className="ui-preset-name">
              {name}
            </TruncatedText>
          )}
          <span className="ui-preset-state">
            <span className="ui-preset-state-icon">{icon}</span>
            <span className="ui-preset-state-text">{stateText}</span>
          </span>
        </span>
      </button>
      {editLabel && !empty ? (
        <button type="button" className="ui-preset-edit" aria-label={editLabel} onClick={onEdit}>
          {Icon.Pencil(20)}
        </button>
      ) : null}
    </li>
  );
}

export interface PresetListProps {
  /** accessible name of the list */
  label: string;
  /** 2 columns from 480 px, 3 from 1024 px */
  grid?: boolean;
  /** polite announcement of the last change ("SWR3 is playing"); renders a visually hidden status */
  status?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** The list of preset tiles, one `PresetTile` per child. */
export function PresetList({
  label,
  grid = false,
  status,
  children,
  className,
}: Readonly<PresetListProps>) {
  return (
    <>
      <ul className={cx("ui-presets", grid && "ui-presets--grid", className)} aria-label={label}>
        {children}
      </ul>
      {status !== undefined ? (
        <p className="visually-hidden" role="status">
          {status}
        </p>
      ) : null}
    </>
  );
}
