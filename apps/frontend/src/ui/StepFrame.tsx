import { useEffect, useId, useRef, type ReactNode, type Ref, type HTMLAttributes } from "react";
import { Icon } from "./Icon";
import { GatedButton } from "./GatedButton";
import { cx } from "./cx";

export interface StepFrameProps extends Omit<HTMLAttributes<HTMLElement>, "title" | "children"> {
  /** step plaque, for example "Step 3 of 8" */
  badge?: ReactNode;
  /** the step heading; it takes the focus when focusOnMount is set */
  title: ReactNode;
  description?: ReactNode;
  /** notice slot between header and body (usually an Alert) */
  notice?: ReactNode;
  /** the step content */
  children?: ReactNode;
  /** visible line above the buttons that says why Next is blocked, or that it is ready */
  reason?: ReactNode;
  /** reason switches to the ready look (check icon); the height stays the same */
  ready?: boolean;
  /** secondary button slot, usually a Button (back) */
  back?: ReactNode;
  /** tertiary button slot, usually a ghost Button (skip) */
  skip?: ReactNode;
  /** label of the primary button; without it no primary button is rendered */
  nextLabel?: ReactNode;
  /** decorative icon after the label, for example Icon.ArrowRight(20) */
  nextIcon?: ReactNode;
  /** blocked: aria-disabled + aria-describedby the reason, clicks do nothing */
  blocked?: boolean;
  /** busy: spinner and busyLabel in the primary button, clicks do nothing */
  busy?: boolean;
  busyLabel?: ReactNode;
  onNext?: () => void;
  /** called when the blocked primary button is clicked (to announce the reason) */
  onBlockedClick?: () => void;
  /** move the focus to the title when the frame mounts (new step) */
  focusOnMount?: boolean;
  /** no sticky action bar: for cards and demos */
  inline?: boolean;
  ref?: Ref<HTMLElement>;
}

/** Frame for exactly one step: badge, focus-target heading, description, notice, body and an action bar with one primary action. */
export function StepFrame({
  badge,
  title,
  description,
  notice,
  children,
  reason,
  ready = false,
  back,
  skip,
  nextLabel,
  nextIcon,
  blocked = false,
  busy = false,
  busyLabel,
  onNext,
  onBlockedClick,
  focusOnMount = false,
  inline = false,
  className,
  ...rest
}: Readonly<StepFrameProps>) {
  const titleId = useId();
  const reasonId = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusOnMount) titleRef.current?.focus();
  }, [focusOnMount]);
  const hasReason = reason != null && reason !== false;
  const hasActions = hasReason || back || skip || nextLabel != null;
  return (
    <section
      {...rest}
      className={cx("ui-stepframe", inline && "ui-stepframe--inline", className)}
      aria-labelledby={titleId}
    >
      <header className="ui-stepframe-head">
        {badge != null ? <span className="ui-stepframe-badge">{badge}</span> : null}
        <h2 className="ui-stepframe-title" id={titleId} tabIndex={-1} ref={titleRef}>
          {title}
        </h2>
        {description != null ? <p className="ui-stepframe-desc">{description}</p> : null}
      </header>
      {notice ? <div className="ui-stepframe-notice">{notice}</div> : null}
      {children != null ? <div className="ui-stepframe-body">{children}</div> : null}
      {hasActions ? (
        <footer className="ui-stepframe-actions">
          {hasReason ? (
            <p
              className={cx("ui-stepframe-reason", ready && "ui-stepframe-reason--ready")}
              id={reasonId}
            >
              <span className="ui-stepframe-reason-icon" aria-hidden="true">
                {ready ? Icon.CircleCheck(16) : Icon.Info(16)}
              </span>
              <span>{reason}</span>
            </p>
          ) : null}
          <div className="ui-stepframe-buttons">
            {back}
            {skip}
            {nextLabel != null ? (
              <GatedButton
                size="lg"
                blocked={blocked}
                busy={busy}
                aria-describedby={hasReason ? reasonId : undefined}
                onClick={onNext}
                onBlockedClick={onBlockedClick}
              >
                {busy && busyLabel != null ? busyLabel : nextLabel}
                {busy ? null : nextIcon}
              </GatedButton>
            ) : null}
          </div>
        </footer>
      ) : null}
    </section>
  );
}
