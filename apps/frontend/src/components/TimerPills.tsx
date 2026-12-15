import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Icon } from "./Icon";
import "./TimerPills.css";

export interface TimerPillsProps {
  /** Seconds until the sleep timer switches the speaker off; null = no timer. */
  sleepRemaining: number | null;
  /** Epoch ms at which the wake timer switches the speaker on; null = no timer. */
  wakeAt: number | null;
  /** Zone members follow the master's sleep timer. */
  sleepDisabled?: boolean;
  wakeDisabled?: boolean;
  /** The timer whose change is being saved: both pills ignore taps but keep focus, that pill shows a spinner. */
  busy?: Exclude<Open, null> | null;
  /** The timer could not be read: a timer may run although none is shown. */
  sleepUnknown?: boolean;
  wakeUnknown?: boolean;
  /** Reads the timers again; shown as a button while a timer is unknown. */
  onRetry?: () => void;
  /** The timers are being read again. */
  retrying?: boolean;
  onSleepStart: (minutes: number) => void;
  onSleepExtend: () => void;
  onSleepCancel: () => void;
  /** Seconds from now until the speaker switches on. */
  /** Omit both wake handlers when OCT has no one-off wake timer: the wake pill then links to the alarm page. */
  onWakeStart?: (secondsFromNow: number) => void;
  onWakeCancel?: () => void;
  /** Target of the "set up an alarm" link (recurring wake-ups live on the alarm page). */
  alarmsPath: string;
}

type Open = null | "sleep" | "wake";
type Step = "pick" | "custom";

const SLEEP_PRESETS = [15, 30, 60, 90] as const;
const WAKE_PRESETS = [1, 2, 4, 8] as const;
const SLEEP_STEP = 5;
const SLEEP_MAX = 240;
const WAKE_STEP = 15;
const DAY = 1440;

/** m:ss for the sleep countdown. */
export function formatCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Seconds from `now` until the next occurrence of `minuteOfDay` (today if still ahead, else tomorrow). */
export function secondsUntil(minuteOfDay: number, now: number = Date.now()): number {
  const target = new Date(now);
  target.setHours(Math.floor(minuteOfDay / 60), minuteOfDay % 60, 0, 0);
  if (target.getTime() <= now) target.setDate(target.getDate() + 1);
  return Math.round((target.getTime() - now) / 1000);
}

function formatClock(ts: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(
    new Date(ts)
  );
}

function clockLabel(minuteOfDay: number): string {
  const h = String(Math.floor(minuteOfDay / 60)).padStart(2, "0");
  const m = String(minuteOfDay % 60).padStart(2, "0");
  return `${h}:${m}`;
}

function chip(
  label: ReactNode,
  onClick: () => void,
  opts: { cls?: string; aria?: string; testId?: string } = {}
) {
  return (
    <button
      type="button"
      className={opts.cls ? `tm-chip ${opts.cls}` : "tm-chip"}
      aria-label={opts.aria}
      data-testid={opts.testId}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

function stepper(
  value: string,
  onMinus: () => void,
  onPlus: () => void,
  minusLabel: string,
  plusLabel: string,
  startLabel: string,
  onStart: () => void
) {
  return (
    <>
      {chip("−", onMinus, { aria: minusLabel })}
      <span className="tm-value" aria-live="polite">
        {value}
      </span>
      {chip("+", onPlus, { aria: plusLabel })}
      {chip(startLabel, onStart, { cls: "tm-chip--go", testId: "tm-start" })}
    </>
  );
}

/** The two pills in rest: each shows its timer, a tap opens the picker (the wake pill may link away). */
function PillRow({
  sleepRemaining,
  wakeAt,
  sleepDisabled,
  wakeDisabled,
  busy,
  sleepUnknown,
  wakeUnknown,
  canWake,
  alarmsPath,
  sleepPillRef,
  wakePillRef,
  onOpen,
}: Readonly<{
  sleepRemaining: number | null;
  wakeAt: number | null;
  sleepDisabled: boolean;
  wakeDisabled: boolean;
  busy: Exclude<Open, null> | null;
  sleepUnknown: boolean;
  wakeUnknown: boolean;
  canWake: boolean;
  alarmsPath: string;
  sleepPillRef: RefObject<HTMLButtonElement | null>;
  wakePillRef: RefObject<HTMLButtonElement | null>;
  onOpen: (which: Exclude<Open, null>) => void;
}>) {
  const { t, i18n } = useTranslation();
  // Busy is not native disabled: the pill that just got focus back must keep it.
  const open = (which: Exclude<Open, null>) => {
    if (busy === null) onOpen(which);
  };
  const icon = (which: Exclude<Open, null>, idle: ReactNode) =>
    busy === which ? <span className="ui-spin">{Icon.Loader(18)}</span> : idle;
  // A set timer's name says which timer it is, not only "29:51" (the visible text stays part of it).
  let sleepName: string | undefined;
  if (sleepRemaining !== null) {
    sleepName = t("timer.sleepLeft", { time: formatCountdown(sleepRemaining) });
  } else if (sleepUnknown) {
    sleepName = t("timer.sleepUnknown");
  }
  const wakeClock = wakeAt === null ? null : formatClock(wakeAt, i18n.language);
  let wakeName: string | undefined;
  if (wakeClock !== null) {
    wakeName = t("timer.wakeAt", { time: wakeClock });
  } else if (wakeUnknown) {
    wakeName = t("timer.wakeUnknown");
  }
  const pillClass = (on: boolean, unknown: boolean) =>
    `tm-pill${on ? " tm-pill--on" : ""}${!on && unknown ? " tm-pill--unknown" : ""}`;
  return (
    <div className="tm-row">
      <button
        ref={sleepPillRef}
        type="button"
        className={pillClass(sleepRemaining !== null, sleepUnknown)}
        aria-label={sleepName}
        disabled={sleepDisabled}
        aria-disabled={busy !== null || undefined}
        aria-busy={busy === "sleep" || undefined}
        onClick={() => open("sleep")}
        data-testid="tm-sleep"
      >
        {icon("sleep", Icon.Moon(18))}
        <span className="tm-label">
          {sleepRemaining === null ? t("timer.sleep") : formatCountdown(sleepRemaining)}
        </span>
      </button>
      {canWake ? (
        <button
          ref={wakePillRef}
          type="button"
          className={pillClass(wakeAt !== null, wakeUnknown)}
          aria-label={wakeName}
          disabled={wakeDisabled}
          aria-disabled={busy !== null || undefined}
          aria-busy={busy === "wake" || undefined}
          onClick={() => open("wake")}
          data-testid="tm-wake"
        >
          {icon("wake", Icon.Sun(18))}
          <span className="tm-label">{wakeClock ?? t("timer.wake")}</span>
        </button>
      ) : (
        <Link className="tm-pill" to={alarmsPath} data-testid="tm-wake">
          {Icon.Sun(18)}
          <span className="tm-label">{t("timer.wake")}</span>
        </Link>
      )}
    </div>
  );
}

/**
 * Sleep timer (switch off in X minutes) and wake timer (switch on in X hours or at a time) as one
 * row under the device name. Two pills; a tap turns the row into the picker for that timer, a
 * second tap sets it. Recurring wake-ups are not handled here: the picker links to the alarm page.
 */
export default function TimerPills({
  sleepRemaining,
  wakeAt,
  sleepDisabled = false,
  wakeDisabled = false,
  busy = null,
  sleepUnknown = false,
  wakeUnknown = false,
  onRetry,
  retrying = false,
  onSleepStart,
  onSleepExtend,
  onSleepCancel,
  onWakeStart,
  onWakeCancel,
  alarmsPath,
}: Readonly<TimerPillsProps>) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState<Open>(null);
  const [step, setStep] = useState<Step>("pick");
  const [sleepCustom, setSleepCustom] = useState(45);
  const [wakeCustom, setWakeCustom] = useState(390);
  const rowRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<Open>(null);
  const sleepPillRef = useRef<HTMLButtonElement>(null);
  const wakePillRef = useRef<HTMLButtonElement>(null);
  const unknown = sleepUnknown || wakeUnknown;
  const showRetry = unknown && onRetry !== undefined;

  // The retry button goes away once the timers are read: its focus moves to the first usable pill.
  const retryHadFocusRef = useRef(false);
  useEffect(() => {
    if (showRetry || !retryHadFocusRef.current) return;
    retryHadFocusRef.current = false;
    if (document.activeElement && document.activeElement !== document.body) return;
    const pill = [sleepPillRef.current, wakePillRef.current].find((el) => el && !el.disabled);
    pill?.focus();
  }, [showRetry]);

  // Move focus into the picker when it opens, back to the pill that opened it when it closes.
  useEffect(() => {
    if (open !== null) {
      rowRef.current?.querySelector<HTMLElement>("button, a")?.focus();
    } else if (returnFocusRef.current !== null) {
      (returnFocusRef.current === "sleep" ? sleepPillRef : wakePillRef).current?.focus();
      returnFocusRef.current = null;
    }
  }, [open, step]);

  const close = () => {
    returnFocusRef.current = open;
    setOpen(null);
    setStep("pick");
  };
  const openPicker = (which: Exclude<Open, null>) => {
    setStep("pick");
    setOpen(which);
  };

  const closeButton = (
    <button
      type="button"
      className="tm-chip tm-chip--sq"
      aria-label={t("timer.close")}
      data-testid="tm-close"
      onClick={close}
    >
      {Icon.X(18)}
    </button>
  );

  let picker: ReactNode = null;
  if (open === "sleep") {
    if (sleepRemaining !== null) {
      picker = (
        <>
          <span className="tm-pill tm-pill--on" role="timer" data-testid="tm-sleep-running">
            {Icon.Moon(18)}
            {t("timer.offIn", { time: formatCountdown(sleepRemaining) })}
          </span>
          {chip("+15", onSleepExtend, { aria: t("timer.extend"), testId: "tm-extend" })}
          {chip(
            t("timer.stop"),
            () => {
              onSleepCancel();
              close();
            },
            { cls: "tm-chip--danger", testId: "tm-sleep-cancel" }
          )}
        </>
      );
    } else if (step === "custom") {
      picker = stepper(
        t("timer.minutes", { value: sleepCustom }),
        () => setSleepCustom((v) => Math.max(1, v - SLEEP_STEP)),
        () => setSleepCustom((v) => Math.min(SLEEP_MAX, v + SLEEP_STEP)),
        t("timer.minusMinutes", { value: SLEEP_STEP }),
        t("timer.plusMinutes", { value: SLEEP_STEP }),
        t("timer.start"),
        () => {
          onSleepStart(sleepCustom);
          close();
        }
      );
    } else {
      picker = (
        <>
          {SLEEP_PRESETS.map((m) =>
            chip(
              m,
              () => {
                onSleepStart(m);
                close();
              },
              { aria: t("timer.minutes", { value: m }), testId: `tm-sleep-${m}` }
            )
          )}
          {chip("…", () => setStep("custom"), {
            aria: t("timer.customDuration"),
            testId: "tm-sleep-custom",
          })}
        </>
      );
    }
  } else if (open === "wake") {
    if (wakeAt !== null) {
      picker = (
        <>
          <span className="tm-pill tm-pill--on" role="timer" data-testid="tm-wake-set">
            {Icon.Sun(18)}
            {t("timer.onAt", { time: formatClock(wakeAt, i18n.language) })}
          </span>
          {chip(
            t("timer.remove"),
            () => {
              onWakeCancel?.();
              close();
            },
            { cls: "tm-chip--danger", testId: "tm-wake-cancel" }
          )}
        </>
      );
    } else if (step === "custom") {
      picker = stepper(
        clockLabel(wakeCustom),
        () => setWakeCustom((v) => (v - WAKE_STEP + DAY) % DAY),
        () => setWakeCustom((v) => (v + WAKE_STEP) % DAY),
        t("timer.minusMinutes", { value: WAKE_STEP }),
        t("timer.plusMinutes", { value: WAKE_STEP }),
        t("timer.start"),
        () => {
          onWakeStart?.(secondsUntil(wakeCustom));
          close();
        }
      );
    } else {
      picker = (
        <>
          {WAKE_PRESETS.map((h) =>
            chip(
              `${h}h`,
              () => {
                onWakeStart?.(h * 3600);
                close();
              },
              { aria: t("timer.hours", { value: h }), testId: `tm-wake-${h}` }
            )
          )}
          {chip(Icon.Clock(20), () => setStep("custom"), {
            aria: t("timer.timeOfDay"),
            testId: "tm-wake-custom",
          })}
        </>
      );
    }
  }

  return (
    <fieldset className="tm" aria-label={t("timer.title")} data-testid="timer-pills">
      {open === null ? (
        <PillRow
          sleepUnknown={sleepUnknown}
          wakeUnknown={wakeUnknown}
          sleepRemaining={sleepRemaining}
          wakeAt={wakeAt}
          sleepDisabled={sleepDisabled}
          wakeDisabled={wakeDisabled}
          busy={busy}
          canWake={onWakeStart !== undefined}
          alarmsPath={alarmsPath}
          sleepPillRef={sleepPillRef}
          wakePillRef={wakePillRef}
          onOpen={openPicker}
        />
      ) : (
        <>
          <div className="tm-row" ref={rowRef}>
            {picker}
            {closeButton}
          </div>
          {open === "wake" && wakeAt === null && (
            <Link className="tm-link" to={alarmsPath} data-testid="tm-alarms-link">
              {t("timer.alarmsLink")}
            </Link>
          )}
        </>
      )}
      {/* mounted empty, so the note is announced when a read fails */}
      <p className="tm-note" role="status">
        {unknown ? t("timer.unknownNote") : ""}
      </p>
      {showRetry && open === null && (
        <button
          type="button"
          className="tm-link tm-retry"
          aria-disabled={retrying || undefined}
          aria-busy={retrying || undefined}
          data-testid="tm-retry"
          onFocus={() => (retryHadFocusRef.current = true)}
          onBlur={(e) => {
            // removal may blur without a target: keep the flag so the effect can move focus
            if (e.relatedTarget !== null) retryHadFocusRef.current = false;
          }}
          onClick={() => {
            if (!retrying) onRetry();
          }}
        >
          {retrying && <span className="ui-spin">{Icon.Loader(18)}</span>}
          {t("common.retry")}
        </button>
      )}
    </fieldset>
  );
}
