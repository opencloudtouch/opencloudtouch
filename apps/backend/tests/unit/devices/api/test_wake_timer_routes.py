"""Wake timer API."""

from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi.testclient import TestClient

from opencloudtouch.core.dependencies import get_wake_timer_service
from opencloudtouch.devices.services.wake_timer import WakeTimer
from opencloudtouch.main import app

URL = "/api/devices/AABBCCDDEEFF/wake-timer"
TIMER = WakeTimer("AABBCCDDEEFF", datetime(2026, 12, 8, 6, 30, tzinfo=UTC))


@pytest.fixture
def timers():
    service = MagicMock()
    service.start = AsyncMock(return_value=TIMER)
    service.cancel = AsyncMock(return_value=True)
    service.get = MagicMock(return_value=TIMER)
    app.dependency_overrides[get_wake_timer_service] = lambda: service
    yield service
    app.dependency_overrides.pop(get_wake_timer_service, None)


@pytest.fixture
def client():
    return TestClient(app)


def test_set_a_timer(client, timers):
    response = client.put(URL, json={"seconds": 3600})
    assert response.status_code == 200
    assert response.json()["wakes_at"].startswith("2026-12-08T06:30")
    timers.start.assert_awaited_once_with("AABBCCDDEEFF", 3600)


@pytest.mark.parametrize("seconds", [0, 59, 86401, "x", 1.5])
def test_invalid_seconds_are_refused(client, timers, seconds):
    assert client.put(URL, json={"seconds": seconds}).status_code == 422


def test_unknown_speaker_is_404(client, timers):
    timers.start.side_effect = LookupError("AABBCCDDEEFF")
    assert client.put(URL, json={"seconds": 60}).status_code == 404


def test_get_returns_the_timer_or_null(client, timers):
    assert client.get(URL).json()["wakes_at"].startswith("2026-12-08T06:30")
    timers.get.return_value = None
    body = client.get(URL).json()
    sent = datetime.fromisoformat(body.pop("server_time"))
    assert abs(sent - datetime.now(UTC)) < timedelta(minutes=1)
    assert body == {"device_id": "AABBCCDDEEFF", "wakes_at": None}


def test_delete_cancels(client, timers):
    assert client.delete(URL).status_code == 204
    timers.cancel.assert_awaited_once_with("AABBCCDDEEFF")
