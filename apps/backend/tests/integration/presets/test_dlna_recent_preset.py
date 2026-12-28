"""A media library recent saved as a native preset (mock speaker and mock server)."""

import pytest
from httpx import ASGITransport, AsyncClient

from opencloudtouch.core.dependencies import get_preset_service, get_recents_service
from opencloudtouch.core.speaker_lock import SpeakerLock
from opencloudtouch.devices.repository import Device, DeviceRepository
from opencloudtouch.dlna.mock import MOCK_SERVER
from opencloudtouch.dlna.repository import DlnaSearchProbeRepository
from opencloudtouch.dlna.service import DlnaService
from opencloudtouch.main import app
from opencloudtouch.presets.repository import PresetRepository
from opencloudtouch.presets.service import PresetService
from opencloudtouch.recents.models import RecentPlay
from opencloudtouch.recents.repository import RecentsRepository
from opencloudtouch.recents.service import RecentsService

DEVICE_ID = "AABBCC112233"


@pytest.fixture
async def client(monkeypatch, tmp_path):
    monkeypatch.setenv("OCT_MOCK_MODE", "true")
    db = str(tmp_path / "oct.db")
    devices, presets = DeviceRepository(db), PresetRepository(db)
    recents_repo, probes = RecentsRepository(db), DlnaSearchProbeRepository(db)
    for repo in (devices, presets, recents_repo, probes):
        await repo.initialize()
    await devices.upsert(
        Device(DEVICE_ID, "192.168.1.100", "Room", "SoundTouch 20", DEVICE_ID, "28")
    )
    recents = RecentsService(recents_repo)
    recent = await recents.add_recent(
        RecentPlay(
            DEVICE_ID,
            "STORED_MUSIC",
            "a1-t2 TRACK",
            "Album One Track 2",
            source_account=f"{MOCK_SERVER.id}/0",
        )
    )
    service = PresetService(presets, devices, DlnaService(probe_repo=probes))
    app.state.speaker_lock = SpeakerLock(devices)
    app.dependency_overrides[get_preset_service] = lambda: service
    app.dependency_overrides[get_recents_service] = lambda: recents
    try:
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://t"
        ) as c:
            yield c, recent.id
    finally:
        app.dependency_overrides.clear()
        for repo in (devices, presets, recents_repo, probes):
            await repo.close()


@pytest.mark.asyncio
async def test_dlna_recent_is_saved_into_the_slot(client):
    c, recent_id = client
    resp = await c.post(
        "/api/presets/dlna/from-recent",
        json={"device_id": DEVICE_ID, "preset_number": 3, "recent_id": recent_id},
    )
    assert resp.status_code == 201, resp.text
    listed = (await c.get(f"/api/presets/{DEVICE_ID}")).json()
    slot = next(p for p in listed if p["preset_number"] == 3)
    assert slot["dlna"] is True
    assert slot["station_url"] == "a1-t2 TRACK"
    assert slot["station_name"] == "Album One Track 2"


@pytest.mark.asyncio
async def test_unknown_recent_is_not_saveable(client):
    c, recent_id = client
    resp = await c.post(
        "/api/presets/dlna/from-recent",
        json={"device_id": DEVICE_ID, "preset_number": 3, "recent_id": recent_id + 1},
    )
    assert resp.status_code == 404
    assert resp.json()["code"] == "recent_not_saveable"
