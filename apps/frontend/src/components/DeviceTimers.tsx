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

/**
 * Sleep timer and wake timer of one speaker. OCT keeps both (the speaker has none); neither
 * depends on the state of the speaker. Recurring wake-ups live on the alarm page.
 */
export default function DeviceTimers({ deviceId, zoneMember }: Props) {
  const { t } = useTranslation();
  const { show: showToast } = useToast();
  const [sleep, setSleep] = useState<SleepTimer | null>(null);
  const [wakesAt, setWakesAt] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    setSleep(null);
    setWakesAt(null);
    // the controls stay usable when a read fails; setting reports errors
    getSleepTimer(deviceId)
      .then((current) => alive && setSleep(current.ends_at ? current : null))
      .catch(() => undefined);
    getWakeTimer(deviceId)
      .then(
        (current) => alive && setWakesAt(current.wakes_at ? Date.parse(current.wakes_at) : null)
      )
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [deviceId]);

  const running = sleep?.ends_at != null || wakesAt !== null;
  useEffect(() => {
    if (!running) return;
    const tick = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (sleep?.ends_at && Date.parse(sleep.ends_at) <= current) setSleep(null);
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
    run(async () => setSleep(await setSleepTimer(deviceId, minutes)));
  const remainingSeconds = sleep?.ends_at
    ? Math.max(0, Math.round((Date.parse(sleep.ends_at) - now) / 1000))
    : null;

  // only what the pills do not show: the zone the timer runs for and the final fade
  const hint = sleep?.ends_at
    ? [
        (sleep.devices?.length ?? 0) > 1
          ? t("sleepTimer.zone", { count: sleep.devices?.length ?? 0 })
          : null,
        sleep.fading ? t("sleepTimer.fading") : null,
      ]
        .filter(Boolean)
        .join(" ")
    : "";

  return (
    <div
      className="sleep-timer"
      data-testid="sleep-timer"
      title={zoneMember ? t("sleepTimer.zoneMember") : undefined}
    >
      <TimerPills
        sleepRemaining={remainingSeconds}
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
            setWakesAt(timer.wakes_at ? Date.parse(timer.wakes_at) : null);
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
