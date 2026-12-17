import { useEffect, useState } from "react";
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

/** OCT fades over the last minute (backend FADE_SECONDS); the timer is not read again then. */
const FADE_SECONDS = 60;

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
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  /** The clock below only ticks while a timer runs, so each timer brings the current time. */
  const showSleep = (timer: SleepTimer) => {
    const endsAt = onBrowserClock(timer.ends_at, timer.server_time);
    setNow(Date.now());
    setSleep(endsAt === null ? null : { ...timer, endsAt });
  };

  useEffect(() => {
    let alive = true;
    setSleep(null);
    setWakesAt(null);
    // the controls stay usable when a read fails; setting reports errors
    getSleepTimer(deviceId)
      .then((current) => alive && showSleep(current))
      .catch(() => undefined);
    getWakeTimer(deviceId)
      .then((current) => alive && setWakesAt(onBrowserClock(current.wakes_at, current.server_time)))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [deviceId]);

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

  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } catch (err) {
      showToast(getDeviceActionError(t, err, "errors.unknown"), "error");
    } finally {
      setBusy(false);
    }
  }

  const startSleep = (minutes: number) =>
    run(async () => showSleep(await setSleepTimer(deviceId, minutes)));
  const remainingSeconds = sleep ? Math.max(0, Math.round((sleep.endsAt - now) / 1000)) : null;
  const fading = sleep !== null && (sleep.fading || (remainingSeconds ?? Infinity) <= FADE_SECONDS);

  // what the pills do not show: why the sleep pill is locked, the zone the timer runs for, the fade
  const hint = [
    zoneMember ? t("sleepTimer.zoneMember") : null,
    sleep?.ends_at && (sleep.devices?.length ?? 0) > 1
      ? t("sleepTimer.zone", { count: sleep.devices?.length ?? 0 })
      : null,
    fading ? t("sleepTimer.fading") : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="sleep-timer" data-testid="sleep-timer">
      <TimerPills
        sleepRemaining={remainingSeconds}
        sleepFading={fading}
        wakeAt={wakesAt}
        sleepDisabled={zoneMember || busy}
        wakeDisabled={busy}
        onSleepStart={(minutes) => void startSleep(minutes)}
        onSleepExtend={() => void startSleep(Math.ceil((remainingSeconds ?? 0) / 60) + 15)}
        onSleepCancel={() =>
          void run(async () => {
            await cancelSleepTimer(deviceId);
            setSleep(null);
          })
        }
        onWakeStart={(seconds) =>
          void run(async () => {
            const timer = await setWakeTimer(deviceId, seconds);
            setWakesAt(onBrowserClock(timer.wakes_at, timer.server_time));
          })
        }
        onWakeCancel={() =>
          void run(async () => {
            await cancelWakeTimer(deviceId);
            setWakesAt(null);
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
