/**
 * Alarm editor ("Wecker bearbeiten" / "Neuer Wecker"): an own view, the alarm list is hidden while
 * it is open. The big time comes first, then one summary row per setting (label left, value
 * right); a row opens in place, one at a time. One alarm can play on several speakers: each plays
 * its own preset of the chosen slot. Deleting asks inline, never in a dialog on top of the view.
 */
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { AlarmIn } from "../api/alarms";
import { getErrorMessage } from "../api/types";
import { Icon } from "../components/Icon";
import {
  DURATIONS,
  PRESETS,
  REPEATS,
  REPEAT_DAYS,
  WEEKDAYS,
  browserZone,
  joinNames,
  nextOnce,
  pad,
  repeatOf,
  usePresetNames,
  weekday,
  useOfflineIds,
  type Device,
  type Repeat,
} from "./alarmUtils";

const HOURS = Array.from({ length: 24 }, (_, i) => pad(i));
const MINUTES = Array.from({ length: 60 }, (_, i) => pad(i));
type Row = "repeat" | "speakers" | "preset" | "duration";

/** A setting as one line: label, current value, chevron; opens its panel right below. */
function SummaryRow({
  id,
  label,
  value,
  open,
  onToggle,
  invalid,
  children,
}: Readonly<{
  id: Row;
  label: string;
  value: string;
  open: boolean;
  onToggle: () => void;
  invalid?: boolean;
  children: ReactNode;
}>) {
  const baseId = useId();
  return (
    <div className={`al-sum${open ? " al-sum--open" : ""}`}>
      <button
        type="button"
        className="al-sum-row"
        aria-expanded={open}
        aria-controls={`${baseId}-panel`}
        onClick={onToggle}
        data-testid={`alarm-row-${id}`}
      >
        <span className="al-sum-k" id={`${baseId}-label`}>
          {label}
        </span>
        <span className={`al-sum-v${invalid ? " al-sum-v--invalid" : ""}`}>{value}</span>
        <span className="al-sum-chev" aria-hidden="true">
          {open ? Icon.ChevronDown(18) : Icon.ChevronRight(18)}
        </span>
      </button>
      {open && (
        <div
          className="al-panel"
          id={`${baseId}-panel`}
          role="group"
          aria-labelledby={`${baseId}-label`}
        >
          {children}
        </div>
      )}
    </div>
  );
}

export default function AlarmEditor({
  initial,
  isNew,
  devices,
  onSave,
  onCancel,
  onDelete,
  deleteSummary,
}: Readonly<{
  initial: AlarmIn;
  isNew: boolean;
  devices: Device[];
  onSave: (alarm: AlarmIn) => Promise<void>;
  onCancel: () => void;
  /** Only when an existing alarm is edited. */
  onDelete?: () => Promise<void>;
  /** What the delete confirmation names: "Mon, Tue, Preset 2 on Kitchen". */
  deleteSummary?: { when: string; preset: string; device: string };
}>) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const [alarm, setAlarm] = useState(initial);
  const [repeat, setRepeat] = useState<Repeat>(() => repeatOf(initial.days ?? []));
  const [open, setOpen] = useState<Row | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const cancelDeleteRef = useRef<HTMLButtonElement>(null);
  const deleteRef = useRef<HTMLButtonElement>(null);
  const confirmId = useId();
  const raiseId = useId();

  const set = (change: Partial<AlarmIn>) => setAlarm((a) => ({ ...a, ...change }));
  const days = alarm.days ?? [];
  const chosen = devices.filter((d) => alarm.device_ids.includes(d.device_id));
  // a speaker that OCT no longer knows stays in the alarm until it is unticked
  const unknown = alarm.device_ids.filter((id) => !devices.some((d) => d.device_id === id));
  const names = usePresetNames(alarm.device_ids);
  const offlineIds = useOfflineIds(devices.map((d) => d.device_id));
  const offlineChosen = chosen.filter((d) => offlineIds.has(d.device_id));
  const noSpeaker = alarm.device_ids.length === 0;
  const noDay = repeat === "custom" && days.length === 0;

  useEffect(() => {
    if (confirming) cancelDeleteRef.current?.focus();
  }, [confirming]);

  const toggleRow = (row: Row) => setOpen((o) => (o === row ? null : row));
  const chooseRepeat = (choice: Repeat) => {
    setRepeat(choice);
    if (choice !== "custom") set({ days: REPEAT_DAYS[choice] });
  };
  const toggleDay = (day: number) =>
    set({
      days: days.includes(day)
        ? days.filter((d) => d !== day)
        : [...days, day].sort((a, b) => a - b),
    });
  // kept in the order of the speaker list, so the list and the editor name them alike
  const order = (id: string) => {
    const i = devices.findIndex((d) => d.device_id === id);
    return i < 0 ? devices.length : i;
  };
  const toggleDevice = (id: string) =>
    set({
      device_ids: alarm.device_ids.includes(id)
        ? alarm.device_ids.filter((d) => d !== id)
        : [...alarm.device_ids, id].sort((a, b) => order(a) - order(b)),
    });

  const repeatValue =
    repeat === "custom" && days.length > 0
      ? days.map((d) => weekday(d, lang)).join(", ")
      : t(`alarms.repeatChoice.${repeat}`);
  const speakerValue = noSpeaker
    ? t("alarms.noSpeaker")
    : joinNames([...chosen.map((d) => d.name), ...unknown], lang);
  const single = alarm.device_ids.length === 1 ? alarm.device_ids[0] : undefined;
  const singleStation = single ? names[single]?.[alarm.preset] : undefined;
  let presetValue = t("alarms.presetNo", { n: alarm.preset });
  if (alarm.device_ids.length > 1) presetValue = t("alarms.presetNoPerDevice", { n: alarm.preset });
  else if (singleStation)
    presetValue = t("alarms.presetNoNamed", { n: alarm.preset, station: singleStation });
  const durationValue =
    alarm.duration == null ? t("alarms.never") : t("alarms.minutesShort", { n: alarm.duration });

  /** "Kitchen: Radio Paradise · Bath: empty" (one speaker: just the station). */
  const stationsOf = (n: number) => {
    const parts = chosen.flatMap((d) => {
      const slots = names[d.device_id];
      if (!slots) return [];
      const station = slots[n] ?? t("alarms.slotEmpty");
      return [chosen.length > 1 ? t("alarms.stationOn", { name: d.name, station }) : station];
    });
    return parts.join(" · ");
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSave({ ...alarm, time_zone: browserZone() });
    } catch (err) {
      setError(getErrorMessage(err));
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (!onDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await onDelete();
    } catch (err) {
      setDeleteError(getErrorMessage(err));
      setDeleting(false);
    }
  }

  return (
    <form
      className="al-editor"
      onSubmit={(e) => void submit(e)}
      data-testid="alarm-form"
      aria-labelledby={`${raiseId}-title`}
    >
      <h1 className="ui-h1" id={`${raiseId}-title`}>
        {t(isNew ? "alarms.newTitle" : "alarms.editTitle")}
      </h1>

      <fieldset className="al-timefield">
        <legend className="visually-hidden">{t("alarms.time")}</legend>
        <div className="al-time-in">
          <select
            className="ui-select"
            aria-label={t("alarms.hour")}
            value={alarm.time.slice(0, 2)}
            onChange={(e) => set({ time: `${e.target.value}:${alarm.time.slice(3, 5)}` })}
            data-testid="alarm-time-hour"
          >
            {HOURS.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </select>
          <span aria-hidden="true">:</span>
          <select
            className="ui-select"
            aria-label={t("alarms.minute")}
            value={alarm.time.slice(3, 5)}
            onChange={(e) => set({ time: `${alarm.time.slice(0, 2)}:${e.target.value}` })}
            data-testid="alarm-time-minute"
          >
            {MINUTES.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>
      </fieldset>

      <div className="al-sumlist">
        <SummaryRow
          id="repeat"
          label={t("alarms.repeat")}
          value={repeatValue}
          open={open === "repeat"}
          onToggle={() => toggleRow("repeat")}
          invalid={noDay}
        >
          {REPEATS.map((choice) => (
            <label key={choice} className="al-option">
              <input
                type="radio"
                className="al-radio"
                name={`${raiseId}-repeat`}
                checked={repeat === choice}
                onChange={() => chooseRepeat(choice)}
                data-testid={`alarm-repeat-${choice}`}
              />
              <span className="al-option-text">
                <span>{t(`alarms.repeatChoice.${choice}`)}</span>
                {choice === "once" && (
                  <span className="ui-field-hint" data-testid="alarm-once-line">
                    {t("alarms.onceShort", { date: nextOnce(alarm.time, lang) })}
                  </span>
                )}
                {(choice === "workdays" || choice === "weekend") && (
                  <span className="ui-field-hint">
                    {choice === "workdays"
                      ? `${weekday(0, lang)}–${weekday(4, lang)}`
                      : `${weekday(5, lang)}, ${weekday(6, lang)}`}
                  </span>
                )}
              </span>
            </label>
          ))}
          {repeat === "custom" && (
            <div className="al-custom">
              <div className="al-daybar">
                {WEEKDAYS.map((day) => (
                  <button
                    key={day}
                    type="button"
                    className="al-chip al-chip--btn"
                    aria-pressed={days.includes(day)}
                    aria-label={weekday(day, lang, "long")}
                    onClick={() => toggleDay(day)}
                    data-testid={`alarm-day-${day}`}
                  >
                    {weekday(day, lang)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </SummaryRow>
        {noDay && (
          <p className="ui-field-error al-row-error" role="alert">
            {Icon.Alert(16)}
            {t("alarms.daysRequired")}
          </p>
        )}

        <SummaryRow
          id="speakers"
          label={t("alarms.speakers")}
          value={speakerValue}
          open={open === "speakers"}
          onToggle={() => toggleRow("speakers")}
          invalid={noSpeaker}
        >
          {devices.map((d) => {
            const offline = offlineIds.has(d.device_id);
            return (
              <label key={d.device_id} className="al-option">
                <input
                  type="checkbox"
                  className="ui-check"
                  checked={alarm.device_ids.includes(d.device_id)}
                  onChange={() => toggleDevice(d.device_id)}
                  data-testid={`alarm-device-${d.device_id}`}
                />
                <span className="al-option-text">
                  <span className="al-option-name">{d.name}</span>
                  {offline && (
                    <span className="ui-field-hint">
                      {t("alarms.offlineHint", { name: d.name })}
                    </span>
                  )}
                </span>
                {offline && (
                  <span className="ui-badge ui-badge--warning ui-badge--small">
                    <span className="ui-badge-icon" aria-hidden="true">
                      {Icon.WifiOff(12)}
                    </span>
                    <span>{t("alarms.offline")}</span>
                  </span>
                )}
              </label>
            );
          })}
        </SummaryRow>
        {noSpeaker && (
          <p className="ui-field-error al-row-error" role="alert">
            {Icon.Alert(16)}
            {t("alarms.speakerRequired")}
          </p>
        )}

        <SummaryRow
          id="preset"
          label={t("alarms.preset")}
          value={presetValue}
          open={open === "preset"}
          onToggle={() => toggleRow("preset")}
        >
          {alarm.device_ids.length > 1 && (
            <p className="ui-field-hint al-panel-hint">{t("alarms.presetPerDeviceHint")}</p>
          )}
          {PRESETS.map((n) => {
            const stations = stationsOf(n);
            return (
              <label key={n} className="al-option">
                <input
                  type="radio"
                  className="al-radio"
                  name={`${raiseId}-preset`}
                  checked={alarm.preset === n}
                  onChange={() => set({ preset: n })}
                  data-testid={`alarm-preset-${n}`}
                />
                <span className="al-option-text">
                  <span>{t("alarms.presetN", { n })}</span>
                  {stations && <span className="ui-field-hint">{stations}</span>}
                </span>
              </label>
            );
          })}
        </SummaryRow>

        <SummaryRow
          id="duration"
          label={t("alarms.turnOffAfter")}
          value={durationValue}
          open={open === "duration"}
          onToggle={() => toggleRow("duration")}
        >
          <div className="al-seg5">
            {DURATIONS.map((minutes) => (
              <button
                key={minutes}
                type="button"
                className="al-dur"
                aria-pressed={alarm.duration === minutes}
                aria-label={t("timer.minutes", { value: minutes })}
                onClick={() => set({ duration: minutes })}
                data-testid={`alarm-duration-${minutes}`}
              >
                {minutes}
              </button>
            ))}
            <button
              type="button"
              className="al-dur"
              aria-pressed={alarm.duration == null}
              onClick={() => set({ duration: null })}
              data-testid="alarm-duration-none"
            >
              {t("alarms.never")}
            </button>
          </div>
          <p className="ui-field-hint al-panel-hint">
            {alarm.duration == null
              ? t("alarms.durationHintNone")
              : t("alarms.durationHint", { n: alarm.duration })}
          </p>
        </SummaryRow>

        <label className="al-switch al-switch--row al-sum-switch">
          <span className="al-switch-text al-switch-text--start">
            <span className="al-switch-label" id={`${raiseId}-label`}>
              {t("alarms.raiseVolume")}
            </span>
            <span className="ui-field-hint" id={`${raiseId}-hint`}>
              {t(alarm.raise_volume ? "alarms.raiseVolumeHint" : "alarms.raiseVolumeHintOff")}
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            aria-labelledby={`${raiseId}-label`}
            aria-describedby={`${raiseId}-hint`}
            checked={alarm.raise_volume ?? false}
            onChange={(e) => set({ raise_volume: e.target.checked })}
            data-testid="alarm-raise"
          />
        </label>
      </div>

      {open !== "speakers" &&
        offlineChosen.map((d) => (
          <p key={d.device_id} className="al-warnline" data-testid="alarm-offline-warning">
            {Icon.Alert(16)}
            <span>{t("alarms.offlineHint", { name: d.name })}</span>
          </p>
        ))}

      {error && (
        <p className="ui-field-error" role="alert">
          {error}
        </p>
      )}
      <div className="al-actions al-actions--split">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={onCancel}
          data-testid="alarm-cancel"
        >
          {t("common.cancel")}
        </button>
        <button
          type="submit"
          className="btn btn-primary"
          disabled={busy || noDay || noSpeaker}
          aria-busy={busy}
          data-testid="alarm-save"
        >
          {busy && <span className="ui-spin">{Icon.Loader(18)}</span>}
          {t(busy ? "alarms.saving" : "alarms.save")}
        </button>
      </div>

      {onDelete && (
        <>
          <hr className="al-divider" />
          {confirming ? (
            <div
              className="al-confirm"
              role="group"
              aria-labelledby={`${confirmId}-title`}
              aria-describedby={`${confirmId}-text`}
              data-testid="alarm-delete-confirm"
            >
              <p className="al-confirm-title" id={`${confirmId}-title`}>
                {t("alarms.deleteTitle", { time: initial.time })}
              </p>
              <p className="ui-field-hint" id={`${confirmId}-text`}>
                {deleteSummary && t("alarms.deleteWarning", deleteSummary)}
              </p>
              {deleteError && (
                <p className="ui-field-error" role="alert">
                  {deleteError}
                </p>
              )}
              <div className="al-actions al-actions--split">
                <button
                  type="button"
                  ref={cancelDeleteRef}
                  className="btn btn-secondary"
                  onClick={() => {
                    setConfirming(false);
                    setDeleteError(null);
                    requestAnimationFrame(() => deleteRef.current?.focus());
                  }}
                  data-testid="alarm-delete-cancel"
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={deleting}
                  aria-busy={deleting}
                  onClick={() => void confirmDelete()}
                  data-testid="alarm-delete-yes"
                >
                  {deleting && <span className="ui-spin">{Icon.Loader(18)}</span>}
                  {t("alarms.deleteConfirm")}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              ref={deleteRef}
              className="btn btn-danger-outline al-delete"
              onClick={() => setConfirming(true)}
              data-testid="alarm-delete"
            >
              {Icon.Trash(18)}
              {t("alarms.deleteAlarm")}
            </button>
          )}
        </>
      )}
    </form>
  );
}
