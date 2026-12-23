import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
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
/** The wake value: a duration from now (an hour chip), or a time of day once − or + was used. */
type WakeChoice = { kind: "in"; minutes: number } | { kind: "at"; minuteOfDay: number };

const SLEEP_PRESETS = [30, 60, 90] as const;
const WAKE_PRESETS = [1, 4, 8] as const;
const SLEEP_STEP = 1;
const SLEEP_MAX = 240;
const WAKE_STEP = 15;
const DAY = 1440;
const MINUTE = 60_000;

/** m:ss for the sleep countdown. */
export function formatCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Seconds from `now` until the next occurrence of `minuteOfDay` (today if still ahead, else tomorrow). */
export function secondsUntil(minuteOfDay: number, now: number = Date.now()): number {
  return Math.round((nextAt(minuteOfDay, now) - now) / 1000);
}

/** The instant a time of day next comes round, from `now`: exact, not via rounded seconds. */
function nextAt(minuteOfDay: number, now: number): number {
  const target = new Date(now);
  target.setHours(Math.floor(minuteOfDay / 60), minuteOfDay % 60, 0, 0);
  if (target.getTime() <= now) target.setDate(target.getDate() + 1);
  return target.getTime();
}

/** One wake step: the next (+1) or previous (−1) quarter hour, across midnight. */
export function stepClock(minuteOfDay: number, direction: 1 | -1): number {
  const next =
    direction > 0
      ? (Math.floor(minuteOfDay / WAKE_STEP) + 1) * WAKE_STEP
      : (Math.ceil(minuteOfDay / WAKE_STEP) - 1) * WAKE_STEP;
  return (next + DAY) % DAY;
}

const minuteOfDayAt = (ts: number) => {
  const d = new Date(ts);
  return d.getHours() * 60 + d.getMinutes();
};

function formatClock(ts: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(
    new Date(ts)
  );
}

/** A set wake time on the clock: it is stored as "now + seconds" and may land just before the minute. */
const formatWake = (ts: number, locale: string) =>
  formatClock(Math.round(ts / MINUTE) * MINUTE, locale);

/** The current time, renewed at each full minute while `active`: the end time shown moves on. */
function useMinuteClock(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    let timer = 0;
    const schedule = () => {
      timer = window.setTimeout(
        () => {
          setNow(Date.now());
          schedule();
        },
        MINUTE - (Date.now() % MINUTE)
      );
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, [active]);
  return now;
}

function chip(
  label: ReactNode,
  onClick: () => void,
  opts: { cls?: string; aria?: string; testId?: string; pressed?: boolean } = {}
) {
  return (
    <button
      key={opts.testId}
      type="button"
      className={opts.cls ? `tm-chip ${opts.cls}` : "tm-chip"}
      aria-label={opts.aria}
      aria-pressed={opts.pressed}
      data-testid={opts.testId}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

/**
 * The set-up panel of one timer: the presets as single-select chips, then
 * [−] [clock time] [+] [Start]. A chip only selects; Start sets the timer.
 */
function SetupPanel({
  legend,
  chips,
  time,
  timeLabel,
  minusLabel,
  plusLabel,
  onMinus,
  onPlus,
  onStart,
}: Readonly<{
  legend: string;
  chips: ReactNode;
  time: string;
  timeLabel: string;
  minusLabel: string;
  plusLabel: string;
  onMinus: () => void;
  onPlus: () => void;
  onStart: () => void;
}>) {
  const { t } = useTranslation();
  const legendId = useId();
  return (
    <>
      <span className="tm-legend" id={legendId}>
        {legend}
      </span>
      <fieldset className="tm-grid" aria-labelledby={legendId}>
        {chips}
      </fieldset>
      <div className="tm-entry">
        <div className="tm-step">
          {chip("−", onMinus, { aria: minusLabel, testId: "tm-minus" })}
          <output className="tm-value" aria-live="polite" aria-atomic="true" data-testid="tm-value">
            <span aria-hidden="true">{time}</span>
            <span className="visually-hidden">{timeLabel}</span>
          </output>
          {chip("+", onPlus, { aria: plusLabel, testId: "tm-plus" })}
        </div>
        <button
          type="button"
          className="btn btn-primary btn-sm tm-go"
          data-testid="tm-start"
          onClick={onStart}
        >
          {t("timer.start")}
        </button>
      </div>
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
        <span className="tm-label">{idle}</span>
      </>
    );
  if (fading)
    return (
      <>
        {Icon.Volume1(18)}
        <span className="tm-label">{fadingLabel(formatCountdown(remaining))}</span>
      </>
    );
  return (
    <>
      {Icon.Moon(18)}
      <span className="tm-label">{formatCountdown(remaining)}</span>
    </>
  );
}

/** The two pills; each shows its timer, a tap opens or closes its panel (the wake pill may link away). */
function PillRow({
  open,
  panelId,
  sleepRemaining,
  sleepFading,
  wakeAt,
  sleepDisabled,
  wakeDisabled,
  canWake,
  alarmsPath,
  sleepPillRef,
  wakePillRef,
  onToggle,
}: Readonly<{
  open: Open;
  panelId: string;
  sleepRemaining: number | null;
  sleepFading: boolean;
  wakeAt: number | null;
  sleepDisabled: boolean;
  wakeDisabled: boolean;
  canWake: boolean;
  alarmsPath: string;
  sleepPillRef: RefObject<HTMLButtonElement | null>;
  wakePillRef: RefObject<HTMLButtonElement | null>;
  onToggle: (which: Exclude<Open, null>) => void;
}>) {
  const { t, i18n } = useTranslation();
  return (
    <div className="tm-row">
      <button
        ref={sleepPillRef}
        type="button"
        className={`tm-pill${sleepPillClass(sleepRemaining, sleepFading)}`}
        disabled={sleepDisabled}
        aria-expanded={open === "sleep"}
        aria-controls={open === "sleep" ? panelId : undefined}
        onClick={() => onToggle("sleep")}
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
          aria-expanded={open === "wake"}
          aria-controls={open === "wake" ? panelId : undefined}
          onClick={() => onToggle("wake")}
          data-testid="tm-wake"
        >
          {Icon.Sun(18)}
          <span className="tm-label">
            {wakeAt === null ? t("timer.wake") : formatWake(wakeAt, i18n.language)}
          </span>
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
 * Sleep timer (switch off after X minutes) and wake timer (switch on after X hours or at a time)
 * as one row under the device name. A tap on a pill opens that timer's panel below the row: chips
 * select a duration, − and + fine-tune it, the clock time in between says when it happens, and
 * Start sets it. Recurring wake-ups are not handled here: the panel links to the alarm page.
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
  const [sleepMinutes, setSleepMinutes] = useState<number>(SLEEP_PRESETS[0]);
  const [wake, setWake] = useState<WakeChoice>({ kind: "in", minutes: WAKE_PRESETS[0] * 60 });
  const panelId = useId();
  const sleepPillRef = useRef<HTMLButtonElement>(null);
  const wakePillRef = useRef<HTMLButtonElement>(null);
  const settingUp =
    (open === "sleep" && sleepRemaining === null) || (open === "wake" && wakeAt === null);
  const now = useMinuteClock(settingUp);

  const close = () => {
    const pill = open === "wake" ? wakePillRef : sleepPillRef;
    setOpen(null);
    pill.current?.focus();
  };
  const toggle = (which: Exclude<Open, null>) => {
    if (open === which) {
      setOpen(null);
      return;
    }
    setSleepMinutes(SLEEP_PRESETS[0]);
    setWake({ kind: "in", minutes: WAKE_PRESETS[0] * 60 });
    setOpen(which);
  };

  const duration = (minutes: number) => {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    if (h === 0) return t("timer.minutes", { value: m });
    if (m === 0) return t("timer.hours", { value: h });
    return t("timer.hoursMinutes", { hours: h, minutes: m });
  };

  let panel: ReactNode = null;
  if (open === "sleep" && sleepRemaining !== null) {
    panel = (
      <>
        <p className="tm-legend tm-status" role="timer" data-testid="tm-sleep-running">
          {sleepFading ? (
            sleepPillText(sleepRemaining, true, "", (time) => t("timer.fadingPill", { time }))
          ) : (
            <>
              {Icon.Moon(16)}
              {t("timer.offIn", { time: formatCountdown(sleepRemaining) })}
            </>
          )}
        </p>
        <div className="tm-actions">
          <button
            type="button"
            className="btn btn-outline btn-sm"
            aria-label={t("timer.extend")}
            data-testid="tm-extend"
            onClick={onSleepExtend}
          >
            +15
          </button>
          <button
            type="button"
            className="btn btn-danger-outline btn-sm"
            data-testid="tm-sleep-cancel"
            onClick={() => {
              onSleepCancel();
              close();
            }}
          >
            {t("timer.stop")}
          </button>
        </div>
      </>
    );
  } else if (open === "sleep") {
    const clamp = (v: number) => Math.min(SLEEP_MAX, Math.max(1, v));
    const time = formatClock(now + sleepMinutes * MINUTE, i18n.language);
    panel = (
      <SetupPanel
        legend={t("timer.sleepLegend")}
        chips={SLEEP_PRESETS.map((m) =>
          chip(t("timer.minutes", { value: m }), () => setSleepMinutes(m), {
            testId: `tm-sleep-${m}`,
            pressed: sleepMinutes === m,
          })
        )}
        time={time}
        timeLabel={t("timer.sleepEndsAt", { time, duration: duration(sleepMinutes) })}
        minusLabel={t("timer.minusMinutes", { value: SLEEP_STEP })}
        plusLabel={t("timer.plusMinutes", { value: SLEEP_STEP })}
        onMinus={() => setSleepMinutes((v) => clamp(v - SLEEP_STEP))}
        onPlus={() => setSleepMinutes((v) => clamp(v + SLEEP_STEP))}
        onStart={() => {
          onSleepStart(sleepMinutes);
          close();
        }}
      />
    );
  } else if (open === "wake" && wakeAt !== null) {
    panel = (
      <>
        <p className="tm-legend tm-status" role="timer" data-testid="tm-wake-set">
          {Icon.Sun(16)}
          {t("timer.onAt", { time: formatWake(wakeAt, i18n.language) })}
        </p>
        <div className="tm-actions">
          <button
            type="button"
            className="btn btn-danger-outline btn-sm tm-wide"
            data-testid="tm-wake-cancel"
            onClick={() => {
              onWakeCancel?.();
              close();
            }}
          >
            {t("timer.remove")}
          </button>
        </div>
      </>
    );
  } else if (open === "wake") {
    const at = wake.kind === "in" ? now + wake.minutes * MINUTE : nextAt(wake.minuteOfDay, now);
    // the clock minutes between now and then (what the user reads), a whole day at most
    const minutes =
      wake.kind === "in"
        ? wake.minutes
        : (wake.minuteOfDay - minuteOfDayAt(now) + DAY) % DAY || DAY;
    const time = formatClock(at, i18n.language);
    const step = (direction: 1 | -1) =>
      setWake({ kind: "at", minuteOfDay: stepClock(minuteOfDayAt(at), direction) });
    panel = (
      <>
        <SetupPanel
          legend={t("timer.wakeLegend")}
          chips={WAKE_PRESETS.map((h) =>
            chip(t("timer.hours", { value: h }), () => setWake({ kind: "in", minutes: h * 60 }), {
              testId: `tm-wake-${h}`,
              pressed: wake.kind === "in" && wake.minutes === h * 60,
            })
          )}
          time={time}
          timeLabel={t("timer.wakeStartsAt", { time, duration: duration(minutes) })}
          minusLabel={t("timer.minusMinutes", { value: WAKE_STEP })}
          plusLabel={t("timer.plusMinutes", { value: WAKE_STEP })}
          onMinus={() => step(-1)}
          onPlus={() => step(1)}
          onStart={() => {
            onWakeStart?.(wake.kind === "in" ? wake.minutes * 60 : secondsUntil(wake.minuteOfDay));
            close();
          }}
        />
        <Link className="tm-link" to={alarmsPath} data-testid="tm-alarms-link">
          {t("timer.alarmsLink")}
        </Link>
      </>
    );
  }

  return (
    <fieldset className="tm" aria-label={t("timer.title")} data-testid="timer-pills">
      <PillRow
        open={open}
        panelId={panelId}
        sleepRemaining={sleepRemaining}
        sleepFading={sleepFading}
        wakeAt={wakeAt}
        sleepDisabled={sleepDisabled}
        wakeDisabled={wakeDisabled}
        canWake={onWakeStart !== undefined}
        alarmsPath={alarmsPath}
        sleepPillRef={sleepPillRef}
        wakePillRef={wakePillRef}
        onToggle={toggle}
      />
      {panel && (
        <div
          className="tm-panel"
          id={panelId}
          data-testid="tm-panel"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              close();
            }
          }}
        >
          {panel}
        </div>
      )}
    </fieldset>
  );
}
