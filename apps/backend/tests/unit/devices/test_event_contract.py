"""The SSE payloads match the schemas published in OpenAPI (Milestone 2, task 10)."""

from __future__ import annotations

import json
from unittest.mock import AsyncMock, MagicMock

import pytest

from opencloudtouch.devices.api.event_models import EVENT_MODELS, SSE_EVENT_MODELS
from opencloudtouch.devices.api.event_routes import _event_to_sse, _stream_events
from opencloudtouch.devices.client import NowPlayingInfo, VolumeInfo
from opencloudtouch.devices.state import DeviceStateManager
from opencloudtouch.devices.websocket.connection import ConnectionState
from opencloudtouch.devices.websocket.parser import DeviceEvent, EventType


def _parse(sse: str) -> tuple[str, dict]:
    fields = dict(
        line.split(": ", 1) for line in sse.strip().splitlines() if ": " in line
    )
    return fields["event"], json.loads(fields["data"])


def _validate(sse: str) -> None:
    event_type, data = _parse(sse)
    SSE_EVENT_MODELS[event_type].model_validate(data)


_PRESET = {
    "id": 1,
    "device_id": "D1",
    "preset_number": 1,
    "station_uuid": "u",
    "station_name": "A",
    "station_url": "http://a",
    "station_homepage": None,
    "station_favicon": None,
    "source": "LOCAL_INTERNET_RADIO",
    "source_account": None,
    "station_artist": None,
    "source_tab": "stream",
    "dlna": False,
    "created_at": "2026-12-03T00:00:00+00:00",
    "updated_at": "2026-12-03T00:00:00+00:00",
}


@pytest.mark.parametrize(
    "event",
    [
        DeviceEvent("D1", EventType.VOLUME, volume=VolumeInfo(1, 1, False)),
        DeviceEvent(
            "D1",
            EventType.NOW_PLAYING,
            now_playing=NowPlayingInfo(source="AUX", state="PLAY_STATE"),
        ),
        DeviceEvent(
            "D1",
            EventType.METADATA_ENRICHED,
            now_playing=NowPlayingInfo(source="AUX", state="PLAY_STATE", track="T"),
        ),
        DeviceEvent(
            "D1", EventType.CONNECTION, connection_state=ConnectionState.FAILED
        ),
        DeviceEvent("D1", EventType.PRESETS, presets=[_PRESET]),
        DeviceEvent(
            "D1",
            EventType.SOURCE_ERROR,
            error_code=1604,
            error_name="X",
            error_severity="Unrecoverable",
        ),
        DeviceEvent("D1", EventType.ZONE),
        DeviceEvent("D1", EventType.GROUP),
    ],
    ids=lambda e: e.event_type.value,
)
def test_bus_events_match_their_schema(event):
    event.event_id = 7
    _validate(_event_to_sse(event, preset_number=None))


@pytest.mark.asyncio
async def test_snapshot_messages_match_their_schema():
    mgr = DeviceStateManager()
    await mgr.set_connection_state("D1", ConnectionState.CONNECTED)
    mgr.update_volume("D1", VolumeInfo(2, 2, False))
    mgr.update_now_playing("D1", NowPlayingInfo(source="AUX", state="STANDBY"))
    request = MagicMock(is_disconnected=AsyncMock(return_value=True))

    for chunk in [m async for m in _stream_events(request, mgr)]:
        for message in chunk.strip().split("\n\n"):
            _validate(message)


def test_every_sse_event_type_is_documented():
    sent = {t.value for t in EventType} - {"now_selection", "bass", "unknown"}
    assert sent | {"snapshot"} <= set(SSE_EVENT_MODELS)


def test_openapi_publishes_event_and_capabilities_schemas():
    from opencloudtouch.main import app

    schemas = app.openapi()["components"]["schemas"]
    for model in EVENT_MODELS:
        assert model.__name__ in schemas
    assert "DeviceCapabilitiesResponse" in schemas
    stream = app.openapi()["paths"]["/api/events/device-stream"]["get"]
    assert "text/event-stream" in stream["responses"]["200"]["content"]
