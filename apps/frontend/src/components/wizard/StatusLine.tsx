/**
 * One line of a step that works through several phases: finished ones get a check, the running one the single
 * spinner (bold), the ones to come a clock. State is the icon and the words, never colour alone.
 */
import type { ReactNode } from "react";
import { Icon } from "./Icon";
import "./wizard-base.css";

export type LineState = "done" | "run" | "later";

export default function StatusLine({
  state,
  children,
}: Readonly<{ state: LineState; children: ReactNode }>) {
  let icon: ReactNode;
  if (state === "done") icon = Icon.Check(18);
  else if (state === "run") icon = <span className="wz-spinner" />;
  else icon = Icon.Clock(18);
  return (
    <li className={`wz-line wz-line--${state}`}>
      <span className="wz-line-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="wz-line-text">{children}</span>
    </li>
  );
}
