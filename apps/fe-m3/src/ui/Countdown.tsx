import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
  type Ref,
} from "react";
import { Button } from "./Button";
import { GatedButton } from "./GatedButton";
import { Icon } from "./Icon";
import { ProgressBar } from "./ProgressBar";
import { Spinner } from "./Spinner";
import { cx } from "./cx";
import { formatClock } from "./wizard-shared";

export type CountdownState = "running" | "paused" | "checking" | "timeout" | "done";

export interface CountdownStateText {
  title: ReactNode;
  description?: ReactNode;
  /** replaces the default icon of this state */
  icon?: ReactNode;
}

export interface CountdownLabels {
  pause: string;
  resume: string;
  /** "check now"; the check button only exists when onCheck is given */
  check: string;
  /** text of the check button while checking */
  checking: string;
  retry: string;
  /** manual override after a timeout ("device is back, continue"); only shown when onOverride is given */
  override?: string;
}

export interface CountdownAnnouncements {
  /** spoken every 15 s and at 10 s, for example "12 seconds left" */
  remaining: (seconds: number) => string;
  paused?: (seconds: number) => string;
  resumed?: (seconds: number) => string;
  checking?: string;
  /** a check finished without success */
  notReady?: string;
  timeout?: string;
  done?: string;
}

export interface CountdownProps extends Omit<HTMLAttributes<HTMLDivElement>, "children" | "title"> {
  /** total wait in seconds */
  seconds: number;
  /** title and description while running */
  title: ReactNode;
  description?: ReactNode;
  /** icon while running; defaults to an hourglass */
  icon?: ReactNode;
  /** texts for the other states; each state always names itself in its title */
  texts?: Partial<Record<Exclude<CountdownState, "running">, CountdownStateText>>;
  labels: CountdownLabels;
  announcements: CountdownAnnouncements;
  /** accessible name of the bar */
  barLabel: string;
  /** spoken bar value, for example "12 seconds left" */
  barValueText?: (remainingSeconds: number) => string;
  /** controlled state; leave out for uncontrolled (defaultState) */
  state?: CountdownState;
  defaultState?: CountdownState;
  onStateChange?: (state: CountdownState) => void;
  /** what happens when the time is up; default "done" */
  expireTo?: "done" | "timeout";
  /** hide the pause button */
  noPause?: boolean;
  /** called once per second with the remaining seconds (not while the page is hidden) */
  onTick?: (remainingSeconds: number) => void;
  onTimeout?: () => void;
  onDone?: () => void;
  /** check now; also called every pollSeconds while running. Return true (or resolve true) when the thing is ready. */
  onCheck?: () => boolean | void | Promise<boolean | void>;
  /** automatic check interval in seconds while running (needs onCheck) */
  pollSeconds?: number;
  onRetry?: () => void;
  /** manual confirmation after a timeout */
  onOverride?: () => void;
  ref?: Ref<HTMLDivElement>;
}

const ICON: Record<Exclude<CountdownState, "running">, () => ReactNode> = {
  paused: () => Icon.Pause(22),
  checking: () => <Spinner size="md" />,
  timeout: () => Icon.Alert(22),
  done: () => Icon.CircleCheck(22),
};

/**
 * Timestamp-based wait with determinate bar. The visible clock ticks each second (timer role, not live); the polite status line
 * speaks every 15 s and at 10 s. Time is computed from Date.now(), so throttled or hidden tabs never drift.
 */
export function Countdown({
  seconds,
  title,
  description,
  icon,
  texts,
  labels,
  announcements,
  barLabel,
  barValueText,
  state: stateProp,
  defaultState = "running",
  onStateChange,
  expireTo = "done",
  noPause = false,
  onTick,
  onTimeout,
  onDone,
  onCheck,
  pollSeconds,
  onRetry,
  onOverride,
  className,
  ...rest
}: Readonly<CountdownProps>) {
  const titleId = useId();
  const [innerState, setInnerState] = useState<CountdownState>(defaultState);
  const controlled = stateProp !== undefined;
  const mode = controlled ? stateProp : innerState;
  const [left, setLeft] = useState(seconds);
  const [live, setLive] = useState("");

  // refs for the interval callback (always the latest values)
  const latestRef = useRef({
    mode,
    seconds,
    announcements,
    onTick,
    onTimeout,
    onDone,
    onCheck,
    pollSeconds,
    expireTo,
    onStateChange,
    controlled,
  });
  useLayoutEffect(() => {
    latestRef.current = {
      mode,
      seconds,
      announcements,
      onTick,
      onTimeout,
      onDone,
      onCheck,
      pollSeconds,
      expireTo,
      onStateChange,
      controlled,
    };
  });
  const endRef = useRef(0);
  const pausedLeftRef = useRef(seconds);
  const lastSecRef = useRef<number | null>(null);
  const prevModeRef = useRef<CountdownState | null>(null);
  const pollingRef = useRef(false);
  const checkingTokenRef = useRef(0);

  const changeState = useCallback((next: CountdownState) => {
    const l = latestRef.current;
    l.mode = next; // the interval must see the change before the next render
    if (!l.controlled) setInnerState(next);
    l.onStateChange?.(next);
  }, []);

  const finishDone = useCallback(() => {
    const l = latestRef.current;
    changeState("done");
    l.onDone?.();
  }, [changeState]);

  const say = (text: string | undefined) => {
    if (text) setLive(text);
  };

  // state transitions (also when the parent drives the state)
  useLayoutEffect(() => {
    const prev = prevModeRef.current;
    prevModeRef.current = mode;
    const a = latestRef.current.announcements;
    if (prev === null) {
      endRef.current = Date.now() + latestRef.current.seconds * 1000;
      pausedLeftRef.current = latestRef.current.seconds;
      return;
    }
    if (prev === mode) return;
    if (mode === "paused") {
      pausedLeftRef.current = Math.max(0, Math.ceil((endRef.current - Date.now()) / 1000));
      setLeft(pausedLeftRef.current);
      say(a.paused?.(pausedLeftRef.current));
    } else if (mode === "running") {
      if (prev === "paused") {
        endRef.current = Date.now() + pausedLeftRef.current * 1000;
        say(a.resumed?.(pausedLeftRef.current));
      } else if (prev === "timeout" || prev === "done") {
        endRef.current = Date.now() + latestRef.current.seconds * 1000;
        lastSecRef.current = null;
        setLeft(latestRef.current.seconds);
      }
    } else if (mode === "checking") {
      if (prev === "paused") endRef.current = Date.now() + pausedLeftRef.current * 1000;
      say(a.checking);
    } else if (mode === "timeout") {
      say(a.timeout);
    } else if (mode === "done") {
      say(a.done);
    }
  }, [mode]);

  // the one interval: reads the clock, never counts ticks
  useEffect(() => {
    const tick = () => {
      const l = latestRef.current;
      if (typeof document !== "undefined" && document.hidden && l.mode === "running") return;
      if (l.mode !== "running" && l.mode !== "checking") return;
      const now = Math.max(0, Math.ceil((endRef.current - Date.now()) / 1000));
      if (now !== lastSecRef.current) {
        lastSecRef.current = now;
        setLeft(now);
        l.onTick?.(now);
        const elapsed = l.seconds - now;
        if (now > 0 && ((now % 15 === 0 && elapsed > 0) || now === 10)) {
          setLive(l.announcements.remaining(now));
        }
        if (
          l.mode === "running" &&
          l.pollSeconds &&
          l.onCheck &&
          elapsed > 0 &&
          elapsed % l.pollSeconds === 0 &&
          !pollingRef.current
        ) {
          pollingRef.current = true;
          Promise.resolve(l.onCheck())
            .then((ok) => {
              if (ok === true && latestRef.current.mode === "running") finishDone();
            })
            .catch(() => undefined)
            .finally(() => {
              pollingRef.current = false;
            });
        }
      }
      if (now === 0 && l.mode === "running") {
        changeState(l.expireTo);
        if (l.expireTo === "timeout") l.onTimeout?.();
        else l.onDone?.();
      }
    };
    const id = setInterval(tick, 250);
    const onVisible = () => {
      if (!document.hidden) tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    tick();
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [changeState, finishDone]);

  const toggle = () => {
    if (mode === "paused") changeState("running");
    else if (mode === "running") changeState("paused");
  };

  const check = () => {
    if (!onCheck || (mode !== "running" && mode !== "paused")) return;
    const was = mode;
    const token = ++checkingTokenRef.current;
    changeState("checking");
    Promise.resolve(onCheck())
      .catch(() => false)
      .then((ok) => {
        if (token !== checkingTokenRef.current || latestRef.current.mode !== "checking") return;
        if (ok === true) {
          finishDone();
          return;
        }
        say(latestRef.current.announcements.notReady);
        changeState(was);
      });
  };

  const retry = () => {
    changeState("running");
    onRetry?.();
  };

  const override = () => {
    changeState("done");
    onOverride?.();
    onDone?.();
  };

  const stateText = mode === "running" ? undefined : texts?.[mode];
  const shownTitle = stateText?.title ?? title;
  const shownDesc = mode === "running" ? description : (stateText?.description ?? undefined);
  const shownIcon =
    mode === "running" ? (icon ?? Icon.Hourglass(22)) : (stateText?.icon ?? ICON[mode]());
  const percent = seconds > 0 ? Math.round(((seconds - left) / seconds) * 100) : 100;

  return (
    <div
      {...rest}
      role="group"
      aria-labelledby={titleId}
      className={cx("ui-countdown", mode !== "running" && `ui-countdown--${mode}`, className)}
    >
      <div className="ui-countdown-head">
        <span className="ui-countdown-icon" aria-hidden="true">
          {shownIcon}
        </span>
        <div className="ui-countdown-text">
          <p className="ui-countdown-title" id={titleId}>
            {shownTitle}
          </p>
          {shownDesc != null ? <p className="ui-countdown-desc">{shownDesc}</p> : null}
        </div>
        <span className="ui-countdown-time" role="timer" aria-live="off">
          {formatClock(left)}
        </span>
      </div>
      <ProgressBar label={barLabel} value={percent} valueText={barValueText?.(left)} />
      {mode !== "done" ? (
        <div className="ui-countdown-actions">
          {mode !== "timeout" ? (
            <>
              {noPause ? null : (
                <Button variant="secondary" disabled={mode === "checking"} onClick={toggle}>
                  {mode === "paused" ? Icon.Play(18) : Icon.Pause(18)}
                  <span>{mode === "paused" ? labels.resume : labels.pause}</span>
                </Button>
              )}
              {onCheck ? (
                <GatedButton variant="outline" busy={mode === "checking"} onClick={check}>
                  {mode === "checking" ? labels.checking : labels.check}
                </GatedButton>
              ) : null}
            </>
          ) : (
            <>
              <Button variant="secondary" onClick={retry}>
                {Icon.RefreshCw(18)}
                {labels.retry}
              </Button>
              {onOverride && labels.override ? (
                <Button variant="primary" onClick={override}>
                  {labels.override}
                </Button>
              ) : null}
            </>
          )}
        </div>
      ) : null}
      <p className="visually-hidden" role="status" aria-live="polite">
        {live}
      </p>
    </div>
  );
}
