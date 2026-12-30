import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { getAvatarColor, getStationInitials } from "../utils/stationAvatar";
import { Icon } from "./Icon";
import type { PresetSourceTab } from "../api/presets";
import "./PresetRow.css";

export interface Preset {
  station_uuid?: string;
  station_name: string;
  station_url?: string;
  station_favicon?: string;
  source?: string; // TUNEIN, INTERNET_RADIO, LOCAL_INTERNET_RADIO, etc.
  dlna?: boolean;
  source_account?: string | null;
  /** DLNA track artist, shown muted on the second line. */
  station_artist?: string | null;
  /** The preset dialog tab the edit button opens. */
  source_tab?: PresetSourceTab;
}

export type PresetRowState =
  | "idle"
  | "playing"
  | "paused"
  | "starting"
  | "buffering"
  | "failed"
  | "saving";

interface PresetRowProps {
  number: number;
  preset?: Preset | null;
  state: PresetRowState;
  /** Why the start failed, one translated sentence; shown under the row while it is "failed". */
  failReason?: string | null;
  /** Zone member: the large button is announced as unavailable and does nothing. Changing the station stays possible (database only). */
  disabled?: boolean;
  /** Large area: starts, pauses or resumes the preset (a toggle). */
  onToggle: () => void;
  /** Small button (or the whole empty row): opens the station assignment. */
  onChange: () => void;
}

/** The station's own logo, else a sign for the media library or the initials of the station. */
function PresetLogo({ preset }: Readonly<{ preset: Preset }>) {
  const { t } = useTranslation();
  // Keyed by URL: a new logo URL is tried again without a remount.
  const [failedLogo, setFailedLogo] = useState<string | null>(null);
  const logo = preset.station_favicon;
  if (logo && logo !== failedLogo) {
    return <img src={logo} alt="" className="pb-favicon" onError={() => setFailedLogo(logo)} />;
  }
  if (preset.dlna) {
    return (
      <span className="pb-dlna">
        <span aria-hidden="true">{Icon.HardDrive(22)}</span>
        <span className="visually-hidden">{t("presets.dlnaBadge")}</span>
      </span>
    );
  }
  const name = preset.station_name;
  return (
    <span className="pb-avatar" style={{ backgroundColor: getAvatarColor(name) }}>
      {getStationInitials(name)}
    </span>
  );
}

/** One of the six preset rows: a toggle with a state line and its own small "change" button. */
export default function PresetRow({
  number,
  preset,
  state,
  failReason,
  disabled = false,
  onToggle,
  onChange,
}: Readonly<PresetRowProps>) {
  const { t } = useTranslation();
  const stateId = useId();
  const reasonId = useId();
  const reason = state === "failed" ? failReason : null;
  const saving = state === "saving";
  const savingLine = saving && (
    <>
      <span className="ui-spin">{Icon.Loader(16)}</span>
      <span>{t("dlna.save.saving", { number })}</span>
    </>
  );

  if (!preset) {
    return (
      <div className="pr pr--empty" data-testid={`preset-${number}`}>
        <button
          type="button"
          className="pr-main"
          onClick={saving ? undefined : onChange}
          aria-disabled={saving || undefined}
          aria-busy={saving || undefined}
          aria-label={t("presets.assignPresetNumber", { number })}
          aria-describedby={saving ? stateId : undefined}
          data-testid={`preset-empty-${number}`}
        >
          <span className="pr-num" aria-hidden="true">
            {number}
          </span>
          <span className="pr-txt">
            <span className="pr-name">
              <span className="pr-plus" aria-hidden="true">
                {Icon.Plus(18)}
              </span>
              {t("presets.assignPreset")}
            </span>
            <span className="pr-state" id={stateId}>
              {savingLine}
            </span>
          </span>
        </button>
      </div>
    );
  }

  const name = preset.station_name;
  const busy = state === "starting" || state === "buffering" || saving;
  const label =
    state === "playing"
      ? t("device.presetPause", { n: number, name })
      : t("device.presetPlay", { n: number, name });
  const changeLabel = t("device.presetChange", { n: number });
  const rowClass = ["pr", state !== "idle" && `pr--${state}`, disabled && "pr--dis"]
    .filter(Boolean)
    .join(" ");

  const row = (
    <div className={rowClass} data-testid={`preset-${number}`}>
      <button
        type="button"
        className="pr-main"
        onClick={disabled || busy ? undefined : onToggle}
        aria-disabled={disabled || busy || undefined}
        aria-busy={busy || undefined}
        aria-label={label}
        aria-describedby={reason ? `${stateId} ${reasonId}` : stateId}
        title={name}
        data-testid={`preset-play-${number}`}
      >
        <span className="pr-num" aria-hidden="true">
          {number}
        </span>
        <div className="pb-logo" aria-hidden={preset.dlna ? undefined : true}>
          <PresetLogo preset={preset} />
        </div>
        <span className="pr-txt">
          <span className="pr-name">{name}</span>
          {/* Line 2 is always rendered with a fixed height: rows never change height. */}
          <span className="pr-state" id={stateId}>
            {preset.station_artist && (
              <>
                <span className="pr-artist" title={preset.station_artist}>
                  {preset.station_artist}
                </span>{" "}
              </>
            )}
            {state === "playing" && (
              <>
                {Icon.Volume2(16)}
                <span>{t("device.prRunning")}</span>
              </>
            )}
            {state === "paused" && (
              <>
                {Icon.Pause(16)}
                <span>{t("device.prPaused")}</span>
              </>
            )}
            {state === "starting" && (
              <>
                <span className="ui-spin">{Icon.Loader(16)}</span>
                <span>{t("device.prStarting")}</span>
              </>
            )}
            {state === "buffering" && (
              <>
                <span className="pr-eq">{Icon.Equalizer(16)}</span>
                <span>{t("device.prBuffering")}</span>
              </>
            )}
            {savingLine}
            {state === "failed" && (
              <>
                {Icon.CircleX(16)}
                <span>{t("device.prFailed")}</span>
              </>
            )}
          </span>
        </span>
      </button>
      <button
        type="button"
        className="pr-edit"
        onClick={onChange}
        aria-label={changeLabel}
        title={changeLabel}
        data-testid={`preset-change-${number}`}
      >
        <span aria-hidden="true">{Icon.Pencil(20)}</span>
      </button>
    </div>
  );
  // Always the same wrapper: adding it only on a failure would remount the pressed play button and drop the focus
  return (
    <div className="pr-wrap">
      {row}
      {reason && (
        <p className="pr-reason ui-field-error" id={reasonId}>
          {Icon.CircleX(16)}
          <span>{reason}</span>
        </p>
      )}
    </div>
  );
}
