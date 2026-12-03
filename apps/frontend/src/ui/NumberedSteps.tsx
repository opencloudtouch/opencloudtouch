import type { HTMLAttributes, ReactNode, Ref } from "react";
import { cx } from "./cx";

export interface NumberedStep {
  id?: string;
  title: ReactNode;
  description?: ReactNode;
  /** any content below the description, for example a CopyableCode */
  content?: ReactNode;
}

export interface NumberedStepsProps extends Omit<HTMLAttributes<HTMLOListElement>, "children"> {
  steps: NumberedStep[];
  /** connecting line between the numbers */
  line?: boolean;
  ref?: Ref<HTMLOListElement>;
}

/** Numbered instructions: a real ordered list with a counter. Name it with aria-label. */
export function NumberedSteps({
  steps,
  line = false,
  className,
  ...rest
}: Readonly<NumberedStepsProps>) {
  return (
    <ol {...rest} className={cx("ui-numsteps", line && "ui-numsteps--line", className)} role="list">
      {steps.map((s, i) => (
        <li className="ui-numsteps-item" key={s.id ?? i}>
          <span className="ui-numsteps-title">{s.title}</span>
          {s.description != null ? <span className="ui-numsteps-desc">{s.description}</span> : null}
          {s.content}
        </li>
      ))}
    </ol>
  );
}
