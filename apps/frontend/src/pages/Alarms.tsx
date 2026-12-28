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
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate, useParams, useSearchParams, type To } from "react-router";
import BackLink from "../components/BackLink";
import EmptyNotice from "../components/EmptyNotice";
import LoadError from "../components/LoadError";
import Loading from "../components/Loading";
import SettingRow from "../components/SettingRow";
import Switch from "../components/Switch";
import { useAnnounce } from "../contexts/AnnouncerContext";
import { useDevices } from "../hooks/useDevices";
import {
  createAlarm,
  deleteAlarm,
  listAlarms,
  updateAlarm,
  type Alarm,
  type AlarmIn,
} from "../api/alarms";
import { failedAction } from "../utils/failedAction";
import { Icon } from "../components/Icon";
import AlarmEditor from "./AlarmEditor";
import {
  WEEKDAYS,
  alarmSpeakers,
  browserZone,
  displayName,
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

const speakerName = (devices: Device[]) => (id: string) => {
  const device = devices.find((d) => d.device_id === id);
  return device ? displayName(device) : id;
};

/** "Kitchen played, Bath not reachable" for a run on several speakers that did not all play. */
function resultLine(
  alarm: Alarm,
  nameOf: (id: string) => string,
  t: ReturnType<typeof useTranslation>["t"],
  language: string
) {
  if (!alarm.last_run_at) return t("alarms.result.never");
  const when = new Date(alarm.last_run_at).toLocaleString(language, {
    dateStyle: "short",
    timeStyle: "short",
  });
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
  /** rejects when the alarm could not be switched */
  onToggle: () => Promise<void>;
  onEdit: () => void;
}>) {
  const { t, i18n } = useTranslation();
  const announce = useAnnounce();
  const [switching, setSwitching] = useState(false);
  const [switched, setSwitched] = useState<{ error: boolean; text: string } | null>(null);
  const names = usePresetNames(alarm.device_ids.length === 1 ? alarm.device_ids : []);
  const { time, days } = inBrowserTime(alarm);
  const lasts =
    alarm.duration == null
      ? t("alarms.playsUnlimited")
      : t("alarms.playsFor", { minutes: alarm.duration });
  const result = alarm.last_result ?? (alarm.last_run_at ? "running" : "never");

  async function toggle() {
    setSwitching(true);
    setSwitched(null);
    try {
      await onToggle();
      const text = t(alarm.enabled ? "alarms.switchedOff" : "alarms.switchedOn");
      setSwitched({ error: false, text });
      announce(text);
    } catch (err) {
      setSwitched({ error: true, text: failedAction(t, err, "alarms.switchFailed") });
    }
    setSwitching(false);
  }

  return (
    <li className={`al-item${alarm.enabled ? "" : " al-item--off"}`} data-testid="alarm-item">
      <h2 className="al-time" id={`al-time-${alarm.id}`} data-testid="alarm-time-of-day">
        {time}
      </h2>
      <div>
        <SettingRow
          label={t("alarms.enabled")}
          labelId={`al-sw-${alarm.id}`}
          hint={t(alarm.enabled ? "alarms.enabledHint.on" : "alarms.enabledHint.off")}
          error={switched?.error ? switched.text : null}
        >
          <span className="al-switch" data-testid="alarm-enabled">
            <Switch
              checked={alarm.enabled ?? true}
              labelledBy={`al-time-${alarm.id} al-sw-${alarm.id}`}
              describedBy={`al-sw-${alarm.id}-hint`}
              busy={switching}
              onToggle={() => void toggle()}
            />
          </span>
        </SettingRow>
        {switched && !switched.error && (
          <p className="ui-small al-switched" data-testid="alarm-status">
            {Icon.Check(16)}
            {switched.text}
          </p>
        )}
      </div>
      <div className="al-body">
        {days.length === 0 ? (
          <span className="ui-badge" data-testid="alarm-once-tag">
            {Icon.Repeat(14)}
            {alarm.next_run_at
              ? t("alarms.onceTag", {
                  date: shortDate(new Date(alarm.next_run_at), i18n.language),
                })
              : t("alarms.repeatOnce")}
          </span>
        ) : (
          <>
            <span className="visually-hidden">
              {joinNames(
                days.map((day) => weekday(day, i18n.language, "long")),
                i18n.language
              )}
            </span>
            <ul className="al-days" aria-hidden="true">
              {WEEKDAYS.map((day) => (
                <li key={day} className="al-day" data-on={days.includes(day)}>
                  {weekday(day, i18n.language)}
                </li>
              ))}
            </ul>
          </>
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
  loadFailed,
  onRetry,
  backTo,
  devices,
  onDone,
}: Readonly<{
  alarmId: number | null;
  /** undefined while the list loads, or when it could not be loaded */
  alarms: Alarm[] | undefined;
  loadFailed: boolean;
  onRetry: () => void;
  backTo: To;
  devices: Device[];
  onDone: (done: Done | null) => void;
}>) {
  const { t, i18n } = useTranslation();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const existing = alarmId == null ? undefined : alarms?.find((a) => a.id === alarmId);
  const names = usePresetNames(existing?.device_ids.length === 1 ? existing.device_ids : []);
  const nameOf = speakerName(devices);
  const back = <BackLink to={backTo} label={t("alarms.title")} />;

  if (alarmId != null && !existing) {
    return (
      <div className="dg al-page" data-testid="alarms-page">
        {back}
        <h1 className="ui-h1">{t("alarms.editTitle")}</h1>
        {alarms && (
          <div data-testid="alarm-missing">
            <EmptyNotice
              icon={Icon.Bell(32)}
              text={t("alarms.missing")}
              action={
                <Link to={backTo} className="btn btn-outline">
                  {t("alarms.backToList")}
                </Link>
              }
            />
          </div>
        )}
        {!alarms &&
          (loadFailed ? (
            <LoadError message={t("alarms.loadError")} onRetry={onRetry} />
          ) : (
            <Loading label={t("alarms.loading")} />
          ))}
      </div>
    );
  }

  const current = searchParams.get("device");
  const speakers = alarmSpeakers(devices, existing?.device_ids ?? []);
  const firstId =
    speakers.find((d) => d.device_id === current)?.device_id ?? speakers[0]?.device_id;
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
        devices={speakers}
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

function AlarmList({
  alarms,
  serverZone,
  devices,
  loading,
  loadFailed,
  onRetry,
}: Readonly<{
  alarms: Alarm[] | undefined;
  serverZone: string;
  devices: Device[];
  loading: boolean;
  loadFailed: boolean;
  onRetry: () => void;
}>) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const announce = useAnnounce();
  const location = useLocation();
  const { search } = location;
  const nameOf = speakerName(devices);

  // The editor hands its result over in the history entry. It is shown once: taken out of the
  // entry, or it would come back with a reload and with Back.
  const [done] = useState(() => (location.state as { done?: Done } | null)?.done);
  const doneText = done ? t(`alarms.${done}`) : null;
  const handedOver = location.state !== null;
  useEffect(() => {
    if (!handedOver) return;
    if (doneText) announce(doneText);
    void navigate({ pathname: "/alarms", search }, { replace: true, state: null });
  }, [handedOver, doneText, announce, navigate, search]);

  async function toggle(alarm: Alarm) {
    try {
      await updateAlarm(alarm.id, { ...toInput(alarm), enabled: !alarm.enabled });
    } finally {
      await queryClient.invalidateQueries({ queryKey: ["alarms"] });
    }
  }

  // the app shows this page only with at least one speaker, so the button is never disabled
  const addButton = (label: string) => (
    <Link
      to={{ pathname: "/alarms/new", search }}
      className="btn btn-primary btn-sm"
      data-testid="alarm-add"
    >
      {Icon.Plus(18)}
      {label}
    </Link>
  );

  return (
    <div className="dg al-page" data-testid="alarms-page">
      <div className="al-top">
        <h1 className="ui-h1">{t("alarms.title")}</h1>
        {alarms?.length !== 0 && addButton(t("alarms.newTitle"))}
      </div>
      <p>{t("alarms.intro")}</p>
      <p className="ui-small al-zone" data-testid="alarm-time-zone">
        {Icon.Clock(16)}
        {t("alarms.timeZone", { zone: browserZone() })}
      </p>
      {doneText && (
        <p className="ui-small al-switched" data-testid="alarm-status">
          {Icon.Check(16)}
          {doneText}
        </p>
      )}
      <section className="dg-section" aria-label={t("alarms.title")}>
        {loading && <Loading label={t("alarms.loading")} />}
        {loadFailed && <LoadError message={t("alarms.loadError")} onRetry={onRetry} />}
        {alarms?.length === 0 && (
          <div data-testid="alarm-empty">
            <EmptyNotice
              icon={Icon.Bell(32)}
              text={t("alarms.none")}
              action={addButton(t("alarms.add"))}
            />
          </div>
        )}
        {alarms && alarms.length > 0 && (
          <ul className="al-list">
            {alarms.map((alarm) => (
              <AlarmRow
                key={alarm.id}
                alarm={alarm}
                nameOf={nameOf}
                serverZone={serverZone}
                onToggle={() => toggle(alarm)}
                onEdit={() => void navigate({ pathname: `/alarms/${alarm.id}`, search })}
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

export default function Alarms() {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const { alarmId } = useParams();
  const { data: devices = [] } = useDevices();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["alarms"],
    queryFn: listAlarms,
  });
  const loadState = { loadFailed: error !== null, onRetry: () => void refetch() };
  const list = { pathname: "/alarms", search };

  if (pathname.endsWith("/new") || alarmId !== undefined) {
    return (
      <EditorView
        alarmId={alarmId === undefined ? null : Number(alarmId)}
        alarms={data?.alarms}
        {...loadState}
        backTo={list}
        devices={devices}
        onDone={(done) => void navigate(list, { state: done ? { done } : null })}
      />
    );
  }
  return (
    <AlarmList
      alarms={data?.alarms}
      serverZone={data?.time_zone ?? ""}
      devices={devices}
      loading={isLoading}
      {...loadState}
    />
  );
}
