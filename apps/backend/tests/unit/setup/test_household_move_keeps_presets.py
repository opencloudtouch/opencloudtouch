"""Moving a speaker into the household Marge account keeps its presets and recents.

Presets and recents belong to the device id, not to the account (later-plan 14.S11).
"""

from unittest.mock import AsyncMock, MagicMock, patch
from xml.etree import ElementTree

import pytest

from opencloudtouch.db import Device, DeviceRepository
from opencloudtouch.marge.routes import streaming_full_account
from opencloudtouch.marge.service import MargeService
from opencloudtouch.marge.source_repository import MargeSourceRepository
from opencloudtouch.presets.models import Preset
from opencloudtouch.presets.repository import PresetRepository
from opencloudtouch.recents.models import RecentPlay
from opencloudtouch.recents.repository import RecentsRepository
from opencloudtouch.setup.account_pairing_service import (
    AccountPairingResult,
    ensure_household_account_uuid,
)

_DEVICE = "AABBCCDDEEFF"
_IP = "192.168.1.10"
_OLD_ACCOUNT = "1234567"
_HOUSEHOLD = "7654321"
_PAIRING = "opencloudtouch.setup.account_pairing_service"


@pytest.fixture
async def world(tmp_path):
    """Real repositories on one temp database; a speaker with presets and a recent."""
    db = str(tmp_path / "oct.db")
    devices = DeviceRepository(db)
    sources = MargeSourceRepository(db)
    presets = PresetRepository(db)
    recents = RecentsRepository(db)
    for repo in (devices, sources, presets, recents):
        await repo.initialize()
    await devices.upsert(
        Device(
            device_id=_DEVICE,
            ip=_IP,
            name="Speaker",
            model="SoundTouch 10",
            mac_address=_DEVICE,
            firmware_version="27.0.6",
        )
    )
    await devices.update_marge_account_uuid(
        _DEVICE, _OLD_ACCOUNT, uuid_source="derived"
    )
    # Another speaker already holds the household account.
    await devices.upsert(
        Device(
            device_id="112233445566",
            ip="192.168.1.11",
            name="Other",
            model="SoundTouch 10",
            mac_address="112233445566",
            firmware_version="27.0.6",
        )
    )
    await devices.update_marge_account_uuid(
        "112233445566", _HOUSEHOLD, uuid_source="household"
    )
    await presets.set_preset(
        Preset(
            device_id=_DEVICE,
            preset_number=1,
            station_uuid="s33828",
            station_name="Radio NRW",
            station_url="/v1/playback/station/s33828",
            station_favicon="http://img.example/nrw.png",
            source="TUNEIN",
            source_tab="tunein",
        )
    )
    await presets.set_preset(
        Preset(
            device_id=_DEVICE,
            preset_number=4,
            station_uuid="uuid:server-b",
            station_name="Album",
            station_url="12$34",
            source="STORED_MUSIC",
            source_account="uuid:server-b/0",
            station_artist="Artist",
            source_tab="dlna",
        )
    )
    await recents.add_recent(
        RecentPlay(
            device_id=_DEVICE,
            source="LOCAL_INTERNET_RADIO",
            location="http://stream.example/live",
            name="Live",
            item_type="stationurl",
        )
    )
    yield devices, sources, presets, recents
    for repo in (devices, sources, presets, recents):
        await repo.close()


async def _snapshot(presets, recents):
    return (
        [p.to_dict() for p in await presets.get_all_presets(_DEVICE)],
        [vars(r) for r in await recents.get_recents(_DEVICE)],
    )


async def _move(devices, sources, write_ok=True):
    result = AccountPairingResult(
        success=write_ok,
        had_uuid=False,
        uuid=_HOUSEHOLD,
        error=None if write_ok else "boom",
    )
    with (
        patch(
            f"{_PAIRING}.check_marge_account_uuid",
            new_callable=AsyncMock,
            return_value=_OLD_ACCOUNT,
        ),
        patch(
            f"{_PAIRING}.set_account_uuid_via_ssh",
            new_callable=AsyncMock,
            return_value=result,
        ),
    ):
        return await ensure_household_account_uuid(
            _IP, _DEVICE, devices, source_repo=sources, ssh=AsyncMock()
        )


@pytest.mark.asyncio
async def test_household_move_keeps_preset_and_recent_rows(world):
    devices, sources, presets, recents = world
    before = await _snapshot(presets, recents)
    assert [len(rows) for rows in before] == [2, 1]

    result = await _move(devices, sources)

    household = _HOUSEHOLD
    assert result.success is True
    assert result.uuid == household
    stored = await devices.get_by_device_id(_DEVICE)
    assert (stored.marge_account_uuid, stored.uuid_source) == (household, "household")
    assert await _snapshot(presets, recents) == before


@pytest.mark.asyncio
async def test_full_under_household_account_serves_the_same_presets(world):
    devices, sources, presets, recents = world
    marge = MargeService(presets, recents, device_repo=devices, source_repo=sources)
    request = MagicMock(client=MagicMock(host=_IP), headers={})
    before = await _snapshot(presets, recents)

    await _move(devices, sources)
    household = _HOUSEHOLD
    response = await streaming_full_account(household, request, marge)

    assert response.status_code == 200
    root = ElementTree.fromstring(response.body.decode())
    assert root.get("id") == household
    shown = {
        p.get("buttonNumber"): (p.findtext("name"), p.findtext("location"))
        for p in root.findall("./devices/device/presets/preset")
    }
    assert shown == {
        "1": ("Radio NRW", "/v1/playback/station/s33828"),
        "4": ("Album", "12$34"),
    }
    assert len(root.findall("./devices/device/recents/recent")) == 1
    assert await _snapshot(presets, recents) == before


@pytest.mark.asyncio
async def test_failed_speaker_write_keeps_preset_and_recent_rows(world):
    devices, sources, presets, recents = world
    before = await _snapshot(presets, recents)

    result = await _move(devices, sources, write_ok=False)

    assert result.success is False
    stored = await devices.get_by_device_id(_DEVICE)
    assert (stored.marge_account_uuid, stored.uuid_source) == (
        _OLD_ACCOUNT,
        "derived",
    )
    assert await _snapshot(presets, recents) == before
