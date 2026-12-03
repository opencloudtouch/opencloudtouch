import type { ReactNode } from "react";
import { Avatar, type AvatarProps } from "./Avatar";
import { cx } from "./cx";
import { Icon } from "./Icon";
import { PlayerIcon } from "./player-icons";
import { TruncatedText } from "./TruncatedText";

export type NowPlayingState =
  | "playing"
  | "paused"
  | "buffering"
  | "standby"
  | "none"
  | "aux"
  | "bluetooth";

export interface NowPlayingProps {
  state: NowPlayingState;
  /** one row with a small art tile, for multiroom cards */
  compact?: boolean;
  /** source tile in the head (radio, bluetooth ...); `label` is its accessible name */
  source?: { icon: ReactNode; label: string };
  /** station or source line next to the source tile */
  station?: string;
  /** cover or logo; rendered as `<Avatar size="cover">` (compact: a 32 px tile) */
  art?: Omit<AvatarProps, "size" | "className">;
  /** dashed silhouette instead of the art (standby, nothing selected) */
  empty?: { icon: ReactNode; title: ReactNode; text?: ReactNode };
  title?: string;
  artist?: string;
  /** compact standby line instead of title and artist */
  line?: ReactNode;
  /** visible state text ("Playing", "Paused" ...). Required for the state line to show. */
  stateText?: ReactNode;
  /** override of the default state icon */
  stateIcon?: ReactNode;
  /** announce state changes (role=status) */
  announce?: boolean;
  /** give the title a marquee with a pause button (accessible name of that button) */
  pauseLabel?: string;
  className?: string;
}

const STATE_ICON: Record<NowPlayingState, () => ReactNode> = {
  playing: () => PlayerIcon.Volume(16),
  aux: () => PlayerIcon.Volume(16),
  bluetooth: () => PlayerIcon.Volume(16),
  paused: () => Icon.Pause(16),
  buffering: () => Icon.RefreshCw(16),
  standby: () => PlayerIcon.Moon(16),
  none: () => Icon.Info(16),
};

/** What is playing now: source, cover, title, artist and a state line. Every state has the same silhouette. */
export function NowPlaying({
  state,
  compact = false,
  source,
  station,
  art,
  empty,
  title,
  artist,
  line,
  stateText,
  stateIcon,
  announce = false,
  pauseLabel,
  className,
}: Readonly<NowPlayingProps>) {
  const meta = (
    <div className="ui-np-meta">
      <span className="ui-np-title">
        {title ? (
          pauseLabel ? (
            <TruncatedText mode="marquee" pauseLabel={pauseLabel}>
              {title}
            </TruncatedText>
          ) : (
            <TruncatedText bare>{title}</TruncatedText>
          )
        ) : null}
      </span>
      {!compact || artist ? (
        <span className="ui-np-artist">
          {artist ? <TruncatedText bare>{artist}</TruncatedText> : null}
        </span>
      ) : null}
      {compact && line ? <span className="ui-np-line">{line}</span> : null}
    </div>
  );

  if (compact) {
    return (
      <div className={cx("ui-np", "ui-np--compact", className)} data-state={state}>
        {art ? <Avatar {...art} size={32} /> : null}
        {meta}
      </div>
    );
  }

  return (
    <div className={cx("ui-np", className)} data-state={state}>
      <div className="ui-np-head">
        {source ? <Avatar size={32} icon={source.icon} label={source.label} /> : null}
        <span className="ui-np-station">
          {station ? <TruncatedText bare>{station}</TruncatedText> : null}
        </span>
      </div>
      {empty ? (
        <div className="ui-np-empty">
          {empty.icon}
          <strong>{empty.title}</strong>
          {empty.text ? <small>{empty.text}</small> : null}
        </div>
      ) : art ? (
        <Avatar {...art} size="cover" className="ui-np-art" />
      ) : null}
      {meta}
      {stateText !== undefined && stateText !== null ? (
        <p className="ui-np-state" role={announce ? "status" : undefined}>
          {stateIcon ?? STATE_ICON[state]()}
          <span>{stateText}</span>
        </p>
      ) : null}
    </div>
  );
}
