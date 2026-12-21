"""Tests for the folder playability check (album rows marked "only hi-res FLAC")."""

import asyncio
from unittest.mock import AsyncMock

import pytest

from opencloudtouch.dlna.client import DlnaBrowseError
from opencloudtouch.dlna.models import (
    BrowsePage,
    DlnaItem,
    DlnaServer,
    is_unsupported_flac,
)
from opencloudtouch.dlna.service import (
    PLAYABILITY_READ_COUNT,
    DlnaService,
)

SERVER = DlnaServer("s1", "NAS", "http://192.0.2.10/d.xml", "http://192.0.2.10/c")
FLAC = "http-get:*:audio/flac:*"
MP3 = "http-get:*:audio/mpeg:*"


def _track(item_id, protocol=FLAC, bits=24, rate=96000, channels=2):
    return DlnaItem(
        item_id,
        "p",
        f"t{item_id}",
        False,
        media_class="object.item.audioItem.musicTrack",
        protocol_info=protocol,
        bits_per_sample=bits,
        sample_frequency=rate,
        audio_channels=channels,
    )


HIRES = _track("h")
CD = _track("c", bits=16, rate=44100)
SUB = DlnaItem("sub", "p", "CD 1", True)
COVER = DlnaItem(
    "img", "p", "cover.jpg", False, protocol_info="http-get:*:image/jpeg:*"
)


class _Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now


def _service(tree, clock=None):
    discovery = AsyncMock()
    discovery.discover.return_value = [SERVER]
    client = AsyncMock()

    def browse(_s, oid, start, count):
        value = tree[oid]
        if isinstance(value, Exception):
            raise value
        items, total = value if isinstance(value, tuple) else (value, len(value))
        return BrowsePage(items[start : start + count], len(items[:count]), total)

    client.browse.side_effect = browse
    kwargs = {"clock": clock} if clock else {}
    return DlnaService(discovery=discovery, client=client, **kwargs)


# --- the FLAC rule (twin of apps/frontend/src/components/dlna/unsupportedFlac.ts) ---


@pytest.mark.parametrize(
    ("item", "expected"),
    [
        (_track("a", bits=8, rate=44100), False),
        (_track("a", bits=16, rate=22050), False),
        (_track("a", bits=16, rate=48000), False),
        (
            _track("a", bits=None, rate=None, channels=None),
            False,
        ),  # missing = supported
        (_track("a", bits=8, rate=96000), True),
        (_track("a", bits=24, rate=44100), True),
        (_track("a", bits=16, rate=44100, channels=1), True),
        (_track("a", bits=16, rate=44100, channels=6), True),
        (_track("a", protocol="http-get:*:audio/x-flac:*", bits=24), True),
        (_track("a", protocol="http-get:*:AUDIO/FLAC:*", bits=24), True),
        (_track("a", protocol=MP3, bits=24, rate=96000), False),
        (_track("a", protocol=None, bits=24), False),
        (SUB, False),
    ],
)
def test_is_unsupported_flac(item, expected):
    assert is_unsupported_flac(item) is expected


# --- folder playability ---


@pytest.mark.asyncio
async def test_classifies_each_folder():
    tree = {
        "hires": [HIRES, _track("h2", bits=16, rate=96000), COVER],
        "mixed": [HIRES, CD],
        "cd": [CD],
        "subs": [SUB],
        "empty": [],
    }
    svc = _service(tree)
    result = await svc.folder_playability("s1", list(tree))
    assert result == {
        "hires": "unplayable",
        "mixed": "playable",
        "cd": "playable",
        "subs": "unknown",
        "empty": "unknown",
    }


@pytest.mark.asyncio
async def test_reads_only_direct_children_up_to_the_limit():
    svc = _service({"a": [SUB, HIRES]})
    assert await svc.folder_playability("s1", ["a"]) == {"a": "unplayable"}
    svc.client.browse.assert_awaited_once_with(SERVER, "a", 0, PLAYABILITY_READ_COUNT)


@pytest.mark.asyncio
async def test_more_children_than_read_is_unknown_unless_playable():
    read = [_track(str(i)) for i in range(PLAYABILITY_READ_COUNT)]
    tree = {
        "big": (read, PLAYABILITY_READ_COUNT + 1),
        "big_ok": ([*read[:-1], CD], PLAYABILITY_READ_COUNT + 1),
        "exact": (read, PLAYABILITY_READ_COUNT),
    }
    svc = _service(tree)
    assert await svc.folder_playability("s1", list(tree)) == {
        "big": "unknown",
        "big_ok": "playable",
        "exact": "unplayable",
    }


@pytest.mark.asyncio
async def test_without_total_a_full_read_is_unknown():
    full = [_track(str(i)) for i in range(PLAYABILITY_READ_COUNT)]
    svc = _service({"full": (full, None), "short": ([HIRES], None)})
    assert await svc.folder_playability("s1", ["full", "short"]) == {
        "full": "unknown",
        "short": "unplayable",
    }


@pytest.mark.asyncio
async def test_browse_error_is_unknown_and_not_cached():
    tree = {"a": DlnaBrowseError("http://192.0.2.10/secret?token=x"), "b": [HIRES]}
    svc = _service(tree)
    assert await svc.folder_playability("s1", ["a", "b"]) == {
        "a": "unknown",
        "b": "unplayable",
    }
    tree["a"] = [HIRES]
    assert await svc.folder_playability("s1", ["a"]) == {"a": "unplayable"}


@pytest.mark.asyncio
async def test_unknown_server_raises_lookup_error():
    svc = _service({})
    with pytest.raises(LookupError):
        await svc.folder_playability("nope", ["a"])


@pytest.mark.asyncio
async def test_results_are_cached_until_the_ttl_ends():
    clock = _Clock()
    svc = _service({"a": [HIRES], "b": [CD]}, clock)
    await svc.folder_playability("s1", ["a", "b"])
    await svc.folder_playability("s1", ["b", "a"])
    assert svc.client.browse.await_count == 2
    clock.now += 599
    await svc.folder_playability("s1", ["a"])
    assert svc.client.browse.await_count == 2
    clock.now += 2
    await svc.folder_playability("s1", ["a"])
    assert svc.client.browse.await_count == 3


@pytest.mark.asyncio
async def test_duplicate_ids_are_browsed_once():
    svc = _service({"a": [HIRES]})
    assert await svc.folder_playability("s1", ["a", "a"]) == {"a": "unplayable"}
    assert svc.client.browse.await_count == 1


@pytest.mark.asyncio
async def test_at_most_two_folders_are_browsed_at_a_time():
    running = 0
    peak = 0
    svc = _service({})

    async def slow_browse(_s, oid, start, count):
        nonlocal running, peak
        running += 1
        peak = max(peak, running)
        await asyncio.sleep(0.01)
        running -= 1
        return BrowsePage([HIRES], 1, 1)

    svc.client.browse.side_effect = slow_browse
    ids = [str(i) for i in range(6)]
    await asyncio.gather(
        svc.folder_playability("s1", ids[:3]), svc.folder_playability("s1", ids[3:])
    )
    assert peak <= 2
    assert svc.client.browse.await_count == 6
