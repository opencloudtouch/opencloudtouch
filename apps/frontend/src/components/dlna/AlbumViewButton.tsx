import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "../Icon";
import { getAlbumRoot } from "../../api/dlna";
import { busyProps } from "../../utils/busy";

interface Props {
  serverId: string;
  onOpen: (objectId: string) => void;
  /** The browser's current folder: a navigation to another one cancels a pending lookup. */
  folderId: string;
  onBusyChange?: (busy: boolean) => void;
  /** A failed lookup, null when a new one starts; a cancelled lookup reports nothing. */
  onError?: (error: unknown) => void;
  /** The server has no album folder: the parent says so. */
  onNone?: () => void;
}

/** Jumps to the server's album folder; looked up on click only, locked when the server has none. */
export default function AlbumViewButton({
  serverId,
  onOpen,
  folderId,
  onBusyChange,
  onError,
  onNone,
}: Readonly<Props>) {
  const { t } = useTranslation();
  const [none, setNone] = useState(false);
  const [pending, setPending] = useState<AbortController | null>(null);
  const busy = pending !== null;
  useEffect(() => onBusyChange?.(busy), [busy, onBusyChange]);
  // The last action wins: another navigation (or unmount) aborts the lookup.
  useEffect(() => () => pending?.abort(), [pending, folderId]);

  const press = async () => {
    if (busy || none) return;
    const lookup = new AbortController();
    const done = () => setPending((p) => (p === lookup ? null : p));
    lookup.signal.addEventListener("abort", done);
    setPending(lookup);
    onError?.(null);
    try {
      const id = await getAlbumRoot(serverId, lookup.signal);
      if (lookup.signal.aborted) return;
      if (id === null) {
        setNone(true);
        onNone?.();
      } else onOpen(id);
    } catch (error) {
      // the button stays either way, the user can press it again
      if (!lookup.signal.aborted) onError?.(error);
    } finally {
      done();
    }
  };

  // Icon only on phones: the tooltip says where it goes, the label stays the accessible name.
  // It stays when there is no album folder (the focus is on it); the tooltip then says why.
  const label = t("dlna.album.open");
  return (
    <button
      type="button"
      className="btn btn-ghost rs-album"
      title={none ? t("dlna.album.none") : label}
      {...busyProps(busy)}
      aria-disabled={busy || none || undefined}
      onClick={() => void press()}
    >
      {busy ? <span className="spinner-small" aria-hidden="true" /> : Icon.Albums(18)}
      <span className="dlb-lbl">{label}</span>
    </button>
  );
}
