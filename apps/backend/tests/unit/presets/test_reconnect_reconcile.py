"""GAP-19: reconcile presets from the speaker whenever OCT (re)connects to it.

At every /full the speaker replaces its presets with OCT's list (pkg-06). While OCT is
connected it follows the speaker's presetsUpdated events; while it is not (OCT restarted,
link lost) it misses the PUT and the event of a press-and-hold, and the next /full would
overwrite the user's preset. On (re)connection OCT must not assume it missed nothing: it
reads the speaker's list (the speaker wins) before it can serve a stale one.
"""

from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest

from opencloudtouch.devices.websocket.connection import ConnectionState
from opencloudtouch.presets.models import Preset
from opencloudtouch.presets.service import PresetService

SPEAKER_PRESETS = (
    b'<presets><preset id="1"><ContentItem source="INTERNET_RADIO" '
    b'location="http://stream.example.org/new.mp3"><itemName>New Station</itemName>'
    b"</ContentItem></preset></presets>"
)


@pytest.fixture
def repo():
    repo = AsyncMock()
    repo.set_preset = AsyncMock(side_effect=lambda p: p)
    repo.get_preset = AsyncMock(
        return_value=Preset(
            device_id="dev-001",
            preset_number=1,
            station_uuid="old",
            station_name="Old Station",
            station_url="http://stream.example.org/old.mp3",
        )
    )
    repo.get_all_presets = AsyncMock(return_value=[])
    repo.clear_preset = AsyncMock(return_value=1)
    return repo


@pytest.fixture
def service(repo, monkeypatch):
    monkeypatch.delenv("OCT_MOCK_MODE", raising=False)  # sync reads the speaker
    device_repo = AsyncMock()
    device = MagicMock(ip="192.0.2.10", device_id="dev-001")
    device_repo.get_by_device_id = AsyncMock(return_value=device)
    service = PresetService(repository=repo, device_repository=device_repo)
    # The speaker uses this OCT as its Marge server (the import gate on main)
    service._uses_this_oct = AsyncMock(return_value=True)
    return service


@pytest.mark.asyncio
async def test_a_change_missed_while_disconnected_is_taken_over(service, repo):
    with patch.object(
        service, "_fetch_device_presets", AsyncMock(return_value=SPEAKER_PRESETS)
    ):
        await service.on_connection_state("dev-001", ConnectionState.CONNECTED)

    [stored] = [c.args[0] for c in repo.set_preset.await_args_list]
    assert (stored.preset_number, stored.station_name) == (1, "New Station")
    assert stored.station_url == "http://stream.example.org/new.mp3"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "state",
    [
        ConnectionState.CONNECTING,
        ConnectionState.RECONNECTING,
        ConnectionState.DISCONNECTED,
        ConnectionState.FAILED,
    ],
)
async def test_only_a_completed_connection_reconciles(service, state):
    fetch = AsyncMock(return_value=SPEAKER_PRESETS)
    with patch.object(service, "_fetch_device_presets", fetch):
        await service.on_connection_state("dev-001", state)

    fetch.assert_not_awaited()


@pytest.mark.asyncio
async def test_an_unreadable_speaker_keeps_oct_rows_and_does_not_raise(service, repo):
    fetch = AsyncMock(side_effect=httpx.ConnectError("refused"))
    with patch.object(service, "_fetch_device_presets", fetch):
        await service.on_connection_state("dev-001", ConnectionState.CONNECTED)

    repo.set_preset.assert_not_awaited()
    repo.clear_preset.assert_not_awaited()


@pytest.mark.asyncio
async def test_a_speaker_of_another_marge_server_keeps_octs_presets_on_reconnect(
    service, repo
):
    """The reconnect goes through the same import gate as every other import."""
    service._uses_this_oct = AsyncMock(return_value=False)
    with patch.object(
        service, "_fetch_device_presets", AsyncMock(return_value=SPEAKER_PRESETS)
    ):
        await service.on_connection_state("dev-001", ConnectionState.CONNECTED)

    repo.set_preset.assert_not_awaited()
    repo.clear_preset.assert_not_awaited()
