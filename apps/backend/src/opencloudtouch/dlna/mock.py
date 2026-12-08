"""Deterministic in-process DLNA media server for ``OCT_MOCK_MODE`` and tests."""

import re
from dataclasses import replace
from typing import Any

from opencloudtouch.dlna.models import BrowsePage, DlnaItem, DlnaServer

MOCK_SCHEME = "mock://"
MOCK_CONTROL_URL = f"{MOCK_SCHEME}media-server/control"
MOCK_SERVER = DlnaServer(
    id="4d696e69-0000-0000-0000-00000000c0de",
    name="Mock Media Server",
    location=f"{MOCK_SCHEME}media-server/description.xml",
    control_url=MOCK_CONTROL_URL,
)
# Same library, searches that time out: on every field, or on all but dc:title.
MOCK_NO_SEARCH_SERVER = replace(
    MOCK_SERVER,
    id="4d696e69-0000-0000-0000-00000000c0df",
    name="Mock Slow Search Server",
    location="mock://slow-search-server/description.xml",
    control_url="mock://slow-search-server/control",
)
MOCK_TITLE_ONLY_SERVER = replace(
    MOCK_SERVER,
    id="4d696e69-0000-0000-0000-00000000c0e0",
    name="Mock Title Search Server",
    location="mock://title-search-server/description.xml",
    control_url="mock://title-search-server/control",
)
MOCK_SERVERS = [MOCK_SERVER, MOCK_NO_SEARCH_SERVER, MOCK_TITLE_ONLY_SERVER]
# Searchable fields and the DlnaItem attribute each one matches.
_TITLE = "dc:title"
_FIELD_ATTR = {_TITLE: "title", "upnp:artist": "artist", "upnp:album": "album"}
_SLOW_FIELDS = {
    MOCK_NO_SEARCH_SERVER.control_url: set(_FIELD_ATTR),
    MOCK_TITLE_ONLY_SERVER.control_url: set(_FIELD_ATTR) - {_TITLE},
}

_ALBUM = "object.container.album.musicAlbum"
_FOLDER = "object.container.storageFolder"
_AUDIO = "object.item.audioItem.musicTrack"


def _container(item_id: str, parent: str, title: str, media_class: str) -> DlnaItem:
    return DlnaItem(item_id, parent, title, True, media_class=media_class)


def _track(
    item_id: str,
    parent: str,
    title: str,
    artist: str | None = "Mock Artist",
    **extra: Any,
) -> DlnaItem:
    return DlnaItem(
        item_id,
        parent,
        title,
        False,
        resource_url=f"{MOCK_SCHEME}media-server/{item_id}.mp3",
        media_class=_AUDIO,
        artist=artist,
        protocol_info="http-get:*:audio/mpeg:*",
        **extra,
    )


def _flac(
    item_id: str,
    title: str,
    bits: int,
    channels: int,
    rate: int,
    mime: str = "audio/flac",
) -> DlnaItem:
    return DlnaItem(
        item_id,
        "many",
        title,
        False,
        resource_url=f"mock://media-server/{item_id}.flac",
        media_class=_AUDIO,
        artist="Mock Artist",
        sample_frequency=rate,
        bits_per_sample=bits,
        audio_channels=channels,
        protocol_info=f"http-get:*:{mime}:*",
    )


_SIZED = {"duration": "0:03:30", "size": 3_500_000}

_IMAGE = DlnaItem(
    "photo-1",
    "photos",
    "Cover scan",
    False,
    resource_url=f"{MOCK_SCHEME}media-server/photo-1.jpg",
    media_class="object.item.imageItem.photo",
    protocol_info="http-get:*:image/jpeg:*",
)

_CHILDREN: dict[str, list[DlnaItem]] = {
    "0": [
        _container("albums", "0", "Albums", _FOLDER),
        _container("many", "0", "Many Tracks", _FOLDER),
        _container("photos", "0", "Photos", _FOLDER),
        _track("single", "0", "Single Track"),
    ],
    "albums": [
        _container("album-1", "albums", "Album One", _ALBUM),
        _container("album-2", "albums", "Album Two", _ALBUM),
    ],
    "album-1": [
        _track(f"a1-t{n}", "album-1", f"Album One Track {n}") for n in (1, 2, 3)
    ],
    "album-2": [
        _track(f"a2-t{n}", "album-2", f"Album Two Track {n}", "Second Artist", **_SIZED)
        for n in (1, 2, 3)
    ],
    # More than two browse pages of 50; FLAC first for the pre-save warning, which
    # passes only 16-bit stereo FLAC (T31, SoundTouch 10).
    "many": [
        _flac("hires-flac", "Hi-Res FLAC", 24, 2, 96000),
        _flac("hires-x-flac", "Hi-Res X-FLAC", 24, 2, 96000, "audio/x-flac"),
        _flac("cd-flac", "CD FLAC", 16, 2, 44100),
        _flac("mono-flac", "Mono FLAC", 16, 1, 44100),
        *(_track(f"song-{n:03}", "many", f"Song {n:03}") for n in range(1, 121)),
    ],
    # First child is not audio: exercises the pre-save warning.
    # photos-t2 copies a2-t2 with its own id/URL, like Gerbera's virtual folders;
    # photos-ref is a UPnP reference item (refID) to a1-t1 with its own URL.
    # The two "Twin Song" tracks lack duration/size, so the search keeps both.
    "photos": [
        _IMAGE,
        _track("photos-t1", "photos", "Photos Track"),
        _track("photos-t2", "photos", "Album Two Track 2", "Second Artist", **_SIZED),
        _track("photos-ref", "photos", "Album One Track 1", None, ref_id="a1-t1"),
        _track("twin-1", "photos", "Twin Song"),
        _track("twin-2", "photos", "Twin Song"),
    ],
}
_BY_ID = {i.id: i for items in _CHILDREN.values() for i in items} | {
    "0": _container("0", "-1", MOCK_SERVER.name, _FOLDER)
}


def mock_browse(
    object_id: str, starting_index: int, requested_count: int
) -> BrowsePage:
    """One page of children; KeyError for an unknown container."""
    children = _CHILDREN.get(object_id)
    if children is None:
        if object_id not in _BY_ID:
            raise KeyError(object_id)
        children = []
    # requested_count 0 means "all" in UPnP.
    end = starting_index + requested_count if requested_count else None
    page = children[starting_index:end]
    return BrowsePage(page, len(page), len(children))


def mock_object(object_id: str) -> DlnaItem:
    """Metadata of one object; KeyError if unknown."""
    return _BY_ID[object_id]


MOCK_SEARCH_CAPABILITIES = [_TITLE, "upnp:artist", "upnp:class"]
_CONTAINS = re.compile(
    r'(dc:title|upnp:artist|upnp:album) contains "((?:[^"\\]|\\.)*)"'
)
_DERIVED = re.compile(r'upnp:class derivedfrom "([^"]*)"')


def _descendants(container_id: str) -> list[DlnaItem]:
    found: list[DlnaItem] = []
    for child in _CHILDREN.get(container_id, []):
        found.append(child)
        found.extend(_descendants(child.id))
    return found


def mock_search(
    container_id: str,
    criteria: str,
    starting_index: int,
    requested_count: int,
    control_url: str = MOCK_CONTROL_URL,
) -> BrowsePage:
    """One field contains (case-insensitive) below a container; KeyError if unknown.

    TimeoutError at once for the slow fields of the slow mock servers.

    shortcut: reads only the first ``<field> contains`` term and the class filter,
    enough for criteria built by DlnaService; parse the full grammar if that changes.
    """
    if container_id not in _BY_ID:
        raise KeyError(container_id)
    term = _CONTAINS.search(criteria)
    if term and term.group(1) in _SLOW_FIELDS.get(control_url, ()):
        raise TimeoutError("mock media server search is slow")
    needle = re.sub(r"\\(.)", r"\1", term.group(2)).casefold() if term else ""
    attr = _FIELD_ATTR.get(term.group(1), "title") if term else "title"
    derived = _DERIVED.search(criteria)
    matches = [
        i
        for i in _descendants(container_id)
        if needle in (getattr(i, attr) or "").casefold()
        and (derived is None or (i.media_class or "").startswith(derived.group(1)))
    ]
    end = starting_index + requested_count if requested_count else None
    page = matches[starting_index:end]
    return BrowsePage(page, len(page), len(matches))
