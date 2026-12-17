/**
 * A finished step's action as a deliberate second choice: the button sits in a quiet panel with the cost of
 * repeating right under it. Before the step is finished the button stays as it is (the one primary).
 */
import type { ReactNode } from "react";
import "./wizard-base.css";

export default function RepeatPanel({
  finished,
  cost,
  children,
}: Readonly<{ finished: boolean; cost?: string; children: ReactNode }>) {
  if (!finished) return children;
  return (
    <div className="wz-repeat">
      {children}
      {cost && <p className="wz-repeat-cost">{cost}</p>}
    </div>
  );
}
