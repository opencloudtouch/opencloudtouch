import { useCallback, useEffect, useRef, useState } from "react";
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
import { useActionToast } from "../hooks/useActionToast";
import LoadError from "./LoadError";
import TimerPills, { type TimerBusy } from "./TimerPills";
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
  const failure = useActionToast(deviceId);
  const [sleep, setSleep] = useState<(SleepTimer & { endsAt: number }) | null>(null);
  const [wakesAt, setWakesAt] = useState<number | null>(null);
  const [busy, setBusy] = useState<TimerBusy | null>(null);
  const busyRef = useRef(false); // a Retry in a toast keeps the state of its own render
  const [unread, setUnread] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => Date.now());

  /** The clock below only ticks while a timer runs, so each timer brings the current time. */
  const showSleep = useCallback((timer: SleepTimer) => {
    const endsAt = onBrowserClock(timer.ends_at, timer.server_time);
    setNow(Date.now());
    setSleep(endsAt === null ? null : { ...timer, endsAt });
  }, []);

  // Only the answers of the latest read count: the device may have changed, or Retry was tapped
  const readRef = useRef(0);
  const read = useCallback(() => {
    const id = ++readRef.current;
    const isLatest = () => readRef.current === id;
    // The controls stay usable when a read fails, but the page says that the state is unknown
    const failed = () => {
      if (isLatest()) setUnread(true);
    };
    setUnread(false);
    getSleepTimer(deviceId)
      .then((current) => isLatest() && showSleep(current))
      .catch(failed);
    getWakeTimer(deviceId)
      .then(
        (current) => isLatest() && setWakesAt(onBrowserClock(current.wakes_at, current.server_time))
      )
      .catch(failed);
  }, [deviceId, showSleep]);

  useEffect(() => {
    setSleep(null);
    setWakesAt(null);
    read();
    return () => {
      readRef.current += 1;
    };
  }, [read]);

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

  async function run(kind: TimerBusy, action: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    failure.close();
    setBusy(kind);
    try {
      await action();
    } catch (err) {
      const fallback = kind.endsWith("cancel") ? "timer.cancelFailed" : "timer.setFailed";
      failure.show(getDeviceActionError(t, err, fallback), "error", {
        action: { label: t("common.retry"), onClick: () => void run(kind, action) },
      });
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }

  const secondsUntil = (endsAt: number, from: number) =>
    Math.max(0, Math.round((endsAt - from) / 1000));
  const remainingSeconds = sleep ? secondsUntil(sleep.endsAt, now) : null;
  const sleepRef = useRef(sleep); // a Retry adds to what is left when it is pressed
  sleepRef.current = sleep;
  const fading = sleep !== null && (sleep.fading || (remainingSeconds ?? Infinity) <= FADE_SECONDS);

  // what the pills do not show: why the sleep pill is locked, the zone the timer runs for, the fade
  const hints = [
    zoneMember ? t("sleepTimer.zoneMember") : null,
    sleep?.ends_at && (sleep.devices?.length ?? 0) > 1
      ? t("sleepTimer.zone", { count: sleep.devices?.length ?? 0 })
      : null,
    fading ? t("sleepTimer.fading") : null,
  ].filter((line) => line !== null);

  return (
    <div className="sleep-timer" data-testid="sleep-timer" ref={rootRef}>
      <TimerPills
        sleepRemaining={remainingSeconds}
        sleepFading={fading}
        wakeAt={wakesAt}
        sleepDisabled={zoneMember}
        busy={busy}
        onSleepStart={(minutes) =>
          void run("sleep-start", async () => showSleep(await setSleepTimer(deviceId, minutes)))
        }
        onSleepExtend={() =>
          void run("sleep-extend", async () => {
            const endsAt = sleepRef.current?.endsAt ?? 0;
            const minutes = Math.ceil(secondsUntil(endsAt, Date.now()) / 60) + 15;
            showSleep(await setSleepTimer(deviceId, minutes));
          })
        }
        onSleepCancel={() =>
          void run("sleep-cancel", async () => {
            await cancelSleepTimer(deviceId);
            setSleep(null);
          })
        }
        onWakeStart={(seconds) =>
          void run("wake-start", async () => {
            const timer = await setWakeTimer(deviceId, seconds);
            setWakesAt(onBrowserClock(timer.wakes_at, timer.server_time));
          })
        }
        onWakeCancel={() =>
          void run("wake-cancel", async () => {
            await cancelWakeTimer(deviceId);
            setWakesAt(null);
          })
        }
        alarmsPath="/alarms"
      />
      {hints.length > 0 && (
        <div className="tm-hints ui-small" data-testid="sleep-timer-hint" aria-live="polite">
          {hints.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}
      {unread && (
        <div className="tm-unread">
          <LoadError
            variant="inline"
            message={t("timer.readFailed")}
            onRetry={() => {
              rootRef.current?.querySelector("fieldset")?.focus(); // the message goes away
              read();
            }}
          />
        </div>
      )}
    </div>
  );
}
