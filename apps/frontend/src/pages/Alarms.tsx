/**
 * Alarms ("Wecker", Milestone 13): kept by OCT, the speakers have none. At the time OCT wakes the
 * speaker on a preset; it keeps its own volume, optionally rising slowly from quiet, and goes
 * back to standby after the chosen duration. An alarm rings in the time zone of the browser it was
 * saved in; one from before that rings in the OCT server's time zone until it is saved again. The
 * page shows every alarm in the browser's time.
 */
import { useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getDevicePresets } from "../api/presets";
import ConfirmDialog from "../components/ConfirmDialog";
import { useDevices } from "../hooks/useDevices";
import {
  createAlarm,
  deleteAlarm,
  listAlarms,
  updateAlarm,
  type Alarm,
  type AlarmIn,
} from "../api/alarms";
import { getErrorMessage } from "../api/types";
import { Icon } from "../components/Icon";
import "./Diagnostics.css";
import "./Alarms.css";
import { usePageTitle } from "../hooks/usePageTitle";

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
const PRESETS = [1, 2, 3, 4, 5, 6];
const DURATIONS = [15, 30, 60, 90] as const;
const pad = (n: number) => String(n).padStart(2, "0");
const HOURS = Array.from({ length: 24 }, (_, i) => pad(i));
const MINUTES = Array.from({ length: 60 }, (_, i) => pad(i));
type Device = { device_id: string; name: string };
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Short weekday name, 0 = Monday (1 Jan 2024 was a Monday). */
const weekday = (day: number, language: string) =>
  new Intl.DateTimeFormat(language, { weekday: "short" }).format(new Date(2024, 0, 1 + day));

function toInput(alarm: Alarm): AlarmIn {
  const { device_id, time, days, preset, duration, raise_volume, enabled, time_zone } = alarm;
  return { device_id, time, days, preset, duration, raise_volume, enabled, time_zone };
}

/**
 * Time and weekdays of an alarm in the browser's time. `next_run_at` comes from the server with
 * the wall clock and offset of the alarm's zone, so no zone (and no server in UTC) is assumed.
 */
function inBrowserTime({ time, days = [], time_zone, next_run_at }: Alarm) {
  if (!next_run_at || time_zone === browserZone()) return { time, days };
  const at = new Date(next_run_at);
  const twoDigits = (n: number) => String(n).padStart(2, "0");
  // around midnight the weekday differs: the calendar day here minus the one in the alarm's zone
  const shift =
    (Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()) -
      Date.parse(next_run_at.slice(0, 10))) /
    86_400_000;
  return {
    time: `${twoDigits(at.getHours())}:${twoDigits(at.getMinutes())}`,
    days: days.map((day) => (day + shift + 7) % 7).sort((a, b) => a - b),
  };
}

/** Station names of a speaker's presets by slot; empty while unknown (the label is then "Preset n"). */
function usePresetNames(deviceId: string): Record<number, string> {
  const { data } = useQuery({
    queryKey: ["presets", deviceId],
    queryFn: () => getDevicePresets(deviceId),
    enabled: deviceId !== "",
    staleTime: 60_000,
    retry: false,
  });
  const names: Record<number, string> = {};
  for (const preset of Array.isArray(data) ? data : []) {
    if (preset.station_name) names[preset.preset_number] = preset.station_name;
  }
  return names;
}

/** "Preset 2 · Radio Paradise", or "Preset 2" while the names are unknown. */
const presetLabel = (t: TFunction, n: number, names: Record<number, string>) =>
  names[n] ? `${t("alarms.presetN", { n })} · ${names[n]}` : t("alarms.presetN", { n });

function AlarmForm({
  initial,
  devices,
  onSave,
  onCancel,
}: Readonly<{
  initial: AlarmIn;
  devices: Device[];
  onSave: (alarm: AlarmIn) => Promise<void>;
  onCancel: () => void;
}>) {
  const { t, i18n } = useTranslation();
  const [alarm, setAlarm] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<AlarmIn>) => setAlarm((a) => ({ ...a, ...change }));
  const names = usePresetNames(alarm.device_id);
  const raiseId = useId();
  const days = alarm.days ?? [];
  const toggleDay = (day: number) =>
    set({
      days: days.includes(day)
        ? days.filter((d) => d !== day)
        : [...days, day].sort((a, b) => a - b),
    });

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSave({ ...alarm, time_zone: browserZone() });
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="ui-card al-form" onSubmit={(e) => void submit(e)} data-testid="alarm-form">
      <label className="ui-field">
        <span className="ui-label">{t("alarms.speaker")}</span>
        <select
          className="ui-select"
          value={alarm.device_id}
          onChange={(e) => set({ device_id: e.target.value })}
          data-testid="alarm-device"
        >
          {devices.map((d) => (
            <option key={d.device_id} value={d.device_id}>
              {d.name}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="ui-field al-timefield">
        <legend className="ui-label">{t("alarms.time")}</legend>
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
      <fieldset className="ui-field al-days">
        <legend className="ui-label">{t("alarms.days")}</legend>
        <div className="al-daybar">
          {WEEKDAYS.map((day) => (
            <label key={day} className="al-day">
              <input
                type="checkbox"
                className="al-day-in"
                checked={days.includes(day)}
                onChange={() => toggleDay(day)}
                data-testid={`alarm-day-${day}`}
              />
              <span className="al-chip">{weekday(day, i18n.language)}</span>
            </label>
          ))}
        </div>
        <span className="ui-field-hint">{t("alarms.daysHint")}</span>
      </fieldset>
      <label className="ui-field">
        <span className="ui-label">{t("alarms.preset")}</span>
        <select
          className="ui-select"
          value={alarm.preset}
          onChange={(e) => set({ preset: Number(e.target.value) })}
          data-testid="alarm-preset"
        >
          {PRESETS.map((n) => (
            <option key={n} value={n}>
              {presetLabel(t, n, names)}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="ui-field al-durations">
        <legend className="ui-label">{t("alarms.duration")}</legend>
        <div className="al-daybar">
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
              {t("timer.minutes", { value: minutes })}
            </button>
          ))}
          <button
            type="button"
            className="al-dur"
            aria-pressed={alarm.duration == null}
            aria-label={t("alarms.unlimited")}
            onClick={() => set({ duration: null })}
            data-testid="alarm-duration-none"
          >
            ∞
          </button>
        </div>
        <span className="ui-field-hint">
          {alarm.duration == null ? t("alarms.durationHintNone") : t("alarms.durationHint")}
        </span>
      </fieldset>
      <label className="al-switch al-switch--row">
        <span className="al-switch-text al-switch-text--start">
          <span className="al-switch-label" id={`${raiseId}-label`}>
            {t("alarms.raiseVolume")}
          </span>
          <span className="ui-field-hint" id={`${raiseId}-hint`}>
            {t("alarms.raiseVolumeHint")}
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
      {error && (
        <p className="ui-field-error" role="alert">
          {error}
        </p>
      )}
      <div className="al-actions">
        <button
          type="submit"
          className="btn btn-primary btn-sm"
          disabled={busy}
          aria-busy={busy}
          data-testid="alarm-save"
        >
          {t("alarms.save")}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onCancel}>
          {t("common.cancel")}
        </button>
      </div>
    </form>
  );
}

function AlarmRow({
  alarm,
  deviceName,
  serverZone,
  onToggle,
  onEdit,
  onDelete,
}: Readonly<{
  alarm: Alarm;
  deviceName: string;
  /** For an alarm without a time zone. */
  serverZone: string;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}>) {
  const { t, i18n } = useTranslation();
  const names = usePresetNames(alarm.device_id);
  const { time, days } = inBrowserTime(alarm);
  const lasts =
    alarm.duration == null
      ? t("alarms.playsUnlimited")
      : t("alarms.playsFor", { minutes: alarm.duration });
  return (
    <li className={`al-item${alarm.enabled ? "" : " al-item--off"}`} data-testid="alarm-item">
      <div className="al-head">
        <span className="al-time" data-testid="alarm-time-of-day">
          {time}
        </span>
        <label className="al-switch">
          <span className="al-switch-text">
            <span className="al-switch-label" id={`al-sw-${alarm.id}`}>
              {t("alarms.enabled")}
            </span>
            <span className="ui-field-hint" id={`al-hint-${alarm.id}`}>
              {t(alarm.enabled ? "alarms.enabledHint.on" : "alarms.enabledHint.off")}
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            aria-labelledby={`al-sw-${alarm.id}`}
            aria-describedby={`al-hint-${alarm.id}`}
            checked={alarm.enabled ?? true}
            onChange={onToggle}
            data-testid="alarm-enabled"
          />
        </label>
      </div>
      <div className="al-body">
        {days.length === 0 ? (
          <span className="al-once">{t("alarms.once")}</span>
        ) : (
          <ul className="al-daybar al-daybar--read" aria-label={t("alarms.days")}>
            {WEEKDAYS.map((day) => (
              <li
                key={day}
                className="al-chip"
                data-on={days.includes(day)}
                aria-current={days.includes(day) ? "true" : undefined}
              >
                {weekday(day, i18n.language)}
              </li>
            ))}
          </ul>
        )}
        <ul className="al-facts" data-testid="alarm-facts">
          <li className="al-fact--main">{presetLabel(t, alarm.preset, names)}</li>
          <li>{lasts}</li>
          {alarm.raise_volume && <li>{t("alarms.raiseVolume")}</li>}
          <li>{deviceName}</li>
        </ul>
        {!alarm.time_zone && (
          <span className="ui-small" data-testid="alarm-server-time">
            {t("alarms.serverTime", { zone: serverZone })}
          </span>
        )}
        <span
          className="ui-small al-result"
          data-testid="alarm-result"
          data-result={alarm.last_result ?? "never"}
        >
          {alarm.last_run_at
            ? t(`alarms.result.${alarm.last_result ?? "running"}`, {
                when: new Date(alarm.last_run_at).toLocaleString(i18n.language),
              })
            : t("alarms.result.never")}
        </span>
      </div>
      <div className="al-actions">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={onEdit}
          aria-label={t("alarms.editAria", { time })}
          data-testid="alarm-edit"
        >
          {t("alarms.edit")}
        </button>
        <button
          type="button"
          className="btn btn-danger-outline btn-sm"
          onClick={onDelete}
          aria-label={t("alarms.deleteAria", { time })}
          data-testid="alarm-delete"
        >
          {t("alarms.delete")}
        </button>
      </div>
    </li>
  );
}

export default function Alarms() {
  const { t } = useTranslation();
  usePageTitle(t("alarms.title"));
  const queryClient = useQueryClient();
  const { data: devices = [] } = useDevices();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["alarms"],
    queryFn: listAlarms,
  });
  const [editing, setEditing] = useState<{ id: number | null; alarm: AlarmIn } | null>(null);
  const [deleting, setDeleting] = useState<Alarm | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const reload = () => queryClient.invalidateQueries({ queryKey: ["alarms"] });
  const nameOf = (id: string) => devices.find((d) => d.device_id === id)?.name ?? id;

  async function save(alarm: AlarmIn) {
    if (editing?.id == null) await createAlarm(alarm);
    else await updateAlarm(editing.id, alarm);
    setEditing(null);
    setStatus({ ok: true, text: t("alarms.saved") });
    await reload();
  }

  async function run(action: () => Promise<unknown>, done: string) {
    setStatus(null);
    try {
      await action();
      setStatus({ ok: true, text: done });
    } catch (err) {
      setStatus({ ok: false, text: getErrorMessage(err) });
    }
    await reload();
  }

  const newAlarm = (): AlarmIn => ({
    device_id: devices[0]?.device_id ?? "",
    time: "07:00",
    days: [],
    preset: 1,
    duration: null,
    raise_volume: false,
    enabled: true,
  });
  const alarms = data?.alarms ?? [];

  return (
    <div className="dg" data-testid="alarms-page">
      <h1 className="ui-h1">{t("alarms.title")}</h1>
      <p>{t("alarms.intro")}</p>
      <p className="ui-small" data-testid="alarm-time-zone">
        {t("alarms.timeZone", { zone: browserZone() })}
      </p>
      <p className="ui-small" data-testid="alarm-needs-oct">
        {t("alarms.needsOct")}
      </p>
      {status &&
        (status.ok ? (
          <output className="ui-small">{status.text}</output>
        ) : (
          <p className="ui-field-error" role="alert">
            {status.text}
          </p>
        ))}
      {editing ? (
        <AlarmForm
          initial={editing.alarm}
          devices={devices}
          onSave={save}
          onCancel={() => setEditing(null)}
        />
      ) : (
        !(data && alarms.length === 0) && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={devices.length === 0}
            onClick={() => setEditing({ id: null, alarm: newAlarm() })}
            data-testid="alarm-add"
          >
            {t("alarms.add")}
          </button>
        )
      )}
      <section className="dg-section" aria-label={t("alarms.title")}>
        {isLoading && <p className="ui-small">{t("alarms.loading")}</p>}
        {error && (
          <div className="al-error">
            <p className="ui-field-error" role="alert">
              {getErrorMessage(error)}
            </p>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void refetch()}
            >
              {t("common.retry")}
            </button>
          </div>
        )}
        {data && alarms.length === 0 && !editing && (
          <div className="ui-state" data-testid="alarm-empty">
            <div className="ui-state-icon" aria-hidden="true">
              {Icon.Clock(32)}
            </div>
            <h3>{t("alarms.none")}</h3>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={devices.length === 0}
              onClick={() => setEditing({ id: null, alarm: newAlarm() })}
              data-testid="alarm-add"
            >
              {t("alarms.add")}
            </button>
          </div>
        )}
        {alarms.length > 0 && (
          <ul className="al-list">
            {alarms.map((alarm) => (
              <AlarmRow
                key={alarm.id}
                alarm={alarm}
                deviceName={nameOf(alarm.device_id)}
                serverZone={data?.time_zone ?? ""}
                onToggle={() =>
                  void run(
                    () => updateAlarm(alarm.id, { ...toInput(alarm), enabled: !alarm.enabled }),
                    alarm.enabled ? t("alarms.switchedOff") : t("alarms.switchedOn")
                  )
                }
                onEdit={() =>
                  setEditing({
                    id: alarm.id,
                    alarm: { ...toInput(alarm), ...inBrowserTime(alarm) },
                  })
                }
                onDelete={() => setDeleting(alarm)}
              />
            ))}
          </ul>
        )}
      </section>
      <ConfirmDialog
        open={deleting !== null}
        title={t("alarms.deleteTitle")}
        message={t("alarms.deleteWarning", { time: deleting ? inBrowserTime(deleting).time : "" })}
        confirmLabel={t("alarms.delete")}
        destructive
        onConfirm={() => {
          const target = deleting;
          setDeleting(null);
          if (target) void run(() => deleteAlarm(target.id), t("alarms.deleted"));
        }}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}
