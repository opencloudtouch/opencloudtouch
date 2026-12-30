/**
 * Speaker settings page (/devices/:deviceId/settings): only the settings this speaker supports.
 *
 * OCT checks once which settings a speaker has and stores that; this page renders exactly those.
 * Every control writes at once (the name with its own Save button) and shows the value the speaker
 * reports back. Nothing opens on top of the page: the "clear list" confirmation is an inline row.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useParams } from "react-router";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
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
  setSpeakerLevel,
  type ClockFormat,
  type LevelControl,
  type LevelRange,
  type SpeakerSettings as Settings,
} from "../api/speakerSettings";
import { useSettingWrite, useSpeakerSettings } from "../hooks/useSpeakerSettings";
import { Icon } from "../components/Icon";
import LoadError from "../components/LoadError";
import Loading from "../components/Loading";
import SettingRow from "../components/SettingRow";
import Switch from "../components/Switch";
import { busyProps } from "../utils/busy";
import { focusSurroundings } from "../utils/focus";
import BackToDevice from "../components/BackToDevice";
import "./SpeakerSettings.css";

/** The confirmation starts on Cancel. Stable, so it runs once when the button appears. */
const focusOnMount = (el: HTMLButtonElement | null) => el?.focus();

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
  if (value > 0) return `+${value}`;
  if (value < 0) return `−${Math.abs(value)}`;
  return "0";
}

/** The sentence under a row whose write failed. */
const writeError = (t: TFunction, error: unknown) => (error ? t(writeErrorKey(error)) : null);

/** Ids of the texts that describe a control. */
const describedBy = (...ids: (string | false | undefined)[]) => ids.filter(Boolean).join(" ");

/** Why a control is locked: the speaker did not report this value. */
function Unreadable({ id }: Readonly<{ id: string }>) {
  const { t } = useTranslation();
  return (
    <span className="ui-setting-hint" id={id}>
      {t("speakerSettings.clock.timeUnknown")}
    </span>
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

type RowProps = Readonly<{
  deviceId: string;
  settings: Settings;
  locked: boolean;
  /** id of the notice that says why the settings are locked */
  lockedBy?: string;
}>;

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
  const idle = !trimmed || trimmed === name; // nothing to save
  return (
    <SettingRow
      label={t("speakerSettings.name.label")}
      hint={t("speakerSettings.name.hint")}
      error={writeError(t, write.error)}
      onRetry={() => write.mutate(trimmed)}
      saved={write.saved}
    >
      <form
        className="ss-name"
        onSubmit={(event) => {
          event.preventDefault();
          if (!idle && !write.isPending) write.mutate(trimmed);
        }}
      >
        <input
          id={inputId}
          className="ui-input"
          value={value}
          maxLength={30}
          aria-label={t("speakerSettings.name.label")}
          disabled={locked}
          readOnly={write.isPending}
          onChange={(event) => setValue(event.target.value)}
        />
        <button
          type="submit"
          className="btn btn-secondary"
          disabled={locked}
          {...busyProps(write.isPending)}
          // Not disabled: after a save the button has the focus and nothing to save
          aria-disabled={idle || write.isPending || undefined}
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
    </SettingRow>
  );
}

/** A value list writes this long after the last change, or when it loses the focus. */
const CHOICE_SETTLE_MS = 500;

function LanguageRow({ deviceId, settings, locked, lockedBy }: RowProps) {
  const { t, i18n } = useTranslation();
  const write = useSettingWrite(deviceId, (value: number) => setSpeakerLanguage(deviceId, value));
  const names = new Intl.DisplayNames([i18n.language], { type: "language" });
  const options = Object.entries(SPEAKER_LANGUAGES)
    .map(([code, tag]) => ({ code: Number(code), name: names.of(tag) ?? tag }))
    .sort((a, b) => a.name.localeCompare(b.name, i18n.language));
  // With the arrow keys a closed list changes once per step: only the value it rests on is written
  const [choice, setChoice] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const send = () => {
    if (choice === null || sending) return;
    if (choice === settings.values.language) {
      setChoice(null);
      return;
    }
    setSending(true);
    write.mutate(choice, {
      onSettled: () => {
        setSending(false);
        setChoice((latest) => (latest === choice ? null : latest));
      },
    });
  };
  const sendRef = useRef(send);
  sendRef.current = send;
  useEffect(() => {
    if (choice === null || sending) return;
    const timer = setTimeout(() => sendRef.current(), CHOICE_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [choice, sending]);
  const current = choice ?? (write.isPending ? write.variables : settings.values.language);
  const known = current !== null && current !== undefined && current in SPEAKER_LANGUAGES;
  const selectId = useId();
  return (
    <SettingRow
      label={t("speakerSettings.language.label")}
      hint={t("speakerSettings.language.hint")}
      labelId={`${selectId}-label`}
      error={writeError(t, write.error)}
      onRetry={() => {
        const last = write.variables;
        if (last !== undefined) write.mutate(last);
      }}
      saved={write.saved}
    >
      {write.isPending && (
        <span className="ui-spin ss-busy" aria-hidden="true">
          {Icon.Loader(18)}
        </span>
      )}
      <select
        id={selectId}
        className="ui-select ss-select"
        aria-labelledby={`${selectId}-label`}
        value={known ? String(current) : ""}
        aria-describedby={lockedBy}
        disabled={locked}
        onChange={(event) => setChoice(Number(event.target.value))}
        onBlur={send}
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
    </SettingRow>
  );
}

function AutoStandbyRow({ deviceId, settings, locked, lockedBy }: RowProps) {
  const { t } = useTranslation();
  const id = useId();
  const write = useSettingWrite(deviceId, (enabled: boolean) => setAutoStandby(deviceId, enabled));
  const checked = write.isPending ? write.variables : !!settings.values.auto_standby;
  const reasonId = `${id}-reason`;
  const unreadable = settings.values.auto_standby === null;
  return (
    <SettingRow
      label={t("speakerSettings.autoStandby.label")}
      hint={t(
        checked ? "speakerSettings.autoStandby.hintOn" : "speakerSettings.autoStandby.hintOff"
      )}
      labelId={id}
      error={writeError(t, write.error)}
      onRetry={() => write.mutate(!settings.values.auto_standby)}
      saved={write.saved}
    >
      {unreadable && <Unreadable id={reasonId} />}
      <Switch
        checked={checked}
        disabled={locked || unreadable}
        busy={write.isPending}
        labelledBy={id}
        describedBy={describedBy(`${id}-hint`, unreadable && reasonId, lockedBy)}
        onToggle={() => write.mutate(!checked)}
      />
    </SettingRow>
  );
}

function ClockRows({ deviceId, settings, locked, lockedBy }: RowProps) {
  const { t, i18n } = useTranslation();
  const displayId = useId();
  const formatId = useId();
  const display = useSettingWrite(deviceId, (change: { enabled?: boolean; format?: ClockFormat }) =>
    setClockDisplay(deviceId, change)
  );
  const retryDisplay = () => {
    const last = display.variables;
    if (last) display.mutate(last);
  };
  const pending = display.isPending ? display.variables : undefined;
  const enabled = pending?.enabled ?? !!settings.values.clock_display;
  const format = pending?.format ?? settings.values.clock_format;
  const displayUnreadable = settings.values.clock_display === null;
  const formatUnreadable = settings.values.clock_format === null;
  const time = settings.values.clock_time
    ? new Date(settings.values.clock_time).toLocaleTimeString(i18n.language, {
        hour: "2-digit",
        minute: "2-digit",
        hour12: format === "12",
      })
    : null;
  return (
    <>
      <SettingRow
        label={t("speakerSettings.clock.display")}
        hint={t(
          enabled ? "speakerSettings.clock.displayHintOn" : "speakerSettings.clock.displayHintOff"
        )}
        labelId={displayId}
        error={writeError(t, display.variables?.enabled !== undefined && display.error)}
        onRetry={retryDisplay}
        saved={display.saved && display.variables?.enabled !== undefined}
      >
        {displayUnreadable && <Unreadable id={`${displayId}-reason`} />}
        <Switch
          checked={enabled}
          disabled={locked || displayUnreadable}
          busy={display.isPending && pending?.enabled !== undefined}
          labelledBy={displayId}
          describedBy={describedBy(
            `${displayId}-hint`,
            displayUnreadable && `${displayId}-reason`,
            lockedBy
          )}
          onToggle={() => display.mutate({ enabled: !enabled })}
        />
      </SettingRow>
      <SettingRow
        label={t("speakerSettings.clock.format")}
        hint={t("speakerSettings.clock.formatHint")}
        labelId={formatId}
        error={writeError(t, display.variables?.format !== undefined && display.error)}
        onRetry={retryDisplay}
        saved={display.saved && display.variables?.format !== undefined}
      >
        {formatUnreadable && <Unreadable id={`${formatId}-reason`} />}
        <fieldset
          className="ui-chips ss-chips"
          aria-labelledby={formatId}
          aria-describedby={formatUnreadable ? `${formatId}-reason` : lockedBy}
        >
          {(["24", "12"] as const).map((value) => (
            <button
              key={value}
              type="button"
              className="ui-chip"
              aria-pressed={format === value}
              disabled={locked || formatUnreadable}
              {...busyProps(display.isPending)}
              onClick={() => {
                if (!display.isPending && format !== value) display.mutate({ format: value });
              }}
            >
              {t(`speakerSettings.clock.format${value}`)}
            </button>
          ))}
        </fieldset>
      </SettingRow>
      {settings.support.clock_time && (
        // read only: the speaker sets its clock itself (NTP); OCT cannot set it reliably
        <SettingRow
          label={t("speakerSettings.clock.time")}
          hint={t("speakerSettings.clock.timeHint")}
        >
          {time ? (
            <span className="ss-value">{time}</span>
          ) : (
            <span className="ui-setting-hint">{t("speakerSettings.clock.timeUnknown")}</span>
          )}
        </SettingRow>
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
  lockedBy,
}: Readonly<{
  deviceId: string;
  control: LevelControl;
  range: LevelRange;
  value: number | null | undefined;
  locked: boolean;
  lockedBy?: string;
}>) {
  const { t } = useTranslation();
  const id = useId();
  const write = useSettingWrite(deviceId, (next: number) =>
    setSpeakerLevel(deviceId, control, next)
  );
  const step = range.step && range.step > 0 ? range.step : 1;
  const label = t(`speakerSettings.level.${control}.label`);
  const unknown = value === null || value === undefined;
  const reasonId = `${id}-reason`;
  const change = (delta: number) => {
    if (unknown || write.isPending) return;
    const next = Math.min(range.maximum, Math.max(range.minimum, value + delta));
    if (next !== value) write.mutate(next);
  };
  // At a limit and during a write the button only looks disabled: it was just pressed and keeps the focus
  const stepProps = (atLimit: boolean) => ({
    disabled: locked || unknown,
    "aria-disabled": write.isPending || atLimit || undefined,
    "aria-describedby": unknown ? reasonId : lockedBy,
  });
  return (
    <SettingRow
      label={label}
      hint={t(`speakerSettings.level.${control}.hint`)}
      labelId={id}
      error={writeError(t, write.error)}
      onRetry={() => {
        const last = write.variables;
        if (last !== undefined) write.mutate(last);
      }}
    >
      {/* The hidden text below says the new value; "Saved" and the spinner are only for the eye */}
      {write.saved && (
        <span className="ui-setting-saved" aria-hidden="true">
          {Icon.Check(16)}
          {t("common.saved")}
        </span>
      )}
      {write.isPending && (
        <span className="ui-spin ss-busy" aria-hidden="true">
          {Icon.Loader(18)}
        </span>
      )}
      {unknown && <Unreadable id={reasonId} />}
      <fieldset className="ss-stepper" aria-labelledby={id}>
        <button
          type="button"
          className="btn btn-outline btn-icon ss-step"
          aria-label={t("speakerSettings.decrease", { label })}
          title={t("speakerSettings.decrease", { label })}
          {...stepProps(!unknown && value <= range.minimum)}
          onClick={() => change(-step)}
        >
          {Icon.Minus(18)}
        </button>
        <span className="ss-step-value" aria-hidden="true">
          {formatLevel(value)}
        </span>
        <output className="visually-hidden">
          {unknown ? "" : `${label} ${formatLevel(value)}`}
        </output>
        <button
          type="button"
          className="btn btn-outline btn-icon ss-step"
          aria-label={t("speakerSettings.increase", { label })}
          title={t("speakerSettings.increase", { label })}
          {...stepProps(!unknown && value >= range.maximum)}
          onClick={() => change(step)}
        >
          {Icon.Plus(18)}
        </button>
      </fieldset>
    </SettingRow>
  );
}

function AudioModeRow({ deviceId, settings, locked, lockedBy }: RowProps) {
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
    <SettingRow
      label={t("speakerSettings.audioMode.label")}
      hint={t("speakerSettings.audioMode.hint")}
      labelId={id}
      error={writeError(t, write.error)}
      onRetry={() => {
        const last = write.variables;
        if (last !== undefined) write.mutate(last);
      }}
      saved={write.saved}
    >
      <fieldset className="ui-chips ss-chips" aria-labelledby={id} aria-describedby={lockedBy}>
        {(settings.support.audio_modes ?? []).map((mode) => (
          <button
            key={mode}
            type="button"
            className="ui-chip"
            aria-pressed={current === mode}
            disabled={locked}
            {...busyProps(write.isPending)}
            onClick={() => {
              if (!write.isPending && current !== mode) write.mutate(mode);
            }}
          >
            {name(mode)}
          </button>
        ))}
      </fieldset>
    </SettingRow>
  );
}

function BluetoothRows({ deviceId, locked }: Readonly<{ deviceId: string; locked: boolean }>) {
  const { t } = useTranslation();
  const pairing = useSettingWrite(deviceId, () => enterBluetoothPairing(deviceId));
  const clear = useSettingWrite(deviceId, () => clearBluetoothPaired(deviceId));
  const [confirming, setConfirming] = useState(false);
  // Closing the confirmation brings its trigger back: the focus returns to it
  const clearRef = useRef<HTMLButtonElement>(null);
  const refocusRef = useRef(false);
  const closeConfirm = () => {
    refocusRef.current = true;
    setConfirming(false);
  };
  useLayoutEffect(() => {
    if (confirming || !refocusRef.current) return;
    refocusRef.current = false;
    clearRef.current?.focus();
  }, [confirming]);
  return (
    <>
      <SettingRow
        label={t("speakerSettings.bluetooth.pair")}
        hint={t("speakerSettings.bluetooth.pairHint")}
        error={writeError(t, pairing.error)}
        onRetry={() => pairing.mutate(undefined)}
      >
        <button
          type="button"
          className="btn btn-secondary"
          disabled={locked}
          {...busyProps(pairing.isPending)}
          onClick={() => {
            if (!pairing.isPending) pairing.mutate(undefined);
          }}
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
      </SettingRow>
      {/* always there, so that its text is read out when it arrives */}
      <output className="ss-result">
        {pairing.isSuccess && (
          <span className="ss-note">
            <span aria-hidden="true">{Icon.CircleCheck(18)}</span>
            {t("speakerSettings.bluetooth.pairStarted")}
          </span>
        )}
      </output>
      <SettingRow
        label={t("speakerSettings.bluetooth.clear")}
        hint={t("speakerSettings.bluetooth.clearHint")}
        error={writeError(t, clear.error)}
        onRetry={() => clear.mutate(undefined)}
      >
        {!confirming && (
          <button
            type="button"
            className="btn btn-danger-outline"
            ref={clearRef}
            disabled={locked}
            {...busyProps(clear.isPending)}
            onClick={() => {
              if (!clear.isPending) setConfirming(true);
            }}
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
      </SettingRow>
      {confirming && (
        <fieldset className="ss-confirm" aria-label={t("speakerSettings.bluetooth.confirmTitle")}>
          <p className="ss-confirm-text">
            <span aria-hidden="true">{Icon.Alert(18)}</span>
            {t("speakerSettings.bluetooth.confirmText")}
          </p>
          <div className="ss-confirm-actions">
            <button
              type="button"
              className="btn btn-outline"
              ref={focusOnMount}
              onClick={closeConfirm}
            >
              {t("common.cancel")}
            </button>
            <button
              type="button"
              className="btn btn-danger"
              data-test="bluetooth-clear-confirm"
              onClick={() => {
                closeConfirm();
                clear.mutate(undefined);
              }}
            >
              {t("speakerSettings.bluetooth.confirmButton")}
            </button>
          </div>
        </fieldset>
      )}
      {/* always there, so that its text is read out when it arrives */}
      <output className="ss-result">
        {clear.isSuccess && (
          <span className="ss-note">
            <span aria-hidden="true">{Icon.CircleCheck(18)}</span>
            {t("speakerSettings.bluetooth.cleared")}
          </span>
        )}
      </output>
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
        <Loading variant="page" label={t("speakerSettings.loading")} />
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
  const lockedBy = locked ? noticeId : undefined;
  const props = { deviceId, settings, locked, lockedBy };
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
        <output className="wz-status wz-status--warning" id={noticeId}>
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
            onClick={() => {
              if (query.isFetching) return;
              void query.refetch().then(({ data }) => {
                if (data?.reachable) focusSurroundings(null); // the notice is gone, and its button
              });
            }}
            {...busyProps(query.isFetching)}
          >
            {t("common.retry")}
          </button>
        </output>
      )}
      <div className="ss-cards">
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
                lockedBy={lockedBy}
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
          disabled={locked}
          {...busyProps(refresh.isPending)}
          onClick={() => {
            if (!refresh.isPending) refresh.mutate(undefined);
          }}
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
