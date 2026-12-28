import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { getFirstChildAudio, type DlnaItem, type DlnaSaveRequest } from "../../api/dlna";
import { dlnaPrefillKey } from "../../hooks/useDlna";
import { controlInUse, focusSurroundings } from "../../utils/focus";
import { Icon } from "../Icon";
import Loading from "../Loading";
import type { Preset } from "../PresetRow";
import DlnaBrowser, { type BusyAction, type PlayMark } from "./DlnaBrowser";
import type { components } from "../../api/generated/schema";
import DlnaServerList from "./DlnaServerList";
import { resolveDlnaPrefill, type DlnaPrefill } from "./resolveDlnaPrefill";
import "./DlnaPane.css";

interface Props {
  deviceId: string;
  /** Preset mode: the slot a selection is saved to. */
  presetNumber?: number;
  existingPreset?: Pick<Preset, "dlna" | "source_account" | "station_url"> | null;
  /** The page saves: the dialog closes at once and the slot shows the progress. */
  onSave?: (request: DlnaSaveRequest) => void;
  /** Play mode: a selection plays at once instead (same checks before it). */
  onPlay?: (request: components["schemas"]["DlnaPlayRequest"]) => void;
  /** Play mode's "Save as preset": the request without its slot, which the user picks next. */
  onSaveAs?: (request: Omit<DlnaSaveRequest, "preset_number">, title: string) => void;
  /** Play mode: the row of the running start or of the item the speaker plays. */
  playMark?: PlayMark;
  /** Dialog head slot for the browser's folder navigation. */
  navTarget?: HTMLElement | null;
  /** Called when a link leads out of the dialog. */
  onLeave?: () => void;
}

interface Selection {
  item: DlnaItem;
  parentId: string;
  index?: number;
  /** Play mode: save as a preset instead of playing. */
  save?: boolean;
}

interface Warning extends Selection {
  reason: "noAudioFirst" | "subfolderFirst";
}

// Literal keys: the i18n check finds each used key in the code.
const WARNING_TEXT = {
  save: {
    noAudioFirst: "dlna.save.noAudioFirst",
    subfolderFirst: "dlna.save.subfolderFirst",
  },
  play: {
    noAudioFirst: "browse.noAudioFirst",
    subfolderFirst: "browse.subfolderFirst",
  },
} as const;

/** DLNA tab of the preset dialog: server list -> browser -> hand the selected item to the page. */
export default function DlnaPane({
  deviceId,
  presetNumber,
  existingPreset,
  onSave,
  onPlay,
  onSaveAs,
  playMark,
  navTarget,
  onLeave,
}: Readonly<Props>) {
  const { t } = useTranslation();
  const editing = !!existingPreset?.dlna;
  const account = existingPreset?.source_account;
  const url = existingPreset?.station_url;
  const queryClient = useQueryClient();
  // A reopen starts at the location resolved last time; the fresh answer only refreshes the cache.
  const [cached] = useState(() =>
    editing
      ? queryClient.getQueryData<DlnaPrefill>(dlnaPrefillKey(deviceId, account, url))
      : undefined
  );
  // null = the saved location is still being resolved
  const [prefill, setPrefill] = useState<DlnaPrefill | null>(
    cached ?? (editing ? null : { server: null })
  );
  const [server, setServer] = useState(cached?.server ?? null);
  const [warn, setWarn] = useState<Warning | null>(null);
  // The button whose folder is being checked before it is saved or played.
  const [busyOn, setBusyOn] = useState<BusyAction | null>(null);
  // The server the user opened or came back from here (not the one of the saved preset).
  const [visited, setVisited] = useState<string | undefined>();
  const rootRef = useRef<HTMLDivElement>(null);
  /** The button that raised the warning: it takes the focus back when the warning goes. */
  const triggerRef = useRef<Element | null>(null);
  // A long list scrolled down hides the warning above it; scrolling down would load more pages.
  const revealWarning = useCallback((el: HTMLButtonElement | null) => {
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: "center" });
  }, []);

  useEffect(() => {
    if (!editing) return;
    const controller = new AbortController();
    resolveDlnaPrefill(deviceId, { source_account: account, station_url: url }, controller.signal)
      .then((p) => {
        if (controller.signal.aborted) return;
        const key = dlnaPrefillKey(deviceId, account, url);
        // Failures and notices are never cached: the next open asks again.
        if (p.server && !p.notice) {
          queryClient.setQueryDefaults(key, { gcTime: Infinity });
          queryClient.setQueryData(key, p);
        } else queryClient.removeQueries({ queryKey: key, exact: true });
        if (cached) return;
        setPrefill(p);
        setServer(p.server);
      })
      .catch(() => {
        if (!controller.signal.aborted && !cached) setPrefill({ server: null });
      });
    return () => controller.abort();
  }, [editing, deviceId, account, url, queryClient, cached]);

  if (!prefill) {
    return (
      <div className="dlp-loading">
        <Loading label={t("dlna.pane.loading")} />
      </div>
    );
  }

  // index and cover let the backend skip its own lookups; confirm skips its audio-first check.
  const save = (sel: Selection, confirm = false) => {
    if (!server) return;
    setWarn(null);
    if (onPlay && !sel.save) {
      onPlay({
        kind: "dlna",
        server_id: server.id,
        object_id: sel.item.id,
        is_container: sel.item.is_container,
        name: sel.item.title,
      });
      return;
    }
    const request = {
      device_id: deviceId,
      server_id: server.id,
      parent_id: sel.parentId,
      object_id: sel.item.id,
      ...(sel.index !== undefined && { index: sel.index }),
      ...(sel.item.album_art_url && { artwork_url: sel.item.album_art_url }),
      ...(sel.item.artist && { artist: sel.item.artist }),
      ...(confirm && { confirm }),
    };
    if (onPlay) onSaveAs?.(request, sel.item.title);
    else if (onSave && presetNumber !== undefined)
      onSave({ ...request, preset_number: presetNumber });
  };

  const select = async (item: DlnaItem, parentId: string, index?: number, asPreset?: boolean) => {
    const sel = { item, parentId, index, save: asPreset };
    if (busyOn) return;
    triggerRef.current = controlInUse();
    if (item.is_container && server) {
      setBusyOn({ id: item.id, save: !onPlay || !!asPreset });
      // A failed check (null) saves without confirm: the backend then checks the folder itself.
      const first = await getFirstChildAudio(server.id, item.id)
        .catch(() => null)
        .finally(() => setBusyOn(null));
      if (first && !first.first_child_is_audio) {
        const reason = first.first_child_is_container ? "subfolderFirst" : "noAudioFirst";
        setWarn({ ...sel, reason });
        return;
      }
      save(sel, first !== null);
    } else save(sel);
  };

  /** Before the warning goes away with the button that has the focus. */
  const leaveWarning = () => {
    const trigger = triggerRef.current;
    if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    else focusSurroundings(rootRef.current);
  };

  // A warning in play mode is worded for the action that raised it.
  const playing = !!onPlay && !warn?.save;
  const resumeHere = server !== null && server.id === prefill.server?.id;

  return (
    <div className="dlp" ref={rootRef}>
      {prefill.notice && (
        <output className="wz-status">
          <span className="wz-icon" aria-hidden="true">
            {Icon.Info(18)}
          </span>
          <span className="wz-status-body">
            <span className="wz-status-text">{t(`dlna.pane.${prefill.notice}`)}</span>
          </span>
        </output>
      )}
      {warn && (
        <div key={warn.item.id} className="wz-status wz-status--warning dlp-warn" role="alert">
          <span className="wz-icon" aria-hidden="true">
            {Icon.Alert(22)}
          </span>
          <div className="wz-status-body">
            <p className="wz-status-text">
              {t(WARNING_TEXT[playing ? "play" : "save"][warn.reason])}
            </p>
          </div>
          <div className="dlp-warn-acts">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                leaveWarning();
                setWarn(null);
              }}
            >
              {t("dlna.save.chooseAnother")}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              ref={revealWarning}
              onClick={() => {
                leaveWarning();
                save(warn, true);
              }}
            >
              {t(playing ? "browse.playAnyway" : "dlna.save.saveAnyway")}
            </button>
          </div>
        </div>
      )}
      {server ? (
        <DlnaBrowser
          key={server.id}
          serverId={server.id}
          serverName={server.name}
          startObjectId={resumeHere ? prefill.startObjectId : undefined}
          focusObjectId={resumeHere ? prefill.focusId : undefined}
          onSelect={(item, parentId, index) => void select(item, parentId, index)}
          onSaveAs={onPlay && ((item, parentId, index) => void select(item, parentId, index, true))}
          busy={busyOn !== null}
          busyOn={busyOn ?? undefined}
          playMode={!!onPlay}
          presetNumber={presetNumber}
          playMark={playMark}
          focusPath={visited === server.id}
          onLeave={onLeave}
          onAllServers={() => {
            setVisited(server.id);
            setServer(null);
            setWarn(null);
          }}
          navTarget={navTarget}
        />
      ) : (
        <DlnaServerList
          deviceId={deviceId}
          focusServerId={visited}
          onLeave={onLeave}
          onOpenServer={(id, name) => {
            setVisited(id);
            setServer({ id, name });
          }}
        />
      )}
      {/* words only: the spinner is in the pressed button */}
      {busyOn && presetNumber !== undefined && (
        <output className="dlp-loading">{t("dlna.save.saving", { number: presetNumber })}</output>
      )}
    </div>
  );
}
