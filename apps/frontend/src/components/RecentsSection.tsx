import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
} from "react";
import { useTranslation } from "react-i18next";
import { getRecents, type RecentItem } from "../api/devices";
import { formatPlayedAt } from "../utils/formatPlayedAt";
import { SlotPicker, type RadioStation } from "./RadioSearch";
import { Icon } from "./Icon";
import LoadError from "./LoadError";
import Loading from "./Loading";
import "./PresetRow.css";
import "./RecentsSection.css";

/** OCT keeps this many recents per speaker (backend MAX_RECENTS_PER_DEVICE). */
const LIMIT = 50;
/** Shown at first; "Show more" adds as many again. */
const PAGE = 10;
const RADIO_SOURCE = "LOCAL_INTERNET_RADIO";

/** Radio played through OCT (stream URL or TuneIn id) and replayable media library entries. */
const canSave = (r: RecentItem) =>
  (r.source === RADIO_SOURCE && !!(r.stream_url || r.tunein_id)) ||
  (r.source === "STORED_MUSIC" && r.playable);

/** Source icon and word of an entry; never the icon alone. */
const SOURCES: Record<string, { icon: (s?: number) => ReactElement; label: string }> = {
  [RADIO_SOURCE]: { icon: Icon.Radio, label: "device.recentsSourceRadio" },
  STORED_MUSIC: { icon: Icon.Server, label: "player.source.storedMusic" },
  SPOTIFY: { icon: Icon.Music, label: "player.source.spotify" },
};
const sourceOf = (r: RecentItem) => SOURCES[r.source] ?? { icon: Icon.Music, label: r.source };

/** The station a recent is saved as, through the preset dialog's stream URL or TuneIn path. */
export function recentStation(r: RecentItem): RadioStation {
  return {
    stationuuid: r.tunein_id ?? `manual-${Date.now()}`,
    name: r.name,
    country: "",
    url: r.stream_url ?? "",
    favicon: r.image_url ?? undefined,
  };
}

interface RecentsSectionProps {
  deviceId: string;
  /** Source and name the speaker plays now: marks that entry and reloads the list on a change. */
  playingSource?: string | null;
  playingName?: string | null;
  /** Zone member: playing is not possible (the master plays). */
  disabled?: boolean;
  presets: Readonly<Record<number, { station_name: string } | undefined>>;
  onPlay: (recent: RecentItem) => Promise<void>;
  onSave: (recent: RecentItem, presetNumber: number) => void;
}

/** "Recently played": OCT's recents of the speaker; tap plays, the save button stores a preset. */
export default function RecentsSection({
  deviceId,
  playingSource,
  playingName,
  disabled = false,
  presets,
  onPlay,
  onSave,
}: Readonly<RecentsSectionProps>) {
  const { t, i18n } = useTranslation();
  const [recents, setRecents] = useState<RecentItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [shownCount, setShownCount] = useState(PAGE);
  const [starting, setStarting] = useState<number | null>(null);
  const [saving, setSaving] = useState<RecentItem | null>(null);

  const deviceRef = useRef(deviceId);
  deviceRef.current = deviceId;

  const load = useCallback(async () => {
    try {
      const list = await getRecents(deviceId);
      if (deviceRef.current !== deviceId) return; // an answer for the previous device
      setRecents(Array.isArray(list) ? list.filter((r) => r.playable) : []);
      setFailed(false);
    } catch {
      if (deviceRef.current === deviceId) setFailed(true);
    }
  }, [deviceId]);

  // A new device starts with its own list, not the previous one
  useEffect(() => {
    setRecents(null);
    setFailed(false);
    setShownCount(PAGE);
  }, [deviceId]);

  useEffect(() => {
    void load();
  }, [load, playingSource, playingName]);

  const play = async (recent: RecentItem) => {
    if (disabled || starting !== null) return;
    setStarting(recent.id);
    try {
      await onPlay(recent);
    } finally {
      setStarting(null);
    }
  };

  // The section takes the focus of a Retry that goes away
  const sectionRef = useRef<HTMLElement>(null);
  const retry = () => {
    sectionRef.current?.focus();
    void load();
  };

  // "Show more" hands the focus to the first new row: the button moves down or goes away
  const listRef = useRef<HTMLUListElement>(null);
  const focusRowRef = useRef<number | null>(null);
  const showMore = () => {
    focusRowRef.current = shownCount;
    setShownCount((n) => n + PAGE);
  };
  useLayoutEffect(() => {
    if (focusRowRef.current === null) return;
    const row = listRef.current?.children[focusRowRef.current];
    focusRowRef.current = null;
    row?.querySelector<HTMLElement>(".pr-main")?.focus();
  }, [shownCount]);

  const shown = recents?.slice(0, shownCount) ?? [];
  // The newest entry with the playing source and name is the one that plays
  const playingId =
    playingName && recents?.find((r) => r.source === playingSource && r.name === playingName)?.id;
  const title = t("device.recentsTitle");
  const atLimit = shown.length >= LIMIT;

  return (
    <section
      ref={sectionRef}
      className="dv-sec"
      aria-labelledby="dv-recents-title"
      tabIndex={-1}
      data-test="dv-recents"
    >
      <div className="dv-sec-head">
        <h2 id="dv-recents-title" className="ui-h3">
          {title}
        </h2>
        {!failed && !!recents?.length && (
          <span className="ui-small rc-count" aria-live="polite">
            {t("device.recentsCount", { shown: shown.length, limit: LIMIT })}
          </span>
        )}
      </div>

      {failed && (
        <LoadError
          variant="inline"
          title={t("device.recentsLoadFailed")}
          message={t("device.recentsLoadFailedText")}
          onRetry={retry}
        />
      )}

      {!failed && recents === null && <Loading label={t("common.loading")} />}

      {!failed && recents?.length === 0 && (
        <div className="rc-empty">
          <span aria-hidden="true">{Icon.History(32)}</span>
          <p>{t("device.recentsEmpty")}</p>
          <p className="ui-small">{t("device.recentsEmptyHint")}</p>
        </div>
      )}

      {!failed && shown.length > 0 && (
        <>
          <ul ref={listRef} className="rc-list" aria-label={title}>
            {shown.map((r) => (
              <li key={r.id}>
                <RecentRow
                  recent={r}
                  playing={r.id === playingId}
                  starting={starting === r.id}
                  disabled={disabled}
                  time={formatPlayedAt(r.played_at, t, i18n.language)}
                  onPlay={() => void play(r)}
                  onSave={canSave(r) ? () => setSaving(r) : undefined}
                />
              </li>
            ))}
          </ul>
          {(recents?.length ?? 0) > shown.length && (
            <button
              type="button"
              className="btn btn-outline rc-btn rc-btn--wide"
              onClick={showMore}
            >
              {t("device.recentsMore")}
            </button>
          )}
          <p className="ui-small rc-hint">
            {atLimit ? t("device.recentsAllShown") : t("device.recentsKeepHint", { limit: LIMIT })}
          </p>
        </>
      )}

      {saving && (
        <SlotPicker
          title={saving.name}
          presets={presets}
          onPick={(n) => {
            onSave(saving, n);
            setSaving(null);
          }}
          onCancel={() => setSaving(null)}
        />
      )}
    </section>
  );
}

/** One entry: cover, name, source and time; the row plays, the trailing button saves. */
function RecentRow({
  recent,
  playing,
  starting,
  disabled,
  time,
  onPlay,
  onSave,
}: Readonly<{
  recent: RecentItem;
  playing: boolean;
  starting: boolean;
  disabled: boolean;
  time: string;
  onPlay: () => void;
  onSave?: () => void;
}>) {
  const { t } = useTranslation();
  const [failedLogo, setFailedLogo] = useState<string | null>(null);
  const factId = useId();
  const { name, image_url: logo } = recent;
  const source = sourceOf(recent);
  const sourceWord = t(source.label);
  const saveLabel = t("browse.saveLabel", { title: name });
  let fact;
  if (starting) {
    fact = (
      <>
        <span className="ui-spin">{Icon.Loader(16)}</span>
        <span>{t("device.prStarting")}</span>
      </>
    );
  } else {
    fact = (
      <>
        {playing && (
          <>
            <span className="rc-playing">
              {Icon.Play(14)}
              {t("browse.playing")}
            </span>
            <span aria-hidden="true">·</span>
          </>
        )}
        <span className="rc-fact">
          <span className="rc-src">{source.icon(14)}</span>
          <span>{playing ? sourceWord : `${sourceWord} · ${time}`}</span>
        </span>
      </>
    );
  }
  const rowClass = ["pr", "rc-row"];
  if (playing) rowClass.push("pr--playing");
  if (starting) rowClass.push("pr--starting");
  if (disabled) rowClass.push("pr--dis");
  return (
    <div className={rowClass.join(" ")}>
      <button
        type="button"
        className="pr-main"
        onClick={disabled || starting ? undefined : onPlay}
        aria-disabled={disabled || starting || undefined}
        aria-busy={starting || undefined}
        aria-label={t("browse.playLabel", { title: name })}
        aria-describedby={factId}
        title={name}
      >
        <span className="pb-logo rc-cov" aria-hidden="true">
          {logo && logo !== failedLogo ? (
            <img src={logo} alt="" className="pb-favicon" onError={() => setFailedLogo(logo)} />
          ) : (
            source.icon(20)
          )}
        </span>
        <span className="pr-txt">
          <span className="pr-name">{name}</span>
          <span className="pr-state" id={factId}>
            {fact}
          </span>
        </span>
      </button>
      {onSave && (
        <button
          type="button"
          className="pr-edit"
          onClick={onSave}
          aria-label={saveLabel}
          title={saveLabel}
        >
          <span aria-hidden="true">{Icon.Save(20)}</span>
        </button>
      )}
    </div>
  );
}
