"""Tests for the cause of a failed DLNA start, read after the speaker gave up."""

from unittest.mock import AsyncMock

import pytest

from opencloudtouch.dlna.client import DlnaBrowseError
from opencloudtouch.dlna.models import BrowsePage, DlnaItem, DlnaServer
from opencloudtouch.dlna.service import DlnaService

SERVER = DlnaServer("s1", "NAS", "http://192.0.2.10/d.xml", "http://192.0.2.10/c")


def _track(item_id, bits=16, rate=44100, parent="album"):
    return DlnaItem(
        item_id,
        parent,
        f"t{item_id}",
        False,
        media_class="object.item.audioItem.musicTrack",
        protocol_info="http-get:*:audio/flac:*",
        bits_per_sample=bits,
        sample_frequency=rate,
        audio_channels=2,
    )


CD = _track("cd")
HIRES = _track("hires", bits=24, rate=96000)


def _service(children, parses=True, item=CD):
    discovery = AsyncMock()
    discovery.discover.return_value = [SERVER]
    client = AsyncMock()
    client.browse.return_value = BrowsePage(children, len(children), len(children))
    client.get_object.return_value = item
    if isinstance(parses, Exception):
        client.speaker_listing_parses.side_effect = parses
    else:
        client.speaker_listing_parses.return_value = parses
    return DlnaService(discovery=discovery, client=client)


@pytest.mark.asyncio
async def test_a_folder_the_speaker_cannot_parse():
    svc = _service([CD], parses=False)
    assert await svc.start_failure_cause("s1", "album", True) == "unreadable_listing"
    svc.client.speaker_listing_parses.assert_awaited_once_with(SERVER, "album")


@pytest.mark.asyncio
async def test_a_parsable_folder_of_only_hi_res_flac():
    svc = _service([HIRES])
    assert await svc.start_failure_cause("s1", "album", True) == "unsupported_flac"


@pytest.mark.asyncio
async def test_unreadable_wins_over_hi_res_flac():
    svc = _service([HIRES], parses=False)
    assert await svc.start_failure_cause("s1", "album", True) == "unreadable_listing"


@pytest.mark.asyncio
async def test_a_parsable_playable_folder_has_no_known_cause():
    svc = _service([CD])
    assert await svc.start_failure_cause("s1", "album", True) == "unknown"


@pytest.mark.asyncio
async def test_a_track_checks_its_folder_and_its_own_format():
    svc = _service([], parses=False, item=CD)
    assert await svc.start_failure_cause("s1", "cd", False) == "unreadable_listing"
    svc.client.get_object.assert_awaited_once_with(SERVER, "cd")
    svc.client.speaker_listing_parses.assert_awaited_once_with(SERVER, "album")

    svc = _service([], item=HIRES)
    assert await svc.start_failure_cause("s1", "hires", False) == "unsupported_flac"


@pytest.mark.asyncio
async def test_a_failed_listing_read_still_reports_hi_res_flac():
    svc = _service([HIRES], parses=DlnaBrowseError("timeout"))
    assert await svc.start_failure_cause("s1", "album", True) == "unsupported_flac"
    svc = _service([CD], parses=DlnaBrowseError("timeout"))
    assert await svc.start_failure_cause("s1", "album", True) == "unknown"


@pytest.mark.asyncio
async def test_an_unreachable_server_has_no_known_cause():
    svc = _service([CD])
    svc.client.get_object.side_effect = DlnaBrowseError("down")
    svc.client.speaker_listing_parses.side_effect = DlnaBrowseError("down")
    assert await svc.start_failure_cause("s1", "cd", False) == "unknown"


@pytest.mark.asyncio
async def test_unknown_server_raises_lookup_error():
    svc = _service([CD])
    with pytest.raises(LookupError):
        await svc.start_failure_cause("nope", "album", True)
