"""Sleep timer API (Milestone 11)."""

from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi.testclient import TestClient

from opencloudtouch.core.dependencies import get_sleep_timer_service
from opencloudtouch.core.exceptions import DomainValidationError
from opencloudtouch.devices.services.sleep_timer import SleepTimer
from opencloudtouch.main import app

URL = "/api/devices/AABBCCDDEEFF/sleep-timer"
TIMER = SleepTimer(
    device_id="AABBCCDDEEFF",
    ends_at=datetime(2026, 12, 7, 22, 0, tzinfo=UTC),
    devices=["AABBCCDDEEFF", "112233445566"],
)


@pytest.fixture
def timers():
    service = MagicMock()
    service.start = AsyncMock(return_value=TIMER)
    service.cancel = AsyncMock(return_value=True)
    service.get = MagicMock(return_value=TIMER)
    app.dependency_overrides[get_sleep_timer_service] = lambda: service
    yield service
    app.dependency_overrides.pop(get_sleep_timer_service, None)


@pytest.fixture
def client():
    return TestClient(app)


def test_set_a_timer(client, timers):
    response = client.put(URL, json={"minutes": 45})

    assert response.status_code == 200
    body = response.json()
    assert body["devices"] == ["AABBCCDDEEFF", "112233445566"]
    assert body["ends_at"].startswith("2026-12-07T22:00")
    # the browser counts down by the server's clock, its own may differ
    sent = datetime.fromisoformat(body["server_time"])
    assert abs(sent - datetime.now(UTC)) < timedelta(minutes=1)
    timers.start.assert_awaited_once_with("AABBCCDDEEFF", 45)


@pytest.mark.parametrize("minutes", [0, 241, "x"])
def test_invalid_minutes_are_refused(client, timers, minutes):
    assert client.put(URL, json={"minutes": minutes}).status_code == 422
    timers.start.assert_not_awaited()


def test_unknown_speaker_is_404(client, timers):
    timers.start.side_effect = LookupError("AABBCCDDEEFF")
    assert client.put(URL, json={"minutes": 10}).status_code == 404


def test_zone_member_is_refused(client, timers):
    timers.start.side_effect = DomainValidationError("zone member", field="device_id")
    response = client.put(URL, json={"minutes": 10})
    assert 400 <= response.status_code < 500


def test_read_without_a_timer(client, timers):
    timers.get.return_value = None
    body = client.get(URL).json()
    assert body["ends_at"] is None
    assert body["devices"] == []


def test_cancel(client, timers):
    assert client.delete(URL).status_code == 204
    timers.cancel.assert_awaited_once_with("AABBCCDDEEFF")
