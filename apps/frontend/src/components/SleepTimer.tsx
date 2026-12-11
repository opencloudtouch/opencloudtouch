import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  cancelSleepTimer,
  getSleepTimer,
  setSleepTimer,
  type SleepTimer as Timer,
} from "../api/devices";
import { useToast } from "../contexts/ToastContext";
import { getDeviceActionError } from "../utils/apiErrors";

const PRESETS = [15, 30, 60, 90];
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
  const listId = useId();
  const hintId = useId();
  const [timer, setTimer] = useState<Timer | null>(null);
  const [value, setValue] = useState("");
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

  const minutes = parseMinutes(value);
  const invalid = value.trim() !== "" && minutes === null;
  const locked = disabled || zoneMember || busy;

  async function start() {
    if (minutes === null) return;
    setBusy(true);
    try {
      setTimer(await setSleepTimer(deviceId, minutes));
      setValue("");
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

  return (
    <div className="sleep-timer" data-testid="sleep-timer">
      {timer?.ends_at ? (
        <p className="ui-small" data-testid="sleep-timer-remaining" aria-live="polite">
          {t("sleepTimer.remaining", { time: remaining(timer.ends_at, now) })}
          {(timer.devices?.length ?? 0) > 1 &&
            ` ${t("sleepTimer.zone", { count: timer.devices?.length ?? 0 })}`}
          {timer.fading && ` ${t("sleepTimer.fading")}`}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={cancel}
            disabled={busy}
            data-testid="sleep-timer-cancel"
          >
            {t("sleepTimer.cancel")}
          </button>
        </p>
      ) : (
        <form
          className="ui-field"
          onSubmit={(e) => {
            e.preventDefault();
            void start();
          }}
        >
          <label htmlFor={`${listId}-input`}>{t("sleepTimer.label")}</label>
          <input
            id={`${listId}-input`}
            className="ui-input"
            type="text"
            inputMode="numeric"
            list={listId}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={t("sleepTimer.placeholder")}
            disabled={locked}
            aria-invalid={invalid}
            aria-describedby={hintId}
            data-testid="sleep-timer-input"
          />
          <datalist id={listId}>
            {PRESETS.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
          <button
            type="submit"
            className="btn btn-primary btn-sm"
            disabled={locked || minutes === null}
            data-testid="sleep-timer-start"
          >
            {t("sleepTimer.start")}
          </button>
          <span id={hintId} className={invalid ? "ui-field-error" : "ui-field-hint"}>
            {zoneMember
              ? t("sleepTimer.zoneMember")
              : invalid
                ? t("sleepTimer.invalid")
                : t("sleepTimer.hint")}
          </span>
        </form>
      )}
    </div>
  );
}
