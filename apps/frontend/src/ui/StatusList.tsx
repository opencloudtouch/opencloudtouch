import { useEffect, useRef, useState, type HTMLAttributes, type ReactNode, type Ref } from "react";
import { Icon } from "./Icon";
import { Spinner } from "./Spinner";
import { cx } from "./cx";

export type StatusItemState = "pending" | "running" | "done" | "skipped" | "failed";

export interface StatusListItem {
  id: string;
  label: string;
  status: StatusItemState;
  /** line below the label (result, what is happening) */
  message?: ReactNode;
  /** technical detail (command output); a focusable scroll box */
  detail?: ReactNode;
  /** duration text, for example "1.2 s" */
  duration?: ReactNode;
}

export interface StatusListProps extends Omit<HTMLAttributes<HTMLOListElement>, "children"> {
  items: StatusListItem[];
  /** visible state word per status ("Waiting", "Running", ...): the state is never only an icon */
  stateLabels: Record<StatusItemState, string>;
  /** announce status changes of rows politely, as "label: state word" (default true) */
  announce?: boolean;
  ref?: Ref<HTMLOListElement>;
}

const ICON: Record<StatusItemState, () => ReactNode> = {
  pending: () => <span className="ui-statuslist-ring" />,
  running: () => <Spinner size="md" />,
  done: () => Icon.CircleCheck(22),
  skipped: () => Icon.SkipForward(20),
  failed: () => Icon.CircleX(22),
};

/** Sequence of process steps with icon, state word, message, detail and duration. Name it with aria-label. */
export function StatusList({
  items,
  stateLabels,
  announce = true,
  className,
  ...rest
}: Readonly<StatusListProps>) {
  const [live, setLive] = useState("");
  const previousRef = useRef<Map<string, StatusItemState> | null>(null);
  useEffect(() => {
    const prev = previousRef.current;
    previousRef.current = new Map(items.map((i) => [i.id, i.status]));
    if (!announce || !prev) return;
    // the last row that changed is spoken; a batch of changes is read in order
    const changed = items.filter(
      (i) => prev.get(i.id) !== undefined && prev.get(i.id) !== i.status
    );
    if (changed.length > 0) {
      setLive(changed.map((i) => `${i.label}: ${stateLabels[i.status]}`).join(". "));
    }
  }, [items, stateLabels, announce]);

  return (
    <>
      <ol {...rest} className={cx("ui-statuslist", className)} role="list">
        {items.map((item) => (
          <li
            key={item.id}
            className={cx("ui-statuslist-item", `ui-statuslist-item--${item.status}`)}
            aria-current={item.status === "running" ? "step" : undefined}
          >
            <span className="ui-statuslist-icon" aria-hidden="true">
              {ICON[item.status]()}
            </span>
            <div className="ui-statuslist-main">
              <span className="ui-statuslist-label">{item.label}</span>
              {item.message != null ? (
                <span className="ui-statuslist-msg">{item.message}</span>
              ) : null}
              {item.detail != null ? (
                <code className="ui-statuslist-detail" tabIndex={0}>
                  {item.detail}
                </code>
              ) : null}
            </div>
            <div className="ui-statuslist-meta">
              <span className="ui-statuslist-state">{stateLabels[item.status]}</span>
              {item.duration != null ? (
                <span className="ui-statuslist-time">{item.duration}</span>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
      {announce ? (
        <p className="visually-hidden" role="status">
          {live}
        </p>
      ) : null}
    </>
  );
}
