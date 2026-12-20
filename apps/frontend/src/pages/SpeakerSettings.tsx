/**
 * Speaker settings page (/devices/:deviceId/settings): only the settings this speaker supports.
 *
 * OCT checks once which settings a speaker has and stores that; this page renders exactly those.
 * Every control writes at once (the name with its own Save button) and shows the value the speaker
 * reports back. Nothing opens on top of the page: the "clear list" confirmation is an inline row.
 */
import { useId, useState, type ReactNode } from "react";
import { useParams } from "react-router";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import type { Device } from "../api/devices";
import { renameDevice } from "../api/devices";
import { isApiErrorInstance } from "../api/types";
import {
  clearBluetoothPaired,
  enterBluetoothPairing,
  refreshSpeakerSettings,
  setAudioMode,
  setAutoStandby,
  setClockDisplay,
  setSpeakerLanguage,
  setClockTime,
  setSpeakerLevel,
  syncClockTime,
  type ClockFormat,
  type LevelControl,
  type LevelRange,
  type SpeakerSettings as Settings,
} from "../api/speakerSettings";
import { useSettingWrite, useSpeakerSettings } from "../hooks/useSpeakerSettings";
import { Icon } from "../components/Icon";
import LoadError from "../components/LoadError";
import BackToDevice from "../components/BackToDevice";
import "./SpeakerSettings.css";

/** Firmware sysLanguage code -> BCP 47 tag, named in the page language by Intl.DisplayNames. */
export const SPEAKER_LANGUAGES: Record<number, string> = {
  1: "da",
  2: "de",
  3: "en",
  4: "es",
  5: "fr",
  6: "it",
  7: "nl",
  8: "sv",
  9: "ja",
  10: "zh-Hans",
  11: "zh-Hant",
  12: "ko",
  13: "th",
  15: "cs",
  16: "fi",
  17: "el",
  18: "no",
  19: "pl",
  20: "pt",
  21: "ro",
  22: "ru",
  23: "sl",
  24: "tr",
  25: "hu",
};

const AUDIO_MODE_KEYS: Record<string, string> = {
  AUDIO_MODE_NORMAL: "normal",
  AUDIO_MODE_DIALOG: "dialog",
};

/** The sentence for a failed write: what failed and that the old value stays. */
function writeErrorKey(error: unknown): string {
  if (isApiErrorInstance(error)) {
    if (error.status === 503) return "speakerSettings.error.unreachable";
    if (error.status === 502) return "speakerSettings.error.notApplied";
    if (error.status === 409) return "speakerSettings.error.unsupported";
    if (error.status === 400 || error.status === 422) return "speakerSettings.error.invalid";
  }
  return "speakerSettings.error.failed";
}

function formatLevel(value: number | null | undefined): string {
  if (value === null || value === undefined) return "–";
  return value > 0 ? `+${value}` : value < 0 ? `−${Math.abs(value)}` : "0";
}

/** One setting: label and consequence on the left, the control on the right, result under it. */
function Row({
  label,
  hint,
  labelId,
  children,
  error,
  onRetry,
  saved,
}: Readonly<{
  label: string;
  hint?: ReactNode;
  labelId?: string;
  children: ReactNode;
  error?: unknown;
  onRetry?: () => void;
  saved?: boolean;
}>) {
  const { t } = useTranslation();
  return (
    <div className="ss-row">
      <div className="ss-row-text">
        <span className="ss-label" id={labelId}>
          {label}
        </span>
        {hint && <span className="ss-hint">{hint}</span>}
      </div>
      <div className="ss-row-control">
        {saved && (
          <span className="ss-saved" role="status">
            <span aria-hidden="true">{Icon.Check(16)}</span>
            {t("speakerSettings.saved")}
          </span>
        )}
        {children}
      </div>
      {error ? (
        <div className="ss-row-error ui-field-error" role="alert">
          {Icon.CircleX(16)}
          <span>{t(writeErrorKey(error))}</span>
          {onRetry && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onRetry}>
              {t("common.retry")}
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}

function Switch({
  checked,
  disabled,
  busy,
  labelledBy,
  onToggle,
}: Readonly<{
  checked: boolean;
  disabled: boolean;
  busy: boolean;
  labelledBy: string;
  onToggle: () => void;
}>) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      aria-busy={busy}
      className="ui-switch"
      disabled={disabled || busy}
      onClick={onToggle}
    >
      <span className="ui-switch-val" aria-hidden="true">
        {busy ? (
          <span className="ui-spin">{Icon.Loader(16)}</span>
        ) : (
          t(checked ? "speakerSettings.on" : "speakerSettings.off")
        )}
      </span>
      <span className="ui-switch-track" aria-hidden="true" />
    </button>
  );
}

function Card({
  title,
  icon,
  children,
}: Readonly<{ title: string; icon: ReactNode; children: ReactNode }>) {
  const id = useId();
  return (
    <section className="ui-card ss-card" aria-labelledby={id}>
      <h2 className="ui-h2 ss-card-title" id={id}>
        <span className="ss-card-icon" aria-hidden="true">
          {icon}
        </span>
        {title}
      </h2>
      <div className="ss-rows">{children}</div>
    </section>
  );
}

type RowProps = Readonly<{ deviceId: string; settings: Settings; locked: boolean }>;

function NameRow({
  deviceId,
  name,
  locked,
}: Readonly<{ deviceId: string; name: string; locked: boolean }>) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [value, setValue] = useState(name);
  const inputId = useId();
  const write = useSettingWrite(deviceId, async (next: string) => {
    const result = await renameDevice(deviceId, next);
    await queryClient.invalidateQueries({ queryKey: ["devices"] });
    return result;
  });
  const trimmed = value.trim();
  const unchanged = trimmed === name;
  return (
    <Row
      label={t("speakerSettings.name.label")}
      hint={t("speakerSettings.name.hint")}
      error={write.error}
      onRetry={() => write.mutate(trimmed)}
      saved={write.saved}
    >
      <form
        className="ss-name"
        onSubmit={(event) => {
          event.preventDefault();
          if (!unchanged && trimmed) write.mutate(trimmed);
        }}
      >
        <input
          id={inputId}
          className="ui-input"
          value={value}
          maxLength={30}
          aria-label={t("speakerSettings.name.label")}
          disabled={locked || write.isPending}
          onChange={(event) => setValue(event.target.value)}
        />
        <button
          type="submit"
          className="btn btn-secondary"
          disabled={locked || unchanged || !trimmed || write.isPending}
          aria-busy={write.isPending}
        >
          {write.isPending ? (
            <>
              <span className="spinner-small" aria-hidden="true" />
              {t("speakerSettings.saving")}
            </>
          ) : (
            t("speakerSettings.save")
          )}
        </button>
      </form>
    </Row>
  );
}

function LanguageRow({ deviceId, settings, locked }: RowProps) {
  const { t, i18n } = useTranslation();
  const write = useSettingWrite(deviceId, (value: number) => setSpeakerLanguage(deviceId, value));
  const names = new Intl.DisplayNames([i18n.language], { type: "language" });
  const options = Object.entries(SPEAKER_LANGUAGES)
    .map(([code, tag]) => ({ code: Number(code), name: names.of(tag) ?? tag }))
    .sort((a, b) => a.name.localeCompare(b.name, i18n.language));
  const current = write.isPending ? write.variables : settings.values.language;
  const known = current !== null && current !== undefined && current in SPEAKER_LANGUAGES;
  const selectId = useId();
  return (
    <Row
      label={t("speakerSettings.language.label")}
      hint={t("speakerSettings.language.hint")}
      labelId={`${selectId}-label`}
      error={write.error}
      onRetry={() => write.variables !== undefined && write.mutate(write.variables)}
      saved={write.saved}
    >
      {write.isPending && <span className="ui-spin ss-busy">{Icon.Loader(18)}</span>}
      <select
        id={selectId}
        className="ui-select ss-select"
        aria-labelledby={`${selectId}-label`}
        value={known ? String(current) : ""}
        disabled={locked || write.isPending}
        onChange={(event) => write.mutate(Number(event.target.value))}
      >
        {!known && (
          <option value="" disabled>
            {t("speakerSettings.language.notSet")}
          </option>
        )}
        {options.map((option) => (
          <option key={option.code} value={option.code}>
            {option.name}
          </option>
        ))}
      </select>
    </Row>
  );
}

function AutoStandbyRow({ deviceId, settings, locked }: RowProps) {
  const { t } = useTranslation();
  const id = useId();
  const write = useSettingWrite(deviceId, (enabled: boolean) => setAutoStandby(deviceId, enabled));
  const checked = write.isPending ? write.variables : !!settings.values.auto_standby;
  return (
    <Row
      label={t("speakerSettings.autoStandby.label")}
      hint={t(
        checked ? "speakerSettings.autoStandby.hintOn" : "speakerSettings.autoStandby.hintOff"
      )}
      labelId={id}
      error={write.error}
      onRetry={() => write.mutate(!settings.values.auto_standby)}
      saved={write.saved}
    >
      <Switch
        checked={checked}
        disabled={locked || settings.values.auto_standby === null}
        busy={write.isPending}
        labelledBy={id}
        onToggle={() => write.mutate(!checked)}
      />
    </Row>
  );
}

const HOURS = Array.from({ length: 24 }, (_, h) => String(h).padStart(2, "0"));
const MINUTES = Array.from({ length: 60 }, (_, m) => String(m).padStart(2, "0"));

/** Years the speaker's clock accepts (the backend refuses others with 400). */
const MIN_YEAR = 2000;
const MAX_YEAR = 2099;

/** "YYYY-MM-DD" with a year the speaker accepts, else false. */
function validDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  return year >= MIN_YEAR && year <= MAX_YEAR;
}

/** Start values of the manual clock: the speaker's own clock, else this device's local time. */
function clockStart(speakerTime: string | null | undefined) {
  const match = speakerTime ? /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(speakerTime) : null;
  if (match) return { date: match[1]!, hour: match[2]!, minute: match[3]! };
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    hour: pad(now.getHours()),
    minute: pad(now.getMinutes()),
  };
}

/** Date and time typed in by hand, for a speaker whose clock OCT should not take from its own. */
function ManualClockRow({ deviceId, settings, locked }: RowProps) {
  const { t } = useTranslation();
  const id = useId();
  const [value, setValue] = useState(() => clockStart(settings.values.clock_time));
  const [invalid, setInvalid] = useState(false);
  const write = useSettingWrite(deviceId, (localTime: string) => setClockTime(deviceId, localTime));
  const disabled = locked || write.isPending;
  const submit = () => {
    if (!validDate(value.date)) {
      setInvalid(true);
      return;
    }
    write.mutate(`${value.date}T${value.hour}:${value.minute}:00`);
  };
  return (
    <Row
      label={t("speakerSettings.clock.manual")}
      hint={t("speakerSettings.clock.manualHint")}
      labelId={`${id}-label`}
      error={write.error}
      onRetry={() => write.variables !== undefined && write.mutate(write.variables)}
      saved={write.saved}
    >
      <form
        className="ss-clock"
        aria-labelledby={`${id}-label`}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div className="ss-field">
          <label className="ss-field-label" htmlFor={`${id}-date`}>
            {t("speakerSettings.clock.date")}
          </label>
          <input
            id={`${id}-date`}
            type="date"
            className="ui-input ss-date"
            min={`${MIN_YEAR}-01-01`}
            max={`${MAX_YEAR}-12-31`}
            required
            value={value.date}
            disabled={disabled}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? `${id}-error` : undefined}
            onChange={(event) => {
              setValue((prev) => ({ ...prev, date: event.target.value }));
              setInvalid(false);
            }}
          />
        </div>
        {/* a group, not a fieldset: a legend would not line up with the date label */}
        <div className="ss-field" role="group" aria-labelledby={`${id}-time`}>
          <span className="ss-field-label" id={`${id}-time`}>
            {t("speakerSettings.clock.timeOfDay")}
          </span>
          <div className="ss-time-in">
            <select
              className="ui-select"
              aria-label={t("speakerSettings.clock.hour")}
              value={value.hour}
              disabled={disabled}
              onChange={(event) => setValue((prev) => ({ ...prev, hour: event.target.value }))}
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
              aria-label={t("speakerSettings.clock.minute")}
              value={value.minute}
              disabled={disabled}
              onChange={(event) => setValue((prev) => ({ ...prev, minute: event.target.value }))}
            >
              {MINUTES.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>
        <button
          type="submit"
          className="btn btn-secondary ss-clock-set"
          disabled={disabled}
          aria-busy={write.isPending}
        >
          {write.isPending ? (
            <>
              <span className="spinner-small" aria-hidden="true" />
              {t("speakerSettings.clock.syncing")}
            </>
          ) : (
            t("speakerSettings.clock.set")
          )}
        </button>
        {invalid && (
          <p className="ss-clock-error ui-field-error" id={`${id}-error`} role="alert">
            {Icon.CircleX(16)}
            <span>{t("speakerSettings.clock.dateInvalid")}</span>
          </p>
        )}
      </form>
    </Row>
  );
}

function ClockRows({ deviceId, settings, locked }: RowProps) {
  const { t, i18n } = useTranslation();
  const displayId = useId();
  const formatId = useId();
  const display = useSettingWrite(deviceId, (change: { enabled?: boolean; format?: ClockFormat }) =>
    setClockDisplay(deviceId, change)
  );
  const sync = useSettingWrite(deviceId, () => syncClockTime(deviceId));
  const pending = display.isPending ? display.variables : undefined;
  const enabled = pending?.enabled ?? !!settings.values.clock_display;
  const format = pending?.format ?? settings.values.clock_format;
  const time = settings.values.clock_time
    ? new Date(settings.values.clock_time).toLocaleTimeString(i18n.language, {
        hour: "2-digit",
        minute: "2-digit",
        hour12: format === "12",
      })
    : null;
  return (
    <>
      <Row
        label={t("speakerSettings.clock.display")}
        hint={t(
          enabled ? "speakerSettings.clock.displayHintOn" : "speakerSettings.clock.displayHintOff"
        )}
        labelId={displayId}
        error={display.variables?.enabled !== undefined ? display.error : null}
        onRetry={() => display.variables && display.mutate(display.variables)}
        saved={display.saved && display.variables?.enabled !== undefined}
      >
        <Switch
          checked={enabled}
          disabled={locked || settings.values.clock_display === null}
          busy={display.isPending && pending?.enabled !== undefined}
          labelledBy={displayId}
          onToggle={() => display.mutate({ enabled: !enabled })}
        />
      </Row>
      <Row
        label={t("speakerSettings.clock.format")}
        hint={t("speakerSettings.clock.formatHint")}
        labelId={formatId}
        error={display.variables?.format !== undefined ? display.error : null}
        onRetry={() => display.variables && display.mutate(display.variables)}
        saved={display.saved && display.variables?.format !== undefined}
      >
        <fieldset className="ui-chips ss-chips" aria-labelledby={formatId}>
          {(["24", "12"] as const).map((value) => (
            <button
              key={value}
              type="button"
              className="ui-chip"
              aria-pressed={format === value}
              disabled={locked || display.isPending || settings.values.clock_format === null}
              onClick={() => format !== value && display.mutate({ format: value })}
            >
              {t(`speakerSettings.clock.format${value}`)}
            </button>
          ))}
        </fieldset>
      </Row>
      {settings.support.clock_time && (
        <Row
          label={t("speakerSettings.clock.time")}
          hint={
            time
              ? t("speakerSettings.clock.timeHint", { time })
              : t("speakerSettings.clock.timeUnknown")
          }
          error={sync.error}
          onRetry={() => sync.mutate(undefined)}
          saved={sync.saved}
        >
          <button
            type="button"
            className="btn btn-secondary"
            disabled={locked || sync.isPending}
            aria-busy={sync.isPending}
            onClick={() => sync.mutate(undefined)}
          >
            {sync.isPending ? (
              <>
                <span className="spinner-small" aria-hidden="true" />
                {t("speakerSettings.clock.syncing")}
              </>
            ) : (
              <>
                {Icon.RefreshCw(18)}
                {t("speakerSettings.clock.sync")}
              </>
            )}
          </button>
        </Row>
      )}
      {settings.support.clock_time && (
        <ManualClockRow deviceId={deviceId} settings={settings} locked={locked} />
      )}
    </>
  );
}

function LevelRow({
  deviceId,
  control,
  range,
  value,
  locked,
}: Readonly<{
  deviceId: string;
  control: LevelControl;
  range: LevelRange;
  value: number | null | undefined;
  locked: boolean;
}>) {
  const { t } = useTranslation();
  const id = useId();
  const write = useSettingWrite(deviceId, (next: number) =>
    setSpeakerLevel(deviceId, control, next)
  );
  const step = range.step && range.step > 0 ? range.step : 1;
  const shown = write.isPending ? write.variables : value;
  const label = t(`speakerSettings.level.${control}.label`);
  const unknown = shown === null || shown === undefined;
  const change = (delta: number) => {
    if (unknown) return;
    const next = Math.min(range.maximum, Math.max(range.minimum, shown + delta));
    if (next !== shown) write.mutate(next);
  };
  return (
    <Row
      label={label}
      hint={t(`speakerSettings.level.${control}.hint`)}
      labelId={id}
      error={write.error}
      onRetry={() => write.variables !== undefined && write.mutate(write.variables)}
      saved={write.saved}
    >
      <div className="ss-stepper" role="group" aria-labelledby={id}>
        <button
          type="button"
          className="btn btn-outline btn-icon ss-step"
          aria-label={t("speakerSettings.decrease", { label })}
          title={t("speakerSettings.decrease", { label })}
          disabled={locked || unknown || write.isPending || shown <= range.minimum}
          onClick={() => change(-step)}
        >
          {Icon.Minus(18)}
        </button>
        <output className="ss-step-value" aria-live="polite" aria-busy={write.isPending}>
          {write.isPending ? (
            <span className="ui-spin">{Icon.Loader(16)}</span>
          ) : (
            formatLevel(shown)
          )}
        </output>
        <button
          type="button"
          className="btn btn-outline btn-icon ss-step"
          aria-label={t("speakerSettings.increase", { label })}
          title={t("speakerSettings.increase", { label })}
          disabled={locked || unknown || write.isPending || shown >= range.maximum}
          onClick={() => change(step)}
        >
          {Icon.Plus(18)}
        </button>
      </div>
    </Row>
  );
}

function AudioModeRow({ deviceId, settings, locked }: RowProps) {
  const { t } = useTranslation();
  const id = useId();
  const write = useSettingWrite(deviceId, (mode: string) => setAudioMode(deviceId, mode));
  const current = write.isPending ? write.variables : settings.values.audio_mode;
  const name = (mode: string) =>
    AUDIO_MODE_KEYS[mode]
      ? t(`speakerSettings.audioMode.${AUDIO_MODE_KEYS[mode]}`)
      : mode
          .replace(/^AUDIO_MODE_/, "")
          .replaceAll("_", " ")
          .toLowerCase();
  return (
    <Row
      label={t("speakerSettings.audioMode.label")}
      hint={t("speakerSettings.audioMode.hint")}
      labelId={id}
      error={write.error}
      onRetry={() => write.variables !== undefined && write.mutate(write.variables)}
      saved={write.saved}
    >
      <fieldset className="ui-chips ss-chips" aria-labelledby={id}>
        {(settings.support.audio_modes ?? []).map((mode) => (
          <button
            key={mode}
            type="button"
            className="ui-chip"
            aria-pressed={current === mode}
            disabled={locked || write.isPending}
            onClick={() => current !== mode && write.mutate(mode)}
          >
            {name(mode)}
          </button>
        ))}
      </fieldset>
    </Row>
  );
}

function BluetoothRows({ deviceId, locked }: Readonly<{ deviceId: string; locked: boolean }>) {
  const { t } = useTranslation();
  const pairing = useSettingWrite(deviceId, () => enterBluetoothPairing(deviceId));
  const clear = useSettingWrite(deviceId, () => clearBluetoothPaired(deviceId));
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <Row
        label={t("speakerSettings.bluetooth.pair")}
        hint={
          pairing.isSuccess
            ? t("speakerSettings.bluetooth.pairActive")
            : t("speakerSettings.bluetooth.pairHint")
        }
        error={pairing.error}
        onRetry={() => pairing.mutate(undefined)}
      >
        <button
          type="button"
          className="btn btn-secondary"
          disabled={locked || pairing.isPending}
          aria-busy={pairing.isPending}
          onClick={() => pairing.mutate(undefined)}
          data-test="bluetooth-pairing"
        >
          {pairing.isPending ? (
            <>
              <span className="spinner-small" aria-hidden="true" />
              {t("speakerSettings.bluetooth.pairing")}
            </>
          ) : (
            <>
              {Icon.Bluetooth(18)}
              {t("speakerSettings.bluetooth.pairButton")}
            </>
          )}
        </button>
      </Row>
      {pairing.isSuccess && (
        <p className="ss-note" role="status">
          <span aria-hidden="true">{Icon.CircleCheck(18)}</span>
          {t("speakerSettings.bluetooth.pairStarted")}
        </p>
      )}
      <Row
        label={t("speakerSettings.bluetooth.clear")}
        hint={t("speakerSettings.bluetooth.clearHint")}
        error={clear.error}
        onRetry={() => clear.mutate(undefined)}
      >
        {!confirming && (
          <button
            type="button"
            className="btn btn-danger-outline"
            disabled={locked || clear.isPending}
            aria-busy={clear.isPending}
            onClick={() => setConfirming(true)}
            data-test="bluetooth-clear"
          >
            {clear.isPending ? (
              <>
                <span className="spinner-small" aria-hidden="true" />
                {t("speakerSettings.bluetooth.clearing")}
              </>
            ) : (
              t("speakerSettings.bluetooth.clearButton")
            )}
          </button>
        )}
      </Row>
      {confirming && (
        <div
          className="ss-confirm"
          role="group"
          aria-label={t("speakerSettings.bluetooth.confirmTitle")}
        >
          <p className="ss-confirm-text">
            <span aria-hidden="true">{Icon.Alert(18)}</span>
            {t("speakerSettings.bluetooth.confirmText")}
          </p>
          <div className="ss-confirm-actions">
            <button
              type="button"
              className="btn btn-outline"
              autoFocus
              onClick={() => setConfirming(false)}
            >
              {t("common.cancel")}
            </button>
            <button
              type="button"
              className="btn btn-danger"
              data-test="bluetooth-clear-confirm"
              onClick={() => {
                setConfirming(false);
                clear.mutate(undefined);
              }}
            >
              {t("speakerSettings.bluetooth.confirmButton")}
            </button>
          </div>
        </div>
      )}
      {clear.isSuccess && (
        <p className="ss-note" role="status">
          <span aria-hidden="true">{Icon.CircleCheck(18)}</span>
          {t("speakerSettings.bluetooth.cleared")}
        </p>
      )}
    </>
  );
}

const SOUND_CONTROLS: readonly LevelControl[] = [
  "bass",
  "tone_bass",
  "treble",
  "balance",
  "center_level",
  "surround_level",
];

export default function SpeakerSettings({ devices }: Readonly<{ devices: Device[] }>) {
  const { t, i18n } = useTranslation();
  const { deviceId = "" } = useParams();
  const device = devices.find((d) => d.device_id === deviceId);
  const query = useSpeakerSettings(deviceId);
  const refresh = useSettingWrite(deviceId, () => refreshSpeakerSettings(deviceId));
  const noticeId = useId();
  const name = device?.name || deviceId;

  const header = (
    <>
      <BackToDevice deviceId={deviceId} name={device?.name} />
      <div className="ss-head">
        <h1 className="ui-h1">{t("speakerSettings.title")}</h1>
        <p className="ss-sub">{device?.model ? `${name} · ${device.model}` : name}</p>
      </div>
    </>
  );

  if (query.isPending) {
    return (
      <div className="ss" data-test="speaker-settings">
        {header}
        <div className="ui-state" role="status" aria-live="polite">
          <div className="spinner" aria-hidden="true" />
          <p>{t("speakerSettings.loading")}</p>
        </div>
      </div>
    );
  }

  if (query.isError) {
    const status = isApiErrorInstance(query.error) ? query.error.status : 0;
    let message = t("speakerSettings.loadError");
    if (status === 503) message = t("speakerSettings.loadUnreachable");
    if (status === 404) message = t("speakerSettings.loadNotFound");
    return (
      <div className="ss" data-test="speaker-settings">
        {header}
        <LoadError message={message} onRetry={() => void query.refetch()} />
      </div>
    );
  }

  const settings = query.data;
  const { support, values } = settings;
  const locked = !settings.reachable;
  const props = { deviceId, settings, locked };
  const sound = SOUND_CONTROLS.filter((control) => support[control]);
  const probed = new Date(settings.probed_at).toLocaleDateString(i18n.language, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

  return (
    <div className="ss" data-test="speaker-settings">
      {header}
      {locked && (
        <div className="wz-status wz-status--warning" id={noticeId} role="status">
          <span className="wz-icon" aria-hidden="true">
            {Icon.WifiOff(22)}
          </span>
          <div className="wz-status-body">
            <span className="wz-status-title">{t("speakerSettings.offline.title")}</span>
            <span className="wz-status-text">{t("speakerSettings.offline.text")}</span>
          </div>
          <button
            type="button"
            className="btn btn-outline btn-sm ss-offline-retry"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
          >
            {t("common.retry")}
          </button>
        </div>
      )}
      <div className="ss-cards" aria-describedby={locked ? noticeId : undefined}>
        <Card title={t("speakerSettings.group.speaker")} icon={Icon.Speaker(22)}>
          <NameRow deviceId={deviceId} name={device?.name ?? ""} locked={locked} />
          {support.language && <LanguageRow {...props} />}
          {support.auto_standby && <AutoStandbyRow {...props} />}
        </Card>

        {support.clock_display && (
          <Card title={t("speakerSettings.group.clock")} icon={Icon.Clock(22)}>
            <ClockRows {...props} />
          </Card>
        )}

        {(sound.length > 0 || (support.audio_modes ?? []).length > 0) && (
          <Card title={t("speakerSettings.group.sound")} icon={Icon.Equalizer(22)}>
            {sound.map((control) => (
              <LevelRow
                key={control}
                deviceId={deviceId}
                control={control}
                range={support[control] as LevelRange}
                value={values[control]}
                locked={locked}
              />
            ))}
            {(support.audio_modes ?? []).length > 0 && <AudioModeRow {...props} />}
          </Card>
        )}

        {support.bluetooth && (
          <Card title={t("speakerSettings.group.bluetooth")} icon={Icon.Bluetooth(22)}>
            <BluetoothRows deviceId={deviceId} locked={locked} />
          </Card>
        )}
      </div>

      <div className="ss-probe">
        <p className="ss-probe-text">{t("speakerSettings.probed", { date: probed })}</p>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={locked || refresh.isPending}
          aria-busy={refresh.isPending}
          onClick={() => refresh.mutate(undefined)}
        >
          {refresh.isPending ? (
            <>
              <span className="spinner-small" aria-hidden="true" />
              {t("speakerSettings.probing")}
            </>
          ) : (
            <>
              {Icon.RefreshCw(16)}
              {t("speakerSettings.probeAgain")}
            </>
          )}
        </button>
        {refresh.error ? (
          <p className="ui-field-error" role="alert">
            {Icon.CircleX(16)}
            {t("speakerSettings.probeFailed")}
          </p>
        ) : null}
      </div>
    </div>
  );
}
