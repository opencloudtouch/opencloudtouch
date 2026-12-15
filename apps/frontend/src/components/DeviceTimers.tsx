import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  cancelSleepTimer,
  cancelWakeTimer,
  getSleepTimer,
  getWakeTimer,
  setSleepTimer,
  setWakeTimer,
  type SleepTimer,
} from "../api/devices";
import { useToast } from "../contexts/ToastContext";
import TimerPills from "./TimerPills";
import { getDeviceActionError } from "../utils/apiErrors";

interface Props {
  deviceId: string;
  /** A zone member follows the master's sleep timer. Nothing else locks the timers. */
  zoneMember: boolean;
}

/** A server instant on the browser's clock: the two clocks may differ. */
const onBrowserClock = (instant: string | null | undefined, serverTime: string) =>
  instant ? Date.now() + Date.parse(instant) - Date.parse(serverTime) : null;

/**
 * Sleep timer and wake timer of one speaker. OCT keeps both (the speaker has none); neither
 * depends on the state of the speaker. Recurring wake-ups live on the alarm page.
 */
export default function DeviceTimers({ deviceId, zoneMember }: Readonly<Props>) {
  const { t } = useTranslation();
  const { show: showToast } = useToast();
  const [sleep, setSleep] = useState<(SleepTimer & { endsAt: number }) | null>(null);
  const [wakesAt, setWakesAt] = useState<number | null>(null);
  /** The timer being saved. The pills stay focusable meanwhile (no native disabled). */
  const [busy, setBusy] = useState<"sleep" | "wake" | null>(null);
  const [now, setNow] = useState(() => Date.now());
  /** A read failed: the pills say "unknown" instead of "no timer", a timer may still run. */
  const [sleepUnknown, setSleepUnknown] = useState(false);
  const [wakeUnknown, setWakeUnknown] = useState(false);
  /** Bumped by "retry" to read both timers again. */
  const [reads, setReads] = useState(0);
  const [reading, setReading] = useState(false);

  /** The clock below only ticks while a timer runs, so each timer brings the current time. */
  const showSleep = (timer: SleepTimer) => {
    const endsAt = onBrowserClock(timer.ends_at, timer.server_time);
    setNow(Date.now());
    setSleep(endsAt === null ? null : { ...timer, endsAt });
  };

  const shownDeviceRef = useRef<string | null>(null);
  useEffect(() => {
    let alive = true;
    // another speaker starts from a clean slate; a retry keeps what is shown until the answer arrives
    if (shownDeviceRef.current !== deviceId) {
      shownDeviceRef.current = deviceId;
      setSleep(null);
      setWakesAt(null);
      setSleepUnknown(false);
      setWakeUnknown(false);
    }
    setReading(true);
    // the controls stay usable when a read fails; the pills show the timer as unknown
    const sleepRead = getSleepTimer(deviceId).then(
      (current) => {
        if (!alive) return;
        setSleepUnknown(false);
        showSleep(current);
      },
      () => alive && setSleepUnknown(true)
    );
    const wakeRead = getWakeTimer(deviceId).then(
      (current) => {
        if (!alive) return;
        setWakeUnknown(false);
        setWakesAt(onBrowserClock(current.wakes_at, current.server_time));
      },
      () => alive && setWakeUnknown(true)
    );
    void Promise.all([sleepRead, wakeRead]).then(() => alive && setReading(false));
    return () => {
      alive = false;
    };
  }, [deviceId, reads]);

  const running = sleep !== null || wakesAt !== null;
  useEffect(() => {
    if (!running) return;
    const tick = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (sleep && sleep.endsAt <= current) setSleep(null);
      setWakesAt((at) => (at !== null && at <= current ? null : at));
    }, 1000);
    return () => window.clearInterval(tick);
  }, [running, sleep]);

  async function run(which: "sleep" | "wake", action: () => Promise<void>) {
    if (busy !== null) return;
    setBusy(which);
    try {
      await action();
    } catch (err) {
      showToast(getDeviceActionError(t, err, "errors.unknown"), "error");
    } finally {
      setBusy(null);
    }
  }

  const startSleep = (minutes: number) =>
    run("sleep", async () => {
      showSleep(await setSleepTimer(deviceId, minutes));
      setSleepUnknown(false);
    });
  const remainingSeconds = sleep ? Math.max(0, Math.round((sleep.endsAt - now) / 1000)) : null;

  // what the pills do not show: why the sleep pill is locked, the zone the timer runs for, the fade
  const hint = [
    zoneMember ? t("sleepTimer.zoneMember") : null,
    sleep?.ends_at && (sleep.devices?.length ?? 0) > 1
      ? t("sleepTimer.zone", { count: sleep.devices?.length ?? 0 })
      : null,
    sleep?.ends_at && sleep.fading ? t("sleepTimer.fading") : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="sleep-timer" data-testid="sleep-timer">
      <TimerPills
        sleepRemaining={remainingSeconds}
        wakeAt={wakesAt}
        sleepDisabled={zoneMember}
        busy={busy}
        sleepUnknown={sleepUnknown}
        wakeUnknown={wakeUnknown}
        retrying={reading}
        onRetry={() => setReads((n) => n + 1)}
        onSleepStart={(minutes) => void startSleep(minutes)}
        onSleepExtend={() => void startSleep(Math.ceil((remainingSeconds ?? 0) / 60) + 15)}
        onSleepCancel={() =>
          void run("sleep", async () => {
            await cancelSleepTimer(deviceId);
            setSleep(null);
            setSleepUnknown(false);
          })
        }
        onWakeStart={(seconds) =>
          void run("wake", async () => {
            const timer = await setWakeTimer(deviceId, seconds);
            setWakesAt(onBrowserClock(timer.wakes_at, timer.server_time));
            setWakeUnknown(false);
          })
        }
        onWakeCancel={() =>
          void run("wake", async () => {
            await cancelWakeTimer(deviceId);
            setWakesAt(null);
            setWakeUnknown(false);
          })
        }
        alarmsPath="/alarms"
      />
      {hint && (
        <p className="ui-small" data-testid="sleep-timer-hint" aria-live="polite">
          {hint}
        </p>
      )}
    </div>
  );
}
