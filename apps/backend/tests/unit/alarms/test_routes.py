"""Alarm API (Milestone 13, task 78)."""

from datetime import datetime, timedelta
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from opencloudtouch.alarms.repository import AlarmRepository
from opencloudtouch.alarms.service import AlarmService
from opencloudtouch.core.dependencies import get_alarm_service
from opencloudtouch.main import app

BODY = {"device_ids": ["A"], "time": "06:45", "days": [0, 1, 2, 3, 4], "preset": 2}


@pytest.fixture
async def client(tmp_path):
    repo = AlarmRepository(tmp_path / "oct.db")
    await repo.initialize()

    class Devices:
        async def get_by_device_id(self, device_id):
            return (
                SimpleNamespace(device_id="A", ip="10.0.0.1")
                if device_id == "A"
                else None
            )

    service = AlarmService(repo, Devices())
    app.dependency_overrides[get_alarm_service] = lambda: service
    yield TestClient(app)
    app.dependency_overrides.pop(get_alarm_service, None)
    await repo.close()


async def test_create_list_update_delete(client):
    created = client.post("/api/alarms", json=BODY)
    assert created.status_code == 201
    alarm = created.json()
    assert alarm["duration"] is None
    assert alarm["raise_volume"] is False
    assert alarm["enabled"] is True
    assert "volume" not in alarm
    assert "fade_in" not in alarm
    assert alarm["last_result"] is None

    listed = client.get("/api/alarms").json()
    assert [a["id"] for a in listed["alarms"]] == [alarm["id"]]
    assert listed["server_time"]
    assert listed["time_zone"]

    changed = client.put(f"/api/alarms/{alarm['id']}", json={**BODY, "enabled": False})
    assert changed.status_code == 200
    assert changed.json()["enabled"] is False

    assert client.delete(f"/api/alarms/{alarm['id']}").status_code == 204
    assert client.get("/api/alarms").json()["alarms"] == []


async def test_an_alarm_keeps_the_time_zone_it_was_set_in(client):
    created = client.post("/api/alarms", json={**BODY, "time_zone": "Europe/Berlin"})
    assert created.status_code == 201
    path = f"/api/alarms/{created.json()['id']}"
    assert client.get("/api/alarms").json()["alarms"][0]["time_zone"] == "Europe/Berlin"
    changed = client.put(path, json={**BODY, "time_zone": "America/New_York"})
    assert changed.json()["time_zone"] == "America/New_York"


async def test_the_next_run_tells_the_browser_the_instant_and_the_zone(client):
    def next_run(zone):
        body = {**BODY, "days": [], "time_zone": zone}
        created = client.post("/api/alarms", json=body).json()
        listed = client.get("/api/alarms").json()["alarms"]
        alarm = next(a for a in listed if a["id"] == created["id"])
        assert alarm["next_run_at"] == created["next_run_at"]
        return datetime.fromisoformat(alarm["next_run_at"])

    tokyo = next_run("Asia/Tokyo")
    assert (tokyo.hour, tokyo.minute) == (6, 45)  # the wall clock of the alarm's zone
    assert tokyo.utcoffset() == timedelta(hours=9)
    # without a zone: the server's own clock with the server's own offset, whatever it is
    server = next_run(None)
    assert (server.hour, server.minute) == (6, 45)
    assert server.utcoffset() == server.replace(tzinfo=None).astimezone().utcoffset()


async def test_unknown_alarm_and_speaker_give_404(client):
    assert client.put("/api/alarms/99", json=BODY).status_code == 404
    assert client.delete("/api/alarms/99").status_code == 404
    response = client.post("/api/alarms", json={**BODY, "device_ids": ["A", "nope"]})
    assert response.status_code == 404
    assert response.json()["code"] == "device_not_found"


@pytest.mark.parametrize(
    "change",
    [
        {"time": "24:00"},
        {"time": "7:00"},
        {"days": [7]},
        {"preset": 0},
        {"preset": 7},
        {"duration": 0},
        {"duration": 45},
        {"duration": 120},
        {"raise_volume": "slowly"},
        {"time_zone": "Mars/Olympus"},
        {"time_zone": "../etc/passwd"},
        {"time_zone": ""},
    ],
)
async def test_invalid_alarms_are_refused(client, change):
    assert client.post("/api/alarms", json={**BODY, **change}).status_code == 422


@pytest.mark.parametrize("duration", [15, 30, 60, 90, None])
async def test_the_allowed_durations(client, duration):
    response = client.post("/api/alarms", json={**BODY, "duration": duration})
    assert response.status_code == 201
    assert response.json()["duration"] == duration


async def test_an_alarm_for_several_speakers_reports_each_result(client):
    created = client.post("/api/alarms", json={**BODY, "device_ids": ["A", "A"]})
    assert created.status_code == 201
    alarm = created.json()
    assert alarm["device_ids"] == ["A"]
    assert alarm["last_results"] == []
    assert "device_id" not in alarm


@pytest.mark.parametrize(
    "change", [{"device_ids": []}, {"device_ids": [""]}, {"device_ids": "A"}]
)
async def test_an_alarm_needs_speakers(client, change):
    assert client.post("/api/alarms", json={**BODY, **change}).status_code == 422


async def test_the_old_single_speaker_field_is_refused(client):
    body = {k: v for k, v in BODY.items() if k != "device_ids"}
    assert (
        client.post("/api/alarms", json={**body, "device_id": "A"}).status_code == 422
    )
