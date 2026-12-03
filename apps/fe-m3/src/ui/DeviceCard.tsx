import { useId, type ElementType, type MouseEvent, type ReactNode, type Ref } from "react";
import { cx } from "./cx";
import { Icon } from "./Icon";
import { IconToggle, type IconToggleProps } from "./IconToggle";
import { TruncatedText } from "./TruncatedText";

export type DeviceState = "online" | "standby" | "offline";

export interface DeviceWhenProps {
  /** shown only while the card is in this state (CSS: `.ui-dev[data-state] [data-when]`); standby content is inert */
  state: DeviceState;
  /** `span` inside the badge row, `div` (default) inside the body */
  as?: "div" | "span";
  children: ReactNode;
}

/** Content that is visible in one device state only. */
export function DeviceWhen({ state, as = "div", children }: Readonly<DeviceWhenProps>) {
  const Tag = as;
  return (
    <Tag data-when={state} inert={state === "standby" ? true : undefined}>
      {children}
    </Tag>
  );
}

export interface DeviceSetupLink {
  /** visible text ("Set up", "Setup needed" ...); the state is never colour only */
  label: ReactNode;
  href: string;
  icon?: ReactNode;
  variant?: "neutral" | "success" | "warning" | "danger" | "info";
  /** setup is running */
  busy?: boolean;
  onClick?: (e: MouseEvent<HTMLAnchorElement>) => void;
}

export interface DeviceCardProps {
  /** device name: the heading of the card (aria-labelledby) */
  name: string;
  /** `full` for the devices page, `list` for a multiroom row */
  variant?: "full" | "list";
  state: DeviceState;
  /** heading level of the name */
  headingLevel?: 2 | 3 | 4;
  model?: string;
  ip?: string;
  /** power toggle in the head (an IconToggle with its own static accessible name) */
  power?: IconToggleProps;
  /** announced politely when the power state changes ("On: Living room") */
  powerAnnouncement?: ReactNode;
  /** tile in the head when there is no power toggle (usually an `Avatar` with a speaker icon) */
  avatar?: ReactNode;
  /** setup status badge as a link to the wizard */
  setup?: DeviceSetupLink;
  /** badges below the head (state, zone, pair); use `DeviceWhen as="span"` for per-state badges */
  badges?: ReactNode;
  /** zone role: sets data-zone */
  zone?: "master" | "member";
  /** stereo pair: sets data-pair */
  pair?: boolean;
  selected?: boolean;
  /** visible text of the "selected" badge (required when `selected`) */
  selectedLabel?: ReactNode;
  blocked?: boolean;
  /** visible reason line (offline, blocked); the icon is info, or a lock when `blocked` */
  reason?: ReactNode;
  /** compact now-playing row */
  nowPlaying?: ReactNode;
  /** slot with a reserved height; use `DeviceWhen` or `bodyByState` for per-state content */
  body?: ReactNode;
  /** state specific body content: only the entry of the current state is rendered */
  bodyByState?: Partial<Record<DeviceState, ReactNode>>;
  actions?: ReactNode;
  foot?: ReactNode;
  className?: string;
  ref?: Ref<HTMLElement>;
}

/** Card for a device or zone: head with power, name, model and ip, badges, and slots for content. */
export function DeviceCard({
  name,
  variant = "list",
  state,
  headingLevel = 3,
  model,
  ip,
  power,
  powerAnnouncement,
  avatar,
  setup,
  badges,
  zone,
  pair = false,
  selected = false,
  selectedLabel,
  blocked = false,
  reason,
  nowPlaying,
  body,
  bodyByState,
  actions,
  foot,
  className,
  ref,
}: Readonly<DeviceCardProps>) {
  const nameId = useId();
  const Heading = `h${headingLevel}` as ElementType;
  const stateBody = bodyByState?.[state];
  const hasBody = body !== undefined || stateBody !== undefined;

  return (
    <article
      ref={ref}
      className={cx(
        "ui-dev",
        variant === "full" ? "ui-dev--full" : "ui-dev--list",
        selected && "ui-dev--selected",
        blocked && "ui-dev--blocked",
        className
      )}
      aria-labelledby={nameId}
      data-state={state}
      data-zone={zone}
      data-pair={pair ? "" : undefined}
    >
      {powerAnnouncement ? (
        <span className="visually-hidden" role="status">
          {powerAnnouncement}
        </span>
      ) : null}
      <div className={cx("ui-dev-head", !power && "ui-dev-head--no-power")}>
        {power ? <IconToggle {...power} className={cx("ui-dev-power", power.className)} /> : avatar}
        <div className="ui-dev-title">
          <Heading className="ui-dev-name" id={nameId}>
            <TruncatedText>{name}</TruncatedText>
          </Heading>
          {model ? <p className="ui-dev-model">{model}</p> : null}
          {ip ? <p className="ui-dev-ip">{ip}</p> : null}
        </div>
        {setup ? (
          <a
            className={cx("ui-badge", `ui-badge--${setup.variant ?? "neutral"}`, "ui-dev-setup")}
            href={setup.href}
            aria-busy={setup.busy ? true : undefined}
            onClick={setup.onClick}
          >
            {setup.icon ? <span className="ui-badge-icon">{setup.icon}</span> : null}
            {setup.label}
          </a>
        ) : null}
      </div>
      {badges || (selected && selectedLabel) ? (
        <div className="ui-dev-badges">
          {badges}
          {selected && selectedLabel ? (
            <span className="ui-badge ui-badge--info ui-dev-selected-flag">
              <span className="ui-badge-icon">{Icon.Check(14)}</span>
              {selectedLabel}
            </span>
          ) : null}
        </div>
      ) : null}
      {reason ? (
        <p className="ui-dev-reason">
          {blocked ? Icon.Lock(14) : Icon.Info(14)}
          {reason}
        </p>
      ) : null}
      {nowPlaying ? <div className="ui-dev-np">{nowPlaying}</div> : null}
      {hasBody ? (
        <div className="ui-dev-body">
          {body}
          {stateBody !== undefined ? <DeviceWhen state={state}>{stateBody}</DeviceWhen> : null}
        </div>
      ) : null}
      {actions ? <div className="ui-dev-actions">{actions}</div> : null}
      {foot ? <div className="ui-dev-foot">{foot}</div> : null}
    </article>
  );
}
