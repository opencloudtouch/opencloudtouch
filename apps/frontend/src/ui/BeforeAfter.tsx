import type { HTMLAttributes, ReactNode, Ref } from "react";
import { Icon } from "./Icon";
import { cx } from "./cx";

export interface BeforeAfterProps extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
  before: ReactNode;
  after: ReactNode;
  /** visible side labels, for example "Before" and "After" (the meaning travels with text and icon, not colour) */
  beforeLabel: ReactNode;
  afterLabel: ReactNode;
  ref?: Ref<HTMLDivElement>;
}

/** Preview of a change: old value left, new value right (stacked on phones). Name the group with aria-label or aria-labelledby. */
export function BeforeAfter({
  before,
  after,
  beforeLabel,
  afterLabel,
  className,
  ...rest
}: Readonly<BeforeAfterProps>) {
  return (
    <div {...rest} className={cx("ui-beforeafter", className)} role="group">
      <div className="ui-beforeafter-side ui-beforeafter-side--from">
        <p className="ui-beforeafter-label">
          {Icon.Minus(16)}
          {beforeLabel}
        </p>
        <code className="ui-beforeafter-value" tabIndex={0}>
          {before}
        </code>
      </div>
      <span className="ui-beforeafter-arrow" aria-hidden="true">
        {Icon.ArrowRight(22)}
      </span>
      <div className="ui-beforeafter-side ui-beforeafter-side--to">
        <p className="ui-beforeafter-label">
          {Icon.Plus(16)}
          {afterLabel}
        </p>
        <code className="ui-beforeafter-value" tabIndex={0}>
          {after}
        </code>
      </div>
    </div>
  );
}
