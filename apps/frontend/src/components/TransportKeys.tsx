import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { busyProps } from "../utils/busy";
import { Icon } from "./Icon";

export type TransportKey = "PREV_TRACK" | "PLAY_PAUSE" | "NEXT_TRACK" | "SHUFFLE" | "REPEAT";

interface TransportKeysProps {
  playing: boolean;
  /** Shuffle/repeat only work for sources that know tracks; otherwise they stay visible but disabled. */
  showModes: boolean;
  /** The speaker allows previous / next (skip_previous_enabled / skip_enabled); otherwise visible but disabled. */
  canPrev: boolean;
  canNext: boolean;
  /** False: play has nothing to start (no source and no last preset). */
  canPlay?: boolean;
  /** The speaker's playback keys do nothing for this source (the source is controlled elsewhere): the three keys stay in place, dashed and aria-disabled. */
  inert: "aux" | "bluetooth" | null;
  /** Radio plays: without previous and next the note under the keys says why. */
  radio?: boolean;
  /** id of the visible text that says why the keys are locked (standby, zone member). */
  lockedBy?: string;
  disabled: boolean;
  busyKey: TransportKey | null;
  onKey: (key: TransportKey) => void;
  /** Settings the speaker reports; null/absent = not reported, the key stays visible but disabled. */
  shuffle?: string | null;
  repeat?: string | null;
}

/**
 * Below the now-playing block: previous, play/pause and next, and under them, centred in the gaps,
 * shuffle and repeat (five round keys that interlock like rings). The block has the same height for
 * every source, so the card never jumps.
 */
export default function TransportKeys({
  playing,
  showModes,
  canPrev,
  canNext,
  canPlay = true,
  inert,
  radio = false,
  lockedBy,
  disabled,
  busyKey,
  onKey,
  shuffle = null,
  repeat = null,
}: Readonly<TransportKeysProps>) {
  const { t } = useTranslation();
  const busy = busyKey !== null;
  const radioNote = radio && !inert && canPlay && !canPrev && !canNext;
  // The visible reason of a locked key
  const reason = radioNote ? "dv-radio-hint" : lockedBy;

  /** While a key's command runs all keys ignore clicks, but none is `disabled`: that would drop the focus. */
  const send = (id: TransportKey) => () => {
    if (!busy) onKey(id);
  };
  const busyState = (id: TransportKey) => ({
    ...busyProps(busy),
    "aria-busy": busyKey === id || undefined,
  });

  const key = (
    id: TransportKey,
    icon: ReactElement,
    spinner: ReactElement,
    label: string,
    primary = false,
    unsupported = false,
    describedBy?: string
  ) => (
    <button
      type="button"
      className={`lc-key${primary ? " lc-key--primary" : ""}${inert ? " lc-key--inert" : ""}`}
      {...busyState(id)}
      onClick={inert ? undefined : send(id)}
      aria-disabled={inert || busy ? true : undefined}
      disabled={!inert && (unsupported || disabled)}
      aria-label={label}
      title={label}
      aria-describedby={inert ? "dv-inert-hint" : describedBy}
      data-test={`dv-${id}`}
    >
      {busyKey === id ? <span className="ui-spin">{spinner}</span> : icon}
    </button>
  );

  const modesLocked = !showModes || disabled;
  const inertReason = inert ? "dv-inert-hint" : reason;
  const modesReason = modesLocked ? inertReason : undefined;
  const repeatLabel = t("player.repeat.label", {
    mode: t(`player.repeat.${repeat ?? "REPEAT_OFF"}`, { defaultValue: repeat }),
  });

  return (
    <div
      className="lc-transport dv-keys dv-keys--tp"
      role="group"
      aria-label={t("player.playbackTitle")}
      data-test="dv-keys"
    >
      {key(
        "PREV_TRACK",
        Icon.SkipBack(20),
        Icon.Loader(20),
        t("player.prevTrack"),
        false,
        !canPrev,
        canPrev && !disabled ? undefined : reason
      )}
      {key(
        "PLAY_PAUSE",
        playing ? Icon.Pause(26) : Icon.Play(26),
        Icon.Loader(26),
        playing ? t("player.pause") : t("player.play"),
        true,
        !canPlay,
        canPlay ? (disabled && lockedBy) || undefined : "dv-play-hint"
      )}
      {key(
        "NEXT_TRACK",
        Icon.SkipForward(20),
        Icon.Loader(20),
        t("player.nextTrack"),
        false,
        !canNext,
        canNext && !disabled ? undefined : reason
      )}
      <div className="tp-row" data-test="dv-modes">
        <button
          type="button"
          className="tp-key"
          {...busyState("SHUFFLE")}
          onClick={send("SHUFFLE")}
          disabled={modesLocked || shuffle === null}
          aria-pressed={shuffle === "SHUFFLE_ON"}
          aria-label={t("player.shuffle.label")}
          title={t("player.shuffle.label")}
          aria-describedby={modesReason}
          data-test="dv-SHUFFLE"
        >
          {busyKey === "SHUFFLE" ? (
            <span className="ui-spin">{Icon.Loader(18)}</span>
          ) : (
            Icon.Shuffle(18)
          )}
        </button>
        <button
          type="button"
          // The name carries the mode; the class gives the on-state its ring and dot.
          className={`tp-key${repeat === null || repeat === "REPEAT_OFF" ? "" : " tp-key--on"}`}
          {...busyState("REPEAT")}
          onClick={send("REPEAT")}
          disabled={modesLocked || repeat === null}
          aria-label={repeatLabel}
          title={repeatLabel}
          aria-describedby={modesReason}
          data-test="dv-REPEAT"
        >
          {busyKey === "REPEAT" ? (
            <span className="ui-spin">{Icon.Loader(18)}</span>
          ) : (
            Icon.Repeat(18)
          )}
          {repeat === "REPEAT_ONE" && (
            <span className="tp-badge" aria-hidden="true">
              1
            </span>
          )}
        </button>
      </div>
      {inert && (
        <p id="dv-inert-hint" className="dv-keys-note dv-keys-inert" data-test="dv-inert-hint">
          {Icon.Info(16)}
          {t(`device.inert.${inert}`)}
        </p>
      )}
      {radioNote && (
        <p id="dv-radio-hint" className="dv-keys-note" data-test="dv-radio-hint">
          {t("device.radioNoSkip")}
        </p>
      )}
      {!canPlay && !inert && (
        <p id="dv-play-hint" className="dv-keys-note" data-test="dv-play-hint">
          {t("device.nothingToPlay")}
        </p>
      )}
    </div>
  );
}
