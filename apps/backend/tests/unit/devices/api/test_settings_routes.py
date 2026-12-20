"""Speaker settings API: support, values, writes with read-back, Bluetooth actions."""

from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi.testclient import TestClient

from opencloudtouch.core.dependencies import (
    get_device_state_manager,
    get_speaker_settings_service,
)
from opencloudtouch.devices.services.speaker_settings import SpeakerSettingsService
from opencloudtouch.devices.settings_client import MockSpeakerSettingsClient
from opencloudtouch.devices.settings_support_repository import (
    SpeakerSettingsSupportRepository,
)
from opencloudtouch.main import app

BASE = "/api/devices/A"


class Devices:
    model = "SoundTouch 30"

    async def get_by_device_id(self, device_id):
        if device_id != "A":
            return None
        return SimpleNamespace(device_id="A", ip="10.9.9.9", model=self.model)


@pytest.fixture
async def setup(tmp_path):
    repo = SpeakerSettingsSupportRepository(tmp_path / "oct.db")
    await repo.initialize()
    MockSpeakerSettingsClient._state.clear()
    devices = Devices()
    service = SpeakerSettingsService(
        repo,
        devices,
        client_factory=lambda ip, model: MockSpeakerSettingsClient(ip, model),
    )
    states = SimpleNamespace(mark_device_offline=AsyncMock())
    app.dependency_overrides[get_speaker_settings_service] = lambda: service
    app.dependency_overrides[get_device_state_manager] = lambda: states
    yield TestClient(app), devices, states
    app.dependency_overrides.pop(get_speaker_settings_service, None)
    app.dependency_overrides.pop(get_device_state_manager, None)
    await repo.close()


async def test_get_settings(setup):
    client, _, _ = setup
    body = client.get(f"{BASE}/settings").json()
    assert body["reachable"] is True
    assert body["support"]["clock_display"] is True
    assert body["support"]["bass"] == {
        "minimum": -9,
        "maximum": 0,
        "step": 1,
        "default": 0,
    }
    assert body["values"]["language"] == 2
    assert body["probed_at"]


async def test_unknown_device(setup):
    client, _, _ = setup
    assert client.get("/api/devices/B/settings").status_code == 404


async def test_refresh_stores_a_new_probe(setup):
    client, devices, _ = setup
    assert client.get(f"{BASE}/settings").json()["support"]["clock_display"] is True
    devices.model = "SoundTouch 10"
    assert client.get(f"{BASE}/settings").json()["support"]["clock_display"] is True
    refreshed = client.post(f"{BASE}/settings/refresh").json()
    assert refreshed["support"]["clock_display"] is False


async def test_writes_return_the_read_back_values(setup):
    client, _, _ = setup
    assert (
        client.put(f"{BASE}/settings/language", json={"value": 22}).json()["values"][
            "language"
        ]
        == 22
    )
    clock = client.put(
        f"{BASE}/settings/clock-display", json={"enabled": False, "format": "12"}
    ).json()["values"]
    assert (clock["clock_display"], clock["clock_format"]) == (False, "12")
    assert client.post(f"{BASE}/settings/clock-time/sync").json()["values"][
        "clock_time"
    ]
    manual = client.put(
        f"{BASE}/settings/clock-time", json={"local_time": "2026-12-24T18:30:00"}
    )
    assert manual.status_code == 200
    assert manual.json()["values"]["clock_time"].startswith("2026-12-24T18:30")
    assert (
        client.put(f"{BASE}/settings/auto-standby", json={"enabled": False}).json()[
            "values"
        ]["auto_standby"]
        is False
    )
    assert (
        client.put(f"{BASE}/settings/levels/bass", json={"value": -5}).json()["values"][
            "bass"
        ]
        == -5
    )
    assert (
        client.put(f"{BASE}/settings/levels/balance", json={"value": 2}).json()[
            "values"
        ]["balance"]
        == 2
    )


async def test_invalid_and_unsupported_values(setup):
    client, _, _ = setup
    assert client.put(f"{BASE}/settings/language", json={"value": 0}).status_code == 400
    clock_time = f"{BASE}/settings/clock-time"
    assert (
        client.put(clock_time, json={"local_time": "1990-01-01T00:00"}).status_code
        == 400
    )
    assert client.put(clock_time, json={"local_time": "morgen"}).status_code == 422
    assert (
        client.put(f"{BASE}/settings/levels/bass", json={"value": 4}).status_code == 400
    )
    assert (
        client.put(f"{BASE}/settings/levels/volume", json={"value": 4}).status_code
        == 422
    )
    response = client.put(f"{BASE}/settings/levels/treble", json={"value": 0})
    assert response.status_code == 409
    assert response.json()["code"] == "speaker_setting_unsupported"
    assert (
        client.put(
            f"{BASE}/settings/audio-mode", json={"mode": "AUDIO_MODE_DIALOG"}
        ).status_code
        == 409
    )


async def test_soundbar_audio_mode(setup):
    client, devices, _ = setup
    devices.model = "SoundTouch 300"
    body = client.put(
        f"{BASE}/settings/audio-mode", json={"mode": "AUDIO_MODE_DIALOG"}
    ).json()
    assert body["values"]["audio_mode"] == "AUDIO_MODE_DIALOG"


async def test_bluetooth_actions(setup):
    client, _, _ = setup
    assert client.post(f"{BASE}/bluetooth/pairing").json() == {
        "device_id": "A",
        "action": "pairing",
    }
    assert client.post(f"{BASE}/bluetooth/clear").json()["action"] == "cleared"


async def test_an_unreachable_speaker_is_marked_offline(setup, monkeypatch):
    client, _, states = setup
    from opencloudtouch.core.exceptions import DeviceConnectionError

    async def down(self):
        raise DeviceConnectionError("10.9.9.9")

    monkeypatch.setattr(MockSpeakerSettingsClient, "probe", down)
    response = client.get(f"{BASE}/settings")
    assert response.status_code == 503
    states.mark_device_offline.assert_awaited_once_with("A")
