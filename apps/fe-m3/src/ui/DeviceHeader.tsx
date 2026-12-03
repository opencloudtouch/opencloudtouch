import type { HTMLAttributes, ReactNode, Ref } from "react";
import { Icon } from "./Icon";
import { GatedButton } from "./GatedButton";
import { cx } from "./cx";

export type RebootState = "idle" | "busy" | "sent" | "error" | "locked";

export interface DeviceHeaderReboot {
  state: RebootState;
  /** visible button texts per state; locked uses the idle text */
  labels: { idle: string; busy: string; sent: string; error: string };
  onClick: () => void;
  /** visible reason while locked (shown below the button) */
  reason?: ReactNode;
}

export interface DeviceHeaderProps extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
  /** device name: a paragraph, not a heading (the step heading stays the only h2) */
  name: ReactNode;
  model?: ReactNode;
  ip?: ReactNode;
  /** status slot after the IP, usually a small Badge with icon and text */
  status?: ReactNode;
  /** device icon; defaults to the speaker */
  icon?: ReactNode;
  /** the reboot action; without it no button is rendered */
  reboot?: DeviceHeaderReboot;
  /** text for the hidden live region (result of the reboot command); an empty region is always present with reboot */
  announcement?: string;
  ref?: Ref<HTMLDivElement>;
}

/** Header of every wizard step: which device is being worked on, with an optional reboot action and its states. */
export function DeviceHeader({
  name,
  model,
  ip,
  status,
  icon,
  reboot,
  announcement,
  className,
  ...rest
}: Readonly<DeviceHeaderProps>) {
  const state = reboot?.state ?? "idle";
  let buttonIcon: ReactNode = Icon.RefreshCw(18);
  if (state === "sent") buttonIcon = Icon.Check(18);
  else if (state === "error") buttonIcon = Icon.X(18);
  const label = reboot ? reboot.labels[state === "locked" ? "idle" : state] : "";
  return (
    <div {...rest} className={cx("ui-devhead", className)}>
      <span className="ui-devhead-icon" aria-hidden="true">
        {icon ?? Icon.Speaker(22)}
      </span>
      <div className="ui-devhead-main">
        <p className="ui-devhead-name">{name}</p>
        <p className="ui-devhead-meta">
          {model != null ? <span>{model}</span> : null}
          {model != null && ip != null ? <span aria-hidden="true">•</span> : null}
          {ip != null ? <span className="ui-devhead-ip">{ip}</span> : null}
          {status}
        </p>
      </div>
      {reboot ? (
        <div className="ui-devhead-action">
          <GatedButton
            variant="secondary"
            busy={state === "busy"}
            disabled={state === "sent" || state === "locked"}
            onClick={reboot.onClick}
            className={cx(
              "ui-devhead-reboot",
              state === "sent" && "ui-devhead-reboot--sent",
              state === "error" && "ui-devhead-reboot--error"
            )}
          >
            {state === "busy" ? null : buttonIcon}
            <span>{label}</span>
          </GatedButton>
          {state === "locked" && reboot.reason != null ? (
            <p className="ui-devhead-reason">{reboot.reason}</p>
          ) : null}
        </div>
      ) : null}
      {reboot ? (
        <p className="visually-hidden" role="status">
          {announcement}
        </p>
      ) : null}
    </div>
  );
}
