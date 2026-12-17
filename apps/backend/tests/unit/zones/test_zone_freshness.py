"""GAP-35 (Milestone 5, task 23): moving a speaker that is another zone's slave updates the
other zone in OCT's DB (the firmware re-homes the slave silently)."""

from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from opencloudtouch.zones.service import ZoneService


def _service(other_zone):
    devices = {
        d: SimpleNamespace(device_id=d, ip=f"10.0.0.{i}", name=d)
        for i, d in enumerate(["M1", "S1", "M2"], start=1)
    }
    device_repo = AsyncMock()
    device_repo.get_by_device_id.side_effect = devices.get
    device_repo.get_all.return_value = list(devices.values())
    zone_repo = AsyncMock()
    zone_repo.get_active_zone_by_device.return_value = other_zone
    zone_repo.create_zone.return_value = SimpleNamespace(id=7, master_device_id="M1")
    zone_repo.get_active_zone_by_master.return_value = SimpleNamespace(id=7)
    client = MagicMock()
    client.create_zone = AsyncMock(
        return_value=SimpleNamespace(master_id="M1", members=[], is_master=True)
    )
    client.add_zone_members = AsyncMock()
    client.get_now_playing = AsyncMock(return_value=SimpleNamespace(source="STANDBY"))
    service = ZoneService(device_repo, zone_repo, client_factory=lambda url: client)
    service._enrich_zone_status = lambda status, devices: status
    return service, zone_repo


@pytest.mark.asyncio
async def test_create_zone_takes_the_slave_out_of_its_old_zone():
    service, zone_repo = _service(SimpleNamespace(id=3, master_device_id="M2"))

    await service.create_zone("M1", ["S1"])

    zone_repo.remove_member.assert_awaited_once_with(3, "S1")


@pytest.mark.asyncio
async def test_add_members_takes_the_slave_out_of_its_old_zone():
    service, zone_repo = _service(SimpleNamespace(id=3, master_device_id="M2"))

    await service.add_members("M1", ["S1"])

    zone_repo.remove_member.assert_awaited_once_with(3, "S1")


@pytest.mark.asyncio
async def test_a_slave_of_the_same_zone_stays():
    service, zone_repo = _service(SimpleNamespace(id=7, master_device_id="M1"))

    await service.add_members("M1", ["S1"])

    zone_repo.remove_member.assert_not_awaited()


@pytest.mark.asyncio
async def test_the_release_log_line_is_one_clipped_line(caplog):
    service, _ = _service(SimpleNamespace(id=3, master_device_id="M2"))
    hostile = "S1\nforged entry " + "x" * 100

    with caplog.at_level("INFO"):
        await service._release_from_other_zones("M1", [hostile])

    line = next(r.getMessage() for r in caplog.records if "loses" in r.getMessage())
    assert "\n" not in line
    assert "more)" in line
