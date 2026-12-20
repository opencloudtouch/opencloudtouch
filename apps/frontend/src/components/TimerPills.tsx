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
  /** True in the sleep timer's last minute: the volume fades out. */
  sleepFading?: boolean;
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
const SLEEP_STEP = 1;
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
      <span className="tm-step">
        {chip("−", onMinus, { aria: minusLabel })}
        <span className="tm-value" aria-live="polite">
          {value}
        </span>
        {chip("+", onPlus, { aria: plusLabel })}
      </span>
      {chip(startLabel, onStart, { cls: "tm-chip--go", testId: "tm-start" })}
    </>
  );
}

const sleepPillClass = (remaining: number | null, fading: boolean) => {
  if (remaining === null) return "";
  return fading ? " tm-pill--fade" : " tm-pill--on";
};

/** Moon and the countdown; in the last minute a speaker icon and "Quieter · 0:42" (word, not colour). */
function sleepPillText(
  remaining: number | null,
  fading: boolean,
  idle: string,
  fadingLabel: (time: string) => string
) {
  if (remaining === null)
    return (
      <>
        {Icon.Moon(18)}
        {idle}
      </>
    );
  if (fading)
    return (
      <>
        {Icon.Volume1(18)}
        {fadingLabel(formatCountdown(remaining))}
      </>
    );
  return (
    <>
      {Icon.Moon(18)}
      {formatCountdown(remaining)}
    </>
  );
}

/** The two pills in rest: each shows its timer, a tap opens the picker (the wake pill may link away). */
function PillRow({
  sleepRemaining,
  sleepFading,
  wakeAt,
  sleepDisabled,
  wakeDisabled,
  canWake,
  alarmsPath,
  sleepPillRef,
  wakePillRef,
  onOpen,
}: Readonly<{
  sleepRemaining: number | null;
  sleepFading: boolean;
  wakeAt: number | null;
  sleepDisabled: boolean;
  wakeDisabled: boolean;
  canWake: boolean;
  alarmsPath: string;
  sleepPillRef: RefObject<HTMLButtonElement | null>;
  wakePillRef: RefObject<HTMLButtonElement | null>;
  onOpen: (which: Exclude<Open, null>) => void;
}>) {
  const { t, i18n } = useTranslation();
  return (
    <div className="tm-row">
      <button
        ref={sleepPillRef}
        type="button"
        className={`tm-pill${sleepPillClass(sleepRemaining, sleepFading)}`}
        disabled={sleepDisabled}
        onClick={() => onOpen("sleep")}
        data-testid="tm-sleep"
      >
        {sleepPillText(sleepRemaining, sleepFading, t("timer.sleep"), (time) =>
          t("timer.fadingPill", { time })
        )}
      </button>
      {canWake ? (
        <button
          ref={wakePillRef}
          type="button"
          className={`tm-pill${wakeAt === null ? "" : " tm-pill--on"}`}
          disabled={wakeDisabled}
          onClick={() => onOpen("wake")}
          data-testid="tm-wake"
        >
          {Icon.Sun(18)}
          {wakeAt === null ? t("timer.wake") : formatClock(wakeAt, i18n.language)}
        </button>
      ) : (
        <Link className="tm-pill" to={alarmsPath} data-testid="tm-wake">
          {Icon.Sun(18)}
          {t("timer.wake")}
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
  sleepFading = false,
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
          <span
            className={`tm-pill${sleepPillClass(sleepRemaining, sleepFading)}`}
            role="timer"
            data-testid="tm-sleep-running"
          >
            {sleepFading ? (
              sleepPillText(sleepRemaining, true, "", (time) => t("timer.fadingPill", { time }))
            ) : (
              <>
                {Icon.Moon(18)}
                {t("timer.offIn", { time: formatCountdown(sleepRemaining) })}
              </>
            )}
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
      const clamp = (v: number) => Math.min(SLEEP_MAX, Math.max(1, Math.round(v) || 1));
      picker = (
        <>
          <span className="tm-step">
            {chip("−", () => setSleepCustom((v) => clamp(v - SLEEP_STEP)), {
              aria: t("timer.minusMinutes", { value: SLEEP_STEP }),
            })}
            <input
              className="tm-input"
              type="number"
              inputMode="numeric"
              min={1}
              max={SLEEP_MAX}
              step={1}
              value={sleepCustom}
              aria-label={t("timer.customRange")}
              aria-describedby="tm-custom-hint"
              data-testid="tm-sleep-minutes"
              onChange={(e) => setSleepCustom(clamp(Number(e.target.value)))}
            />
            {chip("+", () => setSleepCustom((v) => clamp(v + SLEEP_STEP)), {
              aria: t("timer.plusMinutes", { value: SLEEP_STEP }),
            })}
          </span>
          {chip(
            t("timer.start"),
            () => {
              onSleepStart(sleepCustom);
              close();
            },
            { cls: "tm-chip--go", testId: "tm-start" }
          )}
        </>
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

  // The preset chips (and close) form an even grid on narrow cards instead of a ragged wrap.
  const presetChips =
    step !== "custom" &&
    ((open === "sleep" && sleepRemaining === null) || (open === "wake" && wakeAt === null));

  return (
    <fieldset className="tm" aria-label={t("timer.title")} data-testid="timer-pills">
      {open === null ? (
        <PillRow
          sleepRemaining={sleepRemaining}
          sleepFading={sleepFading}
          wakeAt={wakeAt}
          sleepDisabled={sleepDisabled}
          wakeDisabled={wakeDisabled}
          canWake={onWakeStart !== undefined}
          alarmsPath={alarmsPath}
          sleepPillRef={sleepPillRef}
          wakePillRef={wakePillRef}
          onOpen={openPicker}
        />
      ) : (
        <>
          <div className={`tm-row${presetChips ? " tm-row--chips" : ""}`} ref={rowRef}>
            {picker}
            {closeButton}
          </div>
          {open === "sleep" && sleepRemaining === null && step === "custom" && (
            <p className="ui-small tm-hint" id="tm-custom-hint">
              {t("timer.customHint")}
            </p>
          )}
          {open === "wake" && wakeAt === null && (
            <Link className="tm-link" to={alarmsPath} data-testid="tm-alarms-link">
              {t("timer.alarmsLink")}
            </Link>
          )}
        </>
      )}
    </fieldset>
  );
}
