import { useId, type HTMLAttributes, type ReactNode, type Ref } from "react";
import { Icon } from "./Icon";
import { KeyValueList, type KeyValueItem } from "./KeyValueList";
import { cx } from "./cx";

export type ResultTone = "success" | "warning" | "error" | "info";

export interface ResultCardProps extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  tone: ResultTone;
  title: ReactNode;
  message?: ReactNode;
  /** key-value rows below the head */
  items?: KeyValueItem[];
  /** free content in the body (after the rows) */
  children?: ReactNode;
  /** action buttons */
  actions?: ReactNode;
  /** large variant for the end of a flow */
  hero?: boolean;
  /** heading level of the title; default 3 */
  titleLevel?: 2 | 3 | 4;
  ref?: Ref<HTMLElement>;
}

const ICON: Record<ResultTone, (size: number) => ReactNode> = {
  success: Icon.CircleCheck,
  warning: Icon.Alert,
  error: Icon.CircleX,
  info: Icon.Info,
};

/** Result of a step or a whole flow. Errors are announced at once (role alert), the rest politely (role status). */
export function ResultCard({
  tone,
  title,
  message,
  items,
  children,
  actions,
  hero = false,
  titleLevel = 3,
  className,
  ...rest
}: Readonly<ResultCardProps>) {
  const titleId = useId();
  const Heading = `h${titleLevel}` as const;
  const hasBody = (items && items.length > 0) || children != null;
  return (
    <section
      role={tone === "error" ? "alert" : "status"}
      {...rest}
      aria-labelledby={titleId}
      className={cx("ui-result", `ui-result--${tone}`, hero && "ui-result--hero", className)}
    >
      <div className="ui-result-head">
        <span className="ui-result-icon" aria-hidden="true">
          {ICON[tone](hero ? 40 : 26)}
        </span>
        <div className="ui-result-text">
          <Heading className="ui-result-title" id={titleId}>
            {title}
          </Heading>
          {message != null ? <p className="ui-result-message">{message}</p> : null}
        </div>
      </div>
      {hasBody ? (
        <div className="ui-result-body">
          {items && items.length > 0 ? <KeyValueList items={items} /> : null}
          {children}
        </div>
      ) : null}
      {actions ? <div className="ui-result-actions">{actions}</div> : null}
    </section>
  );
}
