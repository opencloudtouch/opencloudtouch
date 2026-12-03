import type { HTMLAttributes, ReactNode, Ref } from "react";
import { cx } from "./cx";

export type DiffLineType = "add" | "remove" | "context";

export interface DiffLine {
  type: DiffLineType;
  text: string;
}

export interface DiffViewProps extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
  lines: DiffLine[];
  /** text above the box, for example "3 lines added, 1 removed" */
  summary?: ReactNode;
  /** accessible name of the scroll region (required: there is no default text) */
  regionLabel: string;
  ref?: Ref<HTMLDivElement>;
}

const MARK: Record<DiffLineType, string> = { add: "+", remove: "-", context: " " };

/** Changed lines of a file. Added and removed lines carry a + or - marker, never colour alone. The box scrolls and takes focus. */
export function DiffView({
  lines,
  summary,
  regionLabel,
  className,
  ...rest
}: Readonly<DiffViewProps>) {
  return (
    <div {...rest} className={cx("ui-diff", className)}>
      {summary != null ? <p className="ui-diff-summary">{summary}</p> : null}
      <pre className="ui-diff-pre" tabIndex={0} role="region" aria-label={regionLabel}>
        <code>
          {lines.map((line, i) => {
            const inner = (
              <>
                <span className="ui-diff-mark" aria-hidden="true">
                  {MARK[line.type]}
                </span>
                {line.text}
              </>
            );
            if (line.type === "add") {
              return (
                <ins className="ui-diff-line ui-diff-line--add" key={i}>
                  {inner}
                </ins>
              );
            }
            if (line.type === "remove") {
              return (
                <del className="ui-diff-line ui-diff-line--remove" key={i}>
                  {inner}
                </del>
              );
            }
            return (
              <span className="ui-diff-line" key={i}>
                {inner}
              </span>
            );
          })}
        </code>
      </pre>
    </div>
  );
}
