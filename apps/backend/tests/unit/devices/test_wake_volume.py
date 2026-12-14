"""GAP-32 (Milestone 5, task 21): a start from standby keeps the user's volume.

The firmware forces its turn-on volume (10 on a SoundTouch 10) when a select wakes the speaker
(verified 2026-12-01 and seen again in the Milestone 3 hardware runs). OCT sets the volume the
speaker had in standby again once the firmware has applied it.
"""

from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest

from opencloudtouch.devices.services.wake_volume import restore_volume, standby_volume

_MOD = "opencloudtouch.devices.services.wake_volume"


def _client(source: str, volumes: list[int]):
    client = AsyncMock()
    client.get_now_playing.return_value = SimpleNamespace(source=source)
    client.get_volume.side_effect = [SimpleNamespace(actual=v) for v in volumes]
    return client


@pytest.mark.asyncio
async def test_standby_speaker_reports_its_volume():
    assert await standby_volume(_client("STANDBY", [3])) == 3


@pytest.mark.asyncio
async def test_playing_speaker_needs_nothing():
    assert await standby_volume(_client("LOCAL_INTERNET_RADIO", [3])) is None


@pytest.mark.asyncio
async def test_unreadable_speaker_needs_nothing():
    client = AsyncMock()
    client.get_now_playing.side_effect = ConnectionError("down")
    assert await standby_volume(client) is None


@pytest.mark.asyncio
async def test_volume_is_set_back_once_the_firmware_raised_it():
    client = _client("STANDBY", [3, 3, 10])
    with patch(f"{_MOD}._POLL_SECONDS", 0):
        await restore_volume(client, 3)
    client.set_volume.assert_awaited_once_with(3)


@pytest.mark.asyncio
async def test_nothing_is_set_when_the_volume_never_changes():
    client = _client("STANDBY", [10] * 30)
    with patch(f"{_MOD}._POLL_SECONDS", 0):
        await restore_volume(client, 10)
    client.set_volume.assert_not_awaited()


@pytest.mark.asyncio
async def test_a_failing_restore_does_not_break_the_play():
    client = _client("STANDBY", [3, 10])
    client.set_volume.side_effect = ConnectionError("down")
    with patch(f"{_MOD}._POLL_SECONDS", 0):
        await restore_volume(client, 3)  # no exception


@pytest.mark.asyncio
async def test_a_preset_key_from_standby_keeps_the_volume():
    from opencloudtouch.devices.service import DeviceService

    client = _client("STANDBY", [2, 10])
    service = DeviceService(AsyncMock(), AsyncMock(), AsyncMock())
    ctx = AsyncMock()
    ctx.__aenter__.return_value = client
    ctx.__aexit__.return_value = False
    with (
        patch.object(DeviceService, "_device_client", return_value=ctx),
        patch(f"{_MOD}._POLL_SECONDS", 0),
    ):
        await service.press_key("D1", "PRESET_1", "both")

    client.press_key.assert_awaited_once_with("PRESET_1", "both")
    client.set_volume.assert_awaited_once_with(2)


@pytest.mark.asyncio
async def test_other_keys_do_not_touch_the_volume():
    from opencloudtouch.devices.service import DeviceService

    client = _client("STANDBY", [2, 10])
    service = DeviceService(AsyncMock(), AsyncMock(), AsyncMock())
    ctx = AsyncMock()
    ctx.__aenter__.return_value = client
    ctx.__aexit__.return_value = False
    with patch.object(DeviceService, "_device_client", return_value=ctx):
        await service.press_key("D1", "POWER", "both")

    client.get_volume.assert_not_awaited()
    client.set_volume.assert_not_awaited()
