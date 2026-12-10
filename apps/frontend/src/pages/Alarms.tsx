/**
 * Alarms ("Wecker", Milestone 13): kept by OCT, the speakers have none. At the time OCT wakes the
 * speaker on a preset at volume 1 and fades in to the chosen volume. Times are the OCT server's
 * local time, shown at the top.
 */
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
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
import "./Diagnostics.css";
import "./Alarms.css";

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
const PRESETS = [1, 2, 3, 4, 5, 6];
type Device = { device_id: string; name: string };

/** Short weekday name, 0 = Monday (1 Jan 2024 was a Monday). */
const weekday = (day: number, language: string) =>
  new Intl.DateTimeFormat(language, { weekday: "short" }).format(new Date(2024, 0, 1 + day));

function toInput(alarm: Alarm): AlarmIn {
  const { device_id, time, days, preset, volume, fade_in, enabled } = alarm;
  return { device_id, time, days, preset, volume, fade_in, enabled };
}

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
  const days = alarm.days ?? [];
  const toggleDay = (day: number) =>
    set({ days: days.includes(day) ? days.filter((d) => d !== day) : [...days, day].sort() });

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSave(alarm);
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
      <label className="ui-field">
        <span className="ui-label">{t("alarms.time")}</span>
        <input
          className="ui-input"
          type="time"
          required
          value={alarm.time}
          onChange={(e) => set({ time: e.target.value })}
          data-testid="alarm-time"
        />
      </label>
      <fieldset className="ui-field al-days">
        <legend className="ui-label">{t("alarms.days")}</legend>
        {WEEKDAYS.map((day) => (
          <label key={day} className="al-day">
            <input
              type="checkbox"
              checked={days.includes(day)}
              onChange={() => toggleDay(day)}
              data-testid={`alarm-day-${day}`}
            />
            {weekday(day, i18n.language)}
          </label>
        ))}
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
              {t("alarms.presetN", { n })}
            </option>
          ))}
        </select>
      </label>
      <label className="ui-field">
        <span className="ui-label">{t("alarms.volume")}</span>
        <input
          className="ui-input"
          type="number"
          min={1}
          max={100}
          required
          value={alarm.volume}
          onChange={(e) => set({ volume: Number(e.target.value) })}
          data-testid="alarm-volume"
        />
      </label>
      <label className="ui-field">
        <span className="ui-label">{t("alarms.fadeIn")}</span>
        <input
          className="ui-input"
          type="number"
          min={0}
          max={600}
          required
          value={alarm.fade_in}
          onChange={(e) => set({ fade_in: Number(e.target.value) })}
          data-testid="alarm-fade"
        />
        <span className="ui-field-hint">{t("alarms.fadeInHint")}</span>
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
  onToggle,
  onEdit,
  onDelete,
}: Readonly<{
  alarm: Alarm;
  deviceName: string;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}>) {
  const { t, i18n } = useTranslation();
  const days = alarm.days ?? [];
  const when =
    days.length === 0 ? t("alarms.once") : days.map((d) => weekday(d, i18n.language)).join(", ");
  return (
    <li className="al-item" data-testid="alarm-item">
      <span className="al-time">{alarm.time}</span>
      <span className="al-what">
        {deviceName} · {when} · {t("alarms.presetN", { n: alarm.preset })} ·{" "}
        {t("alarms.volumeShort", { volume: alarm.volume })}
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
      </span>
      <label className="al-switch">
        <input
          type="checkbox"
          role="switch"
          checked={alarm.enabled ?? true}
          onChange={onToggle}
          data-testid="alarm-enabled"
        />
        {t("alarms.enabled")}
      </label>
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={onEdit}
        aria-label={t("alarms.editAria", { time: alarm.time })}
        data-testid="alarm-edit"
      >
        {t("alarms.edit")}
      </button>
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={onDelete}
        aria-label={t("alarms.deleteAria", { time: alarm.time })}
        data-testid="alarm-delete"
      >
        {t("alarms.delete")}
      </button>
    </li>
  );
}

export default function Alarms() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const { data: devices = [] } = useDevices();
  const { data, isLoading, error } = useQuery({ queryKey: ["alarms"], queryFn: listAlarms });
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
    volume: 20,
    fade_in: 60,
    enabled: true,
  });
  const alarms = data?.alarms ?? [];

  return (
    <div className="dg" data-testid="alarms-page">
      <h1 className="ui-h1">{t("alarms.title")}</h1>
      <p>{t("alarms.intro")}</p>
      {data && (
        <p className="ui-small" data-testid="alarm-server-time">
          {t("alarms.serverTime", {
            time: new Date(data.server_time).toLocaleTimeString(i18n.language, {
              hour: "2-digit",
              minute: "2-digit",
            }),
            zone: data.time_zone,
          })}
        </p>
      )}
      {status && (
        <p
          className={status.ok ? "ui-small" : "ui-field-error"}
          role={status.ok ? "status" : "alert"}
        >
          {status.text}
        </p>
      )}
      {editing ? (
        <AlarmForm
          initial={editing.alarm}
          devices={devices}
          onSave={save}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={devices.length === 0}
          onClick={() => setEditing({ id: null, alarm: newAlarm() })}
          data-testid="alarm-add"
        >
          {t("alarms.add")}
        </button>
      )}
      <section className="dg-section" aria-label={t("alarms.title")}>
        {isLoading && <p className="ui-small">{t("alarms.loading")}</p>}
        {error && (
          <p className="ui-field-error" role="alert">
            {getErrorMessage(error)}
          </p>
        )}
        {data && alarms.length === 0 && (
          <p className="ui-small" data-testid="alarm-empty">
            {t("alarms.none")}
          </p>
        )}
        {alarms.length > 0 && (
          <ul className="ui-card al-list">
            {alarms.map((alarm) => (
              <AlarmRow
                key={alarm.id}
                alarm={alarm}
                deviceName={nameOf(alarm.device_id)}
                onToggle={() =>
                  void run(
                    () => updateAlarm(alarm.id, { ...toInput(alarm), enabled: !alarm.enabled }),
                    alarm.enabled ? t("alarms.switchedOff") : t("alarms.switchedOn")
                  )
                }
                onEdit={() => setEditing({ id: alarm.id, alarm: toInput(alarm) })}
                onDelete={() => setDeleting(alarm)}
              />
            ))}
          </ul>
        )}
      </section>
      <ConfirmDialog
        open={deleting !== null}
        title={t("alarms.deleteTitle")}
        message={t("alarms.deleteWarning", { time: deleting?.time ?? "" })}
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
