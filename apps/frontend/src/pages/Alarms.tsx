/**
 * Alarms ("Wecker", Milestone 13): kept by OCT, the speakers have none. At the time OCT wakes every
 * chosen speaker on its own preset of the slot; each keeps its own volume, optionally rising
 * slowly from quiet, and goes back to standby after the chosen duration. An alarm rings in the
 * time zone of the browser it was saved in; one from before that rings in the OCT server's time
 * zone until it is saved again. The page shows every alarm in the browser's time.
 *
 * New and edit are own routes (/alarms/new, /alarms/:alarmId): the list is hidden while the editor
 * is open, and nothing opens on top of anything else.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import LoadError from "../components/LoadError";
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
import AlarmEditor from "./AlarmEditor";
import {
  WEEKDAYS,
  browserZone,
  inBrowserTime,
  joinNames,
  presetFact,
  shortDate,
  toInput,
  usePresetNames,
  weekday,
  type Device,
} from "./alarmUtils";
import "./Diagnostics.css";
import "./Alarms.css";

type Done = "saved" | "deleted";

/** "Kitchen played, Bath not reachable" for a run on several speakers that did not all play. */
function resultLine(
  alarm: Alarm,
  nameOf: (id: string) => string,
  t: ReturnType<typeof useTranslation>["t"],
  language: string
) {
  if (!alarm.last_run_at) return t("alarms.result.never");
  const when = new Date(alarm.last_run_at).toLocaleString(language);
  const results = alarm.last_results ?? [];
  if (results.length > 1 && alarm.last_result !== "played") {
    const details = results.map((r) =>
      t(`alarms.deviceResult.${r.result}`, { name: nameOf(r.device_id) })
    );
    return t("alarms.result.perDevice", { when, details: details.join(", ") });
  }
  return t(`alarms.result.${alarm.last_result ?? "running"}`, { when });
}

function AlarmRow({
  alarm,
  nameOf,
  serverZone,
  onToggle,
  onEdit,
}: Readonly<{
  alarm: Alarm;
  nameOf: (id: string) => string;
  /** For an alarm without a time zone. */
  serverZone: string;
  onToggle: () => void;
  onEdit: () => void;
}>) {
  const { t, i18n } = useTranslation();
  const names = usePresetNames(alarm.device_ids.length === 1 ? alarm.device_ids : []);
  const { time, days } = inBrowserTime(alarm);
  const lasts =
    alarm.duration == null
      ? t("alarms.playsUnlimited")
      : t("alarms.playsFor", { minutes: alarm.duration });
  const result = alarm.last_result ?? (alarm.last_run_at ? "running" : "never");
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
          <span className="al-once" data-testid="alarm-once-tag">
            {Icon.Repeat(14)}
            {alarm.next_run_at
              ? t("alarms.onceTag", {
                  date: shortDate(new Date(alarm.next_run_at), i18n.language),
                })
              : t("alarms.repeatOnce")}
          </span>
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
          <li className="al-fact--main">{presetFact(t, alarm.preset, alarm.device_ids, names)}</li>
          <li>{lasts}</li>
          <li>{t(alarm.raise_volume ? "alarms.raiseVolume" : "alarms.raiseVolumeOff")}</li>
        </ul>
        <ul className="al-speakers" aria-label={t("alarms.speakers")} data-testid="alarm-speakers">
          {alarm.device_ids.map((id) => (
            <li key={id} className="al-speaker">
              {Icon.Speaker(14)}
              {nameOf(id)}
            </li>
          ))}
        </ul>
        {!alarm.time_zone && (
          <span className="ui-small" data-testid="alarm-server-time">
            {t("alarms.serverTime", { zone: serverZone })}
          </span>
        )}
        <span
          className={`ui-small al-result${result === "partial" ? " al-result--warn" : ""}`}
          data-testid="alarm-result"
          data-result={result}
        >
          {result === "partial" && Icon.Alert(14)}
          {resultLine(alarm, nameOf, t, i18n.language)}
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
          {Icon.Pencil(16)}
          {t("alarms.edit")}
        </button>
      </div>
    </li>
  );
}

/** The editor route: a new alarm, or the one with the id in the address once the list is loaded. */
function EditorView({
  alarmId,
  alarms,
  loaded,
  devices,
  onDone,
}: Readonly<{
  alarmId: number | null;
  alarms: Alarm[];
  loaded: boolean;
  devices: Device[];
  onDone: (done: Done | null) => void;
}>) {
  const { t, i18n } = useTranslation();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const existing = alarmId == null ? undefined : alarms.find((a) => a.id === alarmId);
  const names = usePresetNames(existing?.device_ids.length === 1 ? existing.device_ids : []);
  const nameOf = (id: string) => devices.find((d) => d.device_id === id)?.name ?? id;
  const back = (
    <button type="button" className="al-back" onClick={() => onDone(null)}>
      <span aria-hidden="true">{Icon.ChevronLeft(18)}</span>
      <span>{t("alarms.title")}</span>
    </button>
  );

  if (alarmId != null && !existing) {
    return (
      <div className="dg al-page" data-testid="alarms-page">
        {back}
        {loaded ? (
          <p className="ui-field-error" role="alert" data-testid="alarm-missing">
            {t("alarms.missing")}
          </p>
        ) : (
          <p className="ui-small">{t("alarms.loading")}</p>
        )}
      </div>
    );
  }

  const current = searchParams.get("device");
  const firstId = devices.find((d) => d.device_id === current)?.device_id ?? devices[0]?.device_id;
  const initial: AlarmIn = existing
    ? { ...toInput(existing), ...inBrowserTime(existing) }
    : {
        device_ids: firstId ? [firstId] : [],
        time: "07:00",
        days: [0, 1, 2, 3, 4],
        preset: 1,
        duration: null,
        raise_volume: false,
        enabled: true,
      };
  const reload = () => queryClient.invalidateQueries({ queryKey: ["alarms"] });

  async function save(alarm: AlarmIn) {
    if (existing) await updateAlarm(existing.id, alarm);
    else await createAlarm(alarm);
    await reload();
    onDone("saved");
  }

  let deleteSummary;
  if (existing) {
    const { days } = inBrowserTime(existing);
    deleteSummary = {
      when: days.length
        ? days.map((d) => weekday(d, i18n.language)).join(", ")
        : t("alarms.repeatOnce"),
      preset: presetFact(t, existing.preset, existing.device_ids, names),
      device: joinNames(existing.device_ids.map(nameOf), i18n.language),
    };
  }

  return (
    <div className="dg al-page" data-testid="alarms-page">
      {back}
      <AlarmEditor
        key={existing?.id ?? "new"}
        initial={initial}
        isNew={!existing}
        devices={devices}
        onSave={save}
        onCancel={() => onDone(null)}
        onDelete={
          existing
            ? async () => {
                await deleteAlarm(existing.id);
                await reload();
                onDone("deleted");
              }
            : undefined
        }
        deleteSummary={deleteSummary}
      />
    </div>
  );
}

export default function Alarms() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const { alarmId } = useParams();
  const { data: devices = [] } = useDevices();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["alarms"],
    queryFn: listAlarms,
  });
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const done = (location.state as { done?: Done } | null)?.done;

  const alarms = data?.alarms ?? [];
  const nameOf = (id: string) => devices.find((d) => d.device_id === id)?.name ?? id;
  const go = (path: string, state?: { done: Done }) =>
    navigate({ pathname: path, search: location.search }, { state });

  const editing = location.pathname.endsWith("/new") || alarmId !== undefined;
  if (editing) {
    const id = alarmId === undefined ? null : Number(alarmId);
    return (
      <EditorView
        alarmId={id}
        alarms={alarms}
        loaded={data !== undefined}
        devices={devices}
        onDone={(result) => go("/alarms", result ? { done: result } : undefined)}
      />
    );
  }

  async function toggle(alarm: Alarm) {
    setStatus(null);
    try {
      await updateAlarm(alarm.id, { ...toInput(alarm), enabled: !alarm.enabled });
      setStatus({ ok: true, text: t(alarm.enabled ? "alarms.switchedOff" : "alarms.switchedOn") });
    } catch (err) {
      setStatus({ ok: false, text: getErrorMessage(err) });
    }
    await queryClient.invalidateQueries({ queryKey: ["alarms"] });
  }

  // the app shows this page only with at least one speaker, so the button is never disabled
  const addButton = (label: string) => (
    <Link
      to={{ pathname: "/alarms/new", search: location.search }}
      className="btn btn-primary btn-sm"
      data-testid="alarm-add"
    >
      {Icon.Plus(18)}
      {label}
    </Link>
  );
  const shown = status ?? (done ? { ok: true, text: t(`alarms.${done}`) } : null);

  return (
    <div className="dg al-page" data-testid="alarms-page">
      <div className="al-top">
        <h1 className="ui-h1">{t("alarms.title")}</h1>
        {!(data && alarms.length === 0) && addButton(t("alarms.newTitle"))}
      </div>
      <p>{t("alarms.intro")}</p>
      <p className="ui-small al-zone" data-testid="alarm-time-zone">
        {Icon.Clock(16)}
        {t("alarms.timeZone", { zone: browserZone() })}
      </p>
      {shown &&
        (shown.ok ? (
          <output className="ui-small" data-testid="alarm-status">
            {shown.text}
          </output>
        ) : (
          <p className="ui-field-error" role="alert">
            {shown.text}
          </p>
        ))}
      <section className="dg-section" aria-label={t("alarms.title")}>
        {isLoading && <p className="ui-small">{t("alarms.loading")}</p>}
        {error && <LoadError message={t("alarms.loadError")} onRetry={() => void refetch()} />}
        {data && alarms.length === 0 && (
          <div className="ui-state" data-testid="alarm-empty">
            <div className="ui-state-icon" aria-hidden="true">
              {Icon.Bell(32)}
            </div>
            <h3>{t("alarms.none")}</h3>
            {addButton(t("alarms.add"))}
          </div>
        )}
        {alarms.length > 0 && (
          <ul className="al-list">
            {alarms.map((alarm) => (
              <AlarmRow
                key={alarm.id}
                alarm={alarm}
                nameOf={nameOf}
                serverZone={data?.time_zone ?? ""}
                onToggle={() => void toggle(alarm)}
                onEdit={() => go(`/alarms/${alarm.id}`)}
              />
            ))}
          </ul>
        )}
      </section>
      <p className="ui-small" data-testid="alarm-needs-oct">
        {t("alarms.needsOct")}
      </p>
    </div>
  );
}
