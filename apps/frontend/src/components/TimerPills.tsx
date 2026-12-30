import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { busyProps } from "../utils/busy";
import { Icon } from "./Icon";
import "./TimerPills.css";

/** The command that runs: its timer and what it does. */
export type TimerBusy =
  | "sleep-start"
  | "sleep-extend"
  | "sleep-cancel"
  | "wake-start"
  | "wake-cancel";

export interface TimerPillsProps {
  /** Seconds until the sleep timer switches the speaker off; null = no timer. */
  sleepRemaining: number | null;
  /** Epoch ms at which the wake timer switches the speaker on; null = no timer. */
  wakeAt: number | null;
  /** Zone members follow the master's sleep timer. */
  sleepDisabled?: boolean;
  wakeDisabled?: boolean;
  /** A command runs: spinner and progress text in its control, further commands are ignored. */
  busy?: TimerBusy | null;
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
  busy,
  note,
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
  /** Another command of the timers still runs */
  busy: boolean;
  /** What happens at that time, if the time alone does not say it */
  note?: string;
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
          className="btn btn-outline btn-sm tm-go"
          data-testid="tm-start"
          {...busyProps(busy)}
          onClick={busy ? undefined : onStart}
        >
          {t("timer.start")}
        </button>
      </div>
      {note && <p className="tm-note ui-small">{note}</p>}
    </>
  );
}

const sleepPillClass = (remaining: number | null, fading: boolean) => {
  if (remaining === null) return "";
  return fading ? " tm-pill--fade" : " tm-pill--on";
};

/**
 * What a screen reader hears of a running timer: which one and the time in full minutes, so the
 * name does not change every second. The ticking text next to it is only for the eye.
 */
function PillName({ name, children }: Readonly<{ name: string; children: ReactNode }>) {
  return (
    <>
      <span className="visually-hidden">{name}</span>
      <span className="tm-label" aria-hidden="true">
        {children}
      </span>
    </>
  );
}

/** The pill while its command runs. */
function PillBusy({ text }: Readonly<{ text: string }>) {
  return (
    <>
      <span className="spinner-small" aria-hidden="true" />
      <span className="tm-label">{text}</span>
    </>
  );
}

/** Moon and the countdown; in the last minute a speaker icon and "Quieter · 0:42" (word, not colour). */
function sleepPillText(
  remaining: number | null,
  fading: boolean,
  idle: string,
  fadingLabel: (time: string) => string,
  name: string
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
        <PillName name={name}>{fadingLabel(formatCountdown(remaining))}</PillName>
      </>
    );
  return (
    <>
      {Icon.Moon(18)}
      <PillName name={name}>{formatCountdown(remaining)}</PillName>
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
  busy,
  duration,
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
  busy: TimerBusy | null;
  duration: (minutes: number) => string;
  canWake: boolean;
  alarmsPath: string;
  sleepPillRef: RefObject<HTMLButtonElement | null>;
  wakePillRef: RefObject<HTMLButtonElement | null>;
  onToggle: (which: Exclude<Open, null>) => void;
}>) {
  const { t, i18n } = useTranslation();
  // "+15" shows its progress itself; the pill stands for the buttons that close the panel
  const busyText = (start: TimerBusy, cancel: TimerBusy) => {
    if (busy === start) return t("timer.setting");
    return busy === cancel ? t("timer.cancelling") : null;
  };
  const sleepBusy = busyText("sleep-start", "sleep-cancel");
  const wakeBusy = busyText("wake-start", "wake-cancel");
  const left = duration(Math.max(1, Math.ceil((sleepRemaining ?? 0) / 60)));
  const runningName = t(sleepFading ? "timer.sleepFading" : "timer.sleepRunning", {
    duration: left,
  });
  let wakeName = <span className="tm-label">{t("timer.wake")}</span>;
  if (wakeAt !== null) {
    const time = formatWake(wakeAt, i18n.language);
    wakeName = <PillName name={t("timer.wakeRunning", { time })}>{time}</PillName>;
  }
  const wakeClass = wakeAt === null ? "tm-pill" : "tm-pill tm-pill--on";
  const wakeContent = wakeBusy ? (
    <PillBusy text={wakeBusy} />
  ) : (
    <>
      {Icon.Sun(18)}
      {wakeName}
    </>
  );
  return (
    <div className="tm-row">
      <button
        ref={sleepPillRef}
        type="button"
        className={`tm-pill${sleepPillClass(sleepRemaining, sleepFading)}`}
        disabled={sleepDisabled}
        aria-busy={sleepBusy !== null || undefined}
        aria-expanded={open === "sleep"}
        aria-controls={open === "sleep" ? panelId : undefined}
        onClick={() => onToggle("sleep")}
        data-testid="tm-sleep"
      >
        {sleepBusy ? (
          <PillBusy text={sleepBusy} />
        ) : (
          sleepPillText(
            sleepRemaining,
            sleepFading,
            t("timer.sleep"),
            (time) => t("timer.fadingPill", { time }),
            runningName
          )
        )}
      </button>
      {canWake ? (
        <button
          ref={wakePillRef}
          type="button"
          className={wakeClass}
          disabled={wakeDisabled}
          aria-busy={wakeBusy !== null || undefined}
          aria-expanded={open === "wake"}
          aria-controls={open === "wake" ? panelId : undefined}
          onClick={() => onToggle("wake")}
          data-testid="tm-wake"
        >
          {wakeContent}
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

/** A running sleep timer: what is left, +15 minutes and Stop. */
function RunningSleep({
  remaining,
  fading,
  busy,
  onExtend,
  onStop,
}: Readonly<{
  remaining: number;
  fading: boolean;
  busy: TimerBusy | null;
  onExtend: () => void;
  onStop: () => void;
}>) {
  const { t } = useTranslation();
  return (
    <>
      <p className="tm-legend tm-status" role="timer" data-testid="tm-sleep-running">
        {fading ? (
          <>
            {Icon.Volume1(18)}
            {t("timer.fadingPill", { time: formatCountdown(remaining) })}
          </>
        ) : (
          <>
            {Icon.Moon(16)}
            {t("timer.offIn", { time: formatCountdown(remaining) })}
          </>
        )}
      </p>
      <div className="tm-actions">
        <button
          type="button"
          className="btn btn-outline btn-sm"
          aria-label={busy === "sleep-extend" ? undefined : t("timer.extend")}
          data-testid="tm-extend"
          {...busyProps(busy !== null)}
          onClick={busy ? undefined : onExtend}
        >
          {busy === "sleep-extend" ? (
            <>
              <span className="spinner-small" aria-hidden="true" />
              {t("timer.setting")}
            </>
          ) : (
            "+15"
          )}
        </button>
        <button
          type="button"
          className="btn btn-danger-outline btn-sm"
          data-testid="tm-sleep-cancel"
          {...busyProps(busy !== null)}
          onClick={busy ? undefined : onStop}
        >
          {t("timer.stop")}
        </button>
      </div>
    </>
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
  busy = null,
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
      <RunningSleep
        remaining={sleepRemaining}
        fading={sleepFading}
        busy={busy}
        onExtend={onSleepExtend}
        onStop={() => {
          onSleepCancel();
          close();
        }}
      />
    );
  } else if (open === "sleep") {
    const clamp = (v: number) => Math.min(SLEEP_MAX, Math.max(1, v));
    const time = formatClock(now + sleepMinutes * MINUTE, i18n.language);
    panel = (
      <SetupPanel
        legend={t("timer.sleepLegend")}
        busy={busy !== null}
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
            {...busyProps(busy !== null)}
            onClick={() => {
              if (busy) return;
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
          busy={busy !== null}
          note={t("timer.wakeSource")}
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
    <fieldset className="tm" tabIndex={-1} aria-label={t("timer.title")} data-testid="timer-pills">
      <PillRow
        open={open}
        panelId={panelId}
        sleepRemaining={sleepRemaining}
        sleepFading={sleepFading}
        wakeAt={wakeAt}
        sleepDisabled={sleepDisabled}
        wakeDisabled={wakeDisabled}
        busy={busy}
        duration={duration}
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
