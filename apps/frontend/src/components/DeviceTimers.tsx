import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  cancelSleepTimer,
  getSleepTimer,
  setSleepTimer,
  type SleepTimer as Timer,
} from "../api/devices";
import { useToast } from "../contexts/ToastContext";
import TimerPills from "./TimerPills";
import { getDeviceActionError } from "../utils/apiErrors";

const MAX_MINUTES = 240;

/** Whole minutes 1-240 from the input, else null. */
export function parseMinutes(value: string): number | null {
  const text = value.trim();
  if (!/^\d+$/.test(text)) return null;
  const minutes = Number(text);
  return minutes >= 1 && minutes <= MAX_MINUTES ? minutes : null;
}

function remaining(endsAt: string, now: number): string {
  const seconds = Math.max(0, Math.round((Date.parse(endsAt) - now) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

interface Props {
  deviceId: string;
  /** Offline or in standby: nothing to switch off. */
  disabled: boolean;
  /** Zone members follow the master's timer. */
  zoneMember: boolean;
}

/**
 * Sleep timer: OCT keeps it, the speaker has none. Pick a preset from the list or type any
 * whole number of minutes (1-240).
 */
export default function SleepTimer({ deviceId, disabled, zoneMember }: Props) {
  const { t } = useTranslation();
  const { show: showToast } = useToast();
  const [timer, setTimer] = useState<Timer | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    setTimer(null);
    getSleepTimer(deviceId)
      .then((current) => alive && setTimer(current.ends_at ? current : null))
      .catch(() => undefined); // the control stays usable; setting reports errors
    return () => {
      alive = false;
    };
  }, [deviceId]);

  useEffect(() => {
    if (!timer?.ends_at) return;
    const tick = window.setInterval(() => {
      setNow(Date.now());
      if (Date.parse(timer.ends_at ?? "") <= Date.now()) setTimer(null);
    }, 1000);
    return () => window.clearInterval(tick);
  }, [timer]);

  const locked = disabled || zoneMember || busy;

  async function start(minutes: number) {
    setBusy(true);
    try {
      setTimer(await setSleepTimer(deviceId, minutes));
    } catch (err) {
      showToast(getDeviceActionError(t, err, "errors.unknown"), "error");
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    setBusy(true);
    try {
      await cancelSleepTimer(deviceId);
      setTimer(null);
    } catch (err) {
      showToast(getDeviceActionError(t, err, "errors.unknown"), "error");
    } finally {
      setBusy(false);
    }
  }

  const remainingSeconds = timer?.ends_at
    ? Math.max(0, Math.round((Date.parse(timer.ends_at) - now) / 1000))
    : null;

  return (
    <div
      className="sleep-timer"
      data-testid="sleep-timer"
      title={zoneMember ? t("sleepTimer.zoneMember") : undefined}
    >
      <TimerPills
        sleepRemaining={remainingSeconds}
        wakeAt={null}
        disabled={locked}
        onSleepStart={(minutes) => void start(minutes)}
        onSleepExtend={() =>
          timer?.ends_at && void start(Math.ceil((remainingSeconds ?? 0) / 60) + 15)
        }
        onSleepCancel={() => void cancel()}
        alarmsPath="/alarms"
      />
      {timer?.ends_at && (
        <p className="ui-small" data-testid="sleep-timer-remaining" aria-live="polite">
          {t("sleepTimer.remaining", { time: remaining(timer.ends_at, now) })}
          {(timer.devices?.length ?? 0) > 1 &&
            ` ${t("sleepTimer.zone", { count: timer.devices?.length ?? 0 })}`}
          {timer.fading && ` ${t("sleepTimer.fading")}`}
        </p>
      )}
    </div>
  );
}
