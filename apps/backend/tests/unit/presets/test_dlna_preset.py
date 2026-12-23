"""Tests for PresetService.set_dlna_preset: speaker first, then DB."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from opencloudtouch.core.exceptions import (
    CodedApiError,
    DeviceConnectionError,
    DeviceNotFoundError,
)
from opencloudtouch.devices.client import StoredMusicBrowse, StoredMusicItem
from opencloudtouch.dlna.models import DlnaItem, DlnaServer, ObjectPath
from opencloudtouch.presets.service import PresetService

SERVER = "uuid:abc"


def _item(location="42", is_directory=True, name="Album") -> StoredMusicItem:
    return StoredMusicItem(
        name=name,
        is_directory=is_directory,
        source="STORED_MUSIC",
        location=location,
        source_account=f"{SERVER}/0",
        item_name=name,
    )


@pytest.fixture
def repo():
    r = AsyncMock()
    r.set_preset = AsyncMock(side_effect=lambda p: p)
    return r


@pytest.fixture
def device_repo():
    r = AsyncMock()
    device = MagicMock()
    device.ip = "192.0.2.10"
    r.get_by_device_id = AsyncMock(return_value=device)
    return r


@pytest.fixture
def speaker():
    c = AsyncMock()
    c.browse_stored_music = AsyncMock(return_value=StoredMusicBrowse([_item()]))
    c.store_native_preset = AsyncMock()
    with patch("opencloudtouch.devices.adapter.get_device_client", return_value=c):
        yield c


@pytest.fixture
def dlna():
    d = MagicMock()
    d.first_child_is_audio = AsyncMock(return_value=True)
    server = DlnaServer(SERVER, "NAS", "http://nas:1/d.xml", "http://nas:1/ctl")
    d.resolve = AsyncMock(return_value=server)
    art = DlnaItem("42", "0", "Album", True, album_art_url="http://nas:1/art.jpg")
    d.get_object_path = AsyncMock(return_value=ObjectPath("NAS", art, []))
    return d


@pytest.fixture
def service(repo, device_repo, dlna):
    return PresetService(repo, device_repo, dlna_service=dlna)


async def _save(service, **kw):
    args = dict(
        device_id="D1", preset_number=2, server_id=SERVER, parent_id="0", object_id="42"
    )
    args.update(kw)
    return await service.set_dlna_preset(**args)


@pytest.mark.asyncio
async def test_saves_folder_native_speaker_first_then_db(service, speaker, repo, dlna):
    order = []
    speaker.store_native_preset.side_effect = lambda *a, **k: order.append("speaker")
    repo.set_preset.side_effect = lambda p: order.append("db") or p

    preset = await _save(service)

    assert order == ["speaker", "db"]
    speaker.browse_stored_music.assert_awaited_once_with(f"{SERVER}/0", None, 1, 50)
    speaker.store_native_preset.assert_awaited_once()
    assert speaker.store_native_preset.await_args.args[2] == "http://nas:1/art.jpg"
    assert preset.station_uuid == "STORED_MUSIC_2"
    assert preset.source == "STORED_MUSIC"
    assert preset.station_favicon == "http://nas:1/art.jpg"
    assert preset.is_dlna


@pytest.mark.asyncio
async def test_speaker_failure_leaves_db_unchanged(service, speaker, repo):
    speaker.store_native_preset.side_effect = DeviceConnectionError("x", "down")
    with pytest.raises(DeviceConnectionError):
        await _save(service)
    repo.set_preset.assert_not_awaited()


@pytest.mark.asyncio
async def test_track_location_has_track_suffix_and_account(service, speaker):
    speaker.browse_stored_music.return_value = StoredMusicBrowse(
        [_item("42 TRACK", is_directory=False, name="Song")]
    )
    preset = await _save(service, parent_id="7")
    speaker.browse_stored_music.assert_awaited_once_with(f"{SERVER}/0", "7", 1, 50)
    assert preset.station_url == "42 TRACK"
    assert preset.source_account == f"{SERVER}/0"
    assert preset.station_name == "Song"


@pytest.mark.asyncio
async def test_folder_without_audio_first_409_and_no_write(
    service, speaker, repo, dlna
):
    dlna.first_child_is_audio.return_value = False
    with pytest.raises(CodedApiError) as exc:
        await _save(service)
    assert exc.value.status_code == 409
    assert exc.value.code == "dlna_folder_no_audio_first"
    assert exc.value.extra == {"title": "Album"}
    speaker.store_native_preset.assert_not_awaited()
    repo.set_preset.assert_not_awaited()


@pytest.mark.asyncio
async def test_confirm_flag_saves_anyway(service, speaker, dlna):
    dlna.first_child_is_audio.return_value = False
    await _save(service, confirm=True)
    speaker.store_native_preset.assert_awaited_once()


@pytest.mark.asyncio
async def test_object_not_found_404(service, speaker, repo):
    with pytest.raises(CodedApiError) as exc:
        await _save(service, object_id="999")
    assert exc.value.status_code == 404
    assert exc.value.code == "dlna_object_not_found"
    repo.set_preset.assert_not_awaited()


@pytest.mark.asyncio
async def test_other_speaker_error_is_502(service, speaker):
    speaker.browse_stored_music.return_value = StoredMusicBrowse([], error_code=1005)
    with pytest.raises(CodedApiError) as exc:
        await _save(service)
    assert (exc.value.status_code, exc.value.code) == (502, "dlna_upstream_error")
    # 1602 is retried inside the client; the service browses exactly once.
    speaker.browse_stored_music.assert_awaited_once()


@pytest.mark.asyncio
async def test_unknown_device_404(service, device_repo):
    device_repo.get_by_device_id.return_value = None
    with pytest.raises(DeviceNotFoundError):
        await _save(service)


@pytest.mark.asyncio
async def test_other_slots_untouched(service, speaker, repo):
    await _save(service, preset_number=4)
    repo.set_preset.assert_awaited_once()
    assert speaker.store_native_preset.await_args.args[0] == 4
    repo.clear_preset.assert_not_called()
    speaker.remove_preset.assert_not_called()


@pytest.mark.asyncio
async def test_foreign_artwork_host_is_dropped(service, speaker, dlna):
    art = DlnaItem("42", "0", "Album", True, album_art_url="http://evil:1/a.jpg")
    dlna.get_object_path.return_value = ObjectPath("NAS", art, [])
    preset = await _save(service)
    assert preset.station_favicon is None


@pytest.mark.asyncio
async def test_speaker_unreachable_on_browse_propagates(service, speaker, repo):
    speaker.browse_stored_music.side_effect = DeviceConnectionError("x", "down")
    with pytest.raises(DeviceConnectionError):
        await _save(service)
    repo.set_preset.assert_not_awaited()
    speaker.close.assert_awaited_once()


@pytest.mark.asyncio
async def test_first_child_check_server_missing_maps_to_coded_error(
    service, speaker, dlna
):
    dlna.first_child_is_audio.side_effect = LookupError("gone")
    with pytest.raises(CodedApiError) as exc:
        await _save(service)
    assert (exc.value.status_code, exc.value.code) == (404, "dlna_server_not_found")
    speaker.store_native_preset.assert_not_awaited()


@pytest.mark.asyncio
async def test_track_skips_first_child_check(service, speaker, dlna):
    speaker.browse_stored_music.return_value = StoredMusicBrowse(
        [_item("42 TRACK", is_directory=False, name="Song")]
    )
    await _save(service)
    dlna.first_child_is_audio.assert_not_awaited()


@pytest.mark.asyncio
async def test_artwork_lookup_failure_saves_without_cover(service, speaker, dlna):
    dlna.get_object_path.side_effect = LookupError("gone")
    preset = await _save(service)
    assert preset.station_favicon is None
    assert speaker.store_native_preset.await_args.args[2] == ""


def _page(start: int, count: int) -> list[StoredMusicItem]:
    return [_item(str(1000 + n)) for n in range(start, start + count)]


@pytest.mark.asyncio
async def test_large_parent_is_paged_until_the_object(service, speaker):
    """One 1000-item /navigate of a 1447-item parent timed out (T22 2a)."""
    speaker.browse_stored_music.side_effect = [
        StoredMusicBrowse(_page(0, 50), total=1447),
        StoredMusicBrowse(_page(50, 50) + [_item("42")], total=1447),
    ]
    preset = await _save(service, parent_id="32")
    assert [c.args for c in speaker.browse_stored_music.await_args_list] == [
        (f"{SERVER}/0", "32", 1, 50),
        (f"{SERVER}/0", "32", 51, 50),
    ]
    assert preset.station_url == "42"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "browse",
    [StoredMusicBrowse(_page(0, 50), total=50), StoredMusicBrowse(_page(0, 3))],
    ids=["total-reached", "short-page"],
)
async def test_paging_stops_at_the_end_with_404(service, speaker, browse):
    speaker.browse_stored_music.return_value = browse
    with pytest.raises(CodedApiError) as exc:
        await _save(service, object_id="999")
    assert exc.value.code == "dlna_object_not_found"
    speaker.browse_stored_music.assert_awaited_once()


@pytest.mark.asyncio
async def test_paging_over_time_budget_is_504(service, speaker, repo):
    speaker.browse_stored_music.return_value = StoredMusicBrowse(
        _page(0, 50), total=5000
    )
    # Only the service's clock: the event loop reads the real time.monotonic
    with patch("opencloudtouch.presets.service.time") as clock:
        clock.monotonic.side_effect = [0.0, 10.0, 61.0]
        with pytest.raises(CodedApiError) as exc:
            await _save(service, object_id="999")
    assert (exc.value.status_code, exc.value.code) == (504, "dlna_server_timeout")
    assert speaker.browse_stored_music.await_count == 1
    repo.set_preset.assert_not_awaited()


@pytest.mark.asyncio
async def test_given_artwork_url_skips_the_object_path(service, speaker, dlna):
    preset = await _save(service, artwork_url="http://nas:1/given.jpg")
    dlna.get_object_path.assert_not_awaited()
    assert preset.station_favicon == "http://nas:1/given.jpg"
    assert speaker.store_native_preset.await_args.args[2] == "http://nas:1/given.jpg"


@pytest.mark.asyncio
async def test_given_artwork_url_on_foreign_host_is_dropped(service, speaker, dlna):
    preset = await _save(service, artwork_url="http://evil:1/a.jpg")
    dlna.get_object_path.assert_not_awaited()
    assert preset.station_favicon is None


@pytest.mark.asyncio
async def test_index_hint_starts_at_its_page(service, speaker):
    speaker.browse_stored_music.return_value = StoredMusicBrowse(
        _page(0, 10) + [_item("42")], total=1447
    )
    await _save(service, parent_id="32", index=700)
    speaker.browse_stored_music.assert_awaited_once_with(f"{SERVER}/0", "32", 696, 50)


@pytest.mark.asyncio
async def test_index_hint_miss_falls_back_to_the_full_scan(service, speaker):
    speaker.browse_stored_music.side_effect = [
        StoredMusicBrowse(_page(0, 50), total=1447),
        StoredMusicBrowse(_page(50, 10) + [_item("42")], total=1447),
    ]
    preset = await _save(service, parent_id="32", index=700)
    assert [c.args[2] for c in speaker.browse_stored_music.await_args_list] == [
        696,
        1,
    ]
    assert preset.station_url == "42"


@pytest.mark.asyncio
async def test_small_index_hint_is_the_plain_scan(service, speaker):
    await _save(service, index=2)
    speaker.browse_stored_music.assert_awaited_once_with(f"{SERVER}/0", None, 1, 50)


@pytest.mark.asyncio
async def test_save_publishes_the_full_list(service, speaker, repo):
    row = MagicMock()
    row.to_dict.return_value = {"preset_number": 2}
    row.is_dlna = True
    repo.get_all_presets = AsyncMock(return_value=[row])
    service.on_presets_changed = AsyncMock()

    await _save(service)

    service.on_presets_changed.assert_awaited_once_with(
        "D1", [{"preset_number": 2, "dlna": True}]
    )


@pytest.mark.asyncio
async def test_save_stores_the_artist(service, speaker, repo):
    preset = await _save(service, artist="Some Artist")
    assert repo.set_preset.await_args.args[0].station_artist == "Some Artist"
    assert preset.to_dict()["station_artist"] == "Some Artist"


@pytest.mark.asyncio
async def test_save_without_artist_stores_none(service, speaker, repo):
    await _save(service, artist="")
    assert repo.set_preset.await_args.args[0].station_artist is None


@pytest.mark.asyncio
async def test_save_stores_the_dlna_source_tab(service, speaker, repo):
    await _save(service)
    assert repo.set_preset.await_args.args[0].source_tab == "dlna"


# --- set_dlna_preset_from_recent ---------------------------------------------


def _recent(location="42 TRACK", source="STORED_MUSIC", account=f"{SERVER}/0"):
    from opencloudtouch.recents.models import RecentPlay

    return RecentPlay(
        device_id="D1",
        source=source,
        location=location,
        name="Song",
        id=9,
        source_account=account,
    )


def _track_path(dlna, parent="7"):
    song = DlnaItem(
        "42", parent, "Song", False, artist="Ann", album_art_url="http://nas:1/a.jpg"
    )
    dlna.get_object_path.return_value = ObjectPath("NAS", song, [])


@pytest.mark.asyncio
async def test_from_recent_resolves_parent_and_saves(service, speaker, dlna):
    _track_path(dlna)
    speaker.browse_stored_music.return_value = StoredMusicBrowse(
        [_item("42 TRACK", is_directory=False, name="Song")]
    )
    preset = await service.set_dlna_preset_from_recent("D1", 3, _recent())
    dlna.get_object_path.assert_awaited_once_with(SERVER, "42")
    speaker.browse_stored_music.assert_awaited_once_with(f"{SERVER}/0", "7", 1, 50)
    assert preset.preset_number == 3
    assert preset.station_artist == "Ann"
    assert preset.source_account == f"{SERVER}/0"
    assert preset.station_url == "42 TRACK"
    assert preset.station_favicon == "http://nas:1/a.jpg"


@pytest.mark.asyncio
async def test_from_recent_strips_only_trailing_track_suffix(service, speaker, dlna):
    _track_path(dlna)
    speaker.browse_stored_music.return_value = StoredMusicBrowse(
        [_item("a TRACK b TRACK", is_directory=False, name="Song")]
    )
    await service.set_dlna_preset_from_recent(
        "D1", 3, _recent(location="a TRACK b TRACK")
    )
    dlna.get_object_path.assert_awaited_once_with(SERVER, "a TRACK b")


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "recent",
    [
        None,
        _recent(source="LOCAL_INTERNET_RADIO"),
        _recent(account=None),
        _recent(account=SERVER),
    ],
)
async def test_from_recent_rejects_unsaveable(service, speaker, dlna, recent):
    with pytest.raises(CodedApiError) as exc:
        await service.set_dlna_preset_from_recent("D1", 3, recent)
    assert (exc.value.status_code, exc.value.code) == (404, "recent_not_saveable")
    dlna.get_object_path.assert_not_awaited()


@pytest.mark.asyncio
async def test_from_recent_checks_device_before_media_server(
    service, device_repo, dlna
):
    device_repo.get_by_device_id.return_value = None
    recent = _recent()
    with pytest.raises(DeviceNotFoundError):
        await service.set_dlna_preset_from_recent("D1", 3, recent)
    dlna.get_object_path.assert_not_awaited()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("error", "status", "code"),
    [
        (LookupError("gone"), 404, "dlna_server_not_found"),
        ("browse701", 404, "dlna_object_not_found"),
    ],
)
async def test_from_recent_maps_server_errors(
    service, speaker, dlna, error, status, code
):
    from opencloudtouch.dlna.client import DlnaBrowseError

    if error == "browse701":
        error = DlnaBrowseError("missing", error_code="701")
    dlna.get_object_path.side_effect = error
    recent = _recent()
    with pytest.raises(CodedApiError) as exc:
        await service.set_dlna_preset_from_recent("D1", 3, recent)
    assert exc.value.status_code == status
    assert exc.value.code == code
    speaker.store_native_preset.assert_not_awaited()


@pytest.mark.asyncio
async def test_from_recent_folder_without_audio_needs_confirm(service, speaker, dlna):
    folder = DlnaItem("42", "0", "Album", True)
    dlna.get_object_path.return_value = ObjectPath("NAS", folder, [])
    dlna.first_child_is_audio.return_value = False
    recent = _recent(location="42")
    with pytest.raises(CodedApiError) as exc:
        await service.set_dlna_preset_from_recent("D1", 3, recent)
    assert (exc.value.status_code, exc.value.code) == (
        409,
        "dlna_folder_no_audio_first",
    )
    preset = await service.set_dlna_preset_from_recent(
        "D1", 3, _recent(location="42"), confirm=True
    )
    assert preset.station_name == "Album"


@pytest.mark.asyncio
async def test_from_recent_uses_live_parent_after_move(service, speaker, dlna):
    speaker.browse_stored_music.return_value = StoredMusicBrowse(
        [_item("42 TRACK", is_directory=False, name="Song")]
    )
    for parent in ("7", "8"):
        _track_path(dlna, parent)
        await service.set_dlna_preset_from_recent("D1", 3, _recent())
    assert speaker.browse_stored_music.await_args.args[1] == "8"
