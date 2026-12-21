"""Models for DLNA media servers and browse results."""

from dataclasses import dataclass
from typing import Annotated

from pydantic import Field

# Backend-only DIDL attributes: kept out of the API contract.
_Internal = Field(exclude=True)


@dataclass(frozen=True)
class DlnaServer:
    """A discovered DLNA/UPnP media server."""

    id: str
    name: str
    location: str
    control_url: str


@dataclass(frozen=True)
class DlnaItem:
    """A DLNA ContentDirectory item or container."""

    id: str
    parent_id: str
    title: str
    is_container: bool

    resource_url: str | None = None
    media_class: str | None = None

    artist: str | None = None
    album: str | None = None
    genre: str | None = None
    creator: str | None = None
    album_art_url: str | None = None

    duration: str | None = None
    size: int | None = None
    bitrate: int | None = None
    sample_frequency: int | None = None
    bits_per_sample: int | None = None
    audio_channels: int | None = None
    protocol_info: str | None = None

    ref_id: Annotated[str | None, _Internal] = None  # UPnP reference item target
    # Direct children of a container (DIDL childCount): shown on folder rows and used for
    # search dedup. None when the server does not send it.
    child_count: int | None = None


@dataclass(frozen=True)
class BrowsePage:
    """One page of ContentDirectory children."""

    items: list[DlnaItem]
    number_returned: int
    total_matches: int | None


@dataclass(frozen=True)
class SearchPage(BrowsePage):
    """Merged first page of a per-field search."""

    more_hits: bool = False  # a field found more matches than it returned
    partial: bool = False  # a field failed or timed out, others answered


@dataclass(frozen=True)
class ObjectPath:
    """An object with its ancestor folders, top first (root and object excluded)."""

    server_name: str
    item: DlnaItem
    ancestors: list[DlnaItem]


def is_audio_item(item: DlnaItem) -> bool:
    """True for UPnP audio items (by class or protocolInfo)."""
    return not item.is_container and (
        (item.media_class or "").startswith("object.item.audioItem")
        or ":audio/" in (item.protocol_info or "")
    )


# MiniDLNA/ReadyMedia report audio/x-flac, Gerbera audio/flac.
_FLAC_MIME = ("audio/flac", "audio/x-flac")


def is_unsupported_flac(item: DlnaItem) -> bool:
    """True for FLAC the speaker cannot play; a missing DIDL attribute counts as supported.

    Twin of apps/frontend/src/components/dlna/unsupportedFlac.ts: keep both in step.
    Measured on a SoundTouch 10 and 20 (T26, T31, T43, T49): 8- and 16-bit stereo FLAC
    up to 48 kHz plays; 88.2 kHz is unreliable, >= 96 kHz, 24-bit and 5.1 fail.
    """
    parts = (item.protocol_info or "").split(":")
    mime = parts[2].lower() if len(parts) > 2 else ""
    return mime in _FLAC_MIME and (
        (item.bits_per_sample if item.bits_per_sample is not None else 16)
        not in (8, 16)
        or (item.audio_channels if item.audio_channels is not None else 2) != 2
        or (item.sample_frequency or 0) > 48000
    )
