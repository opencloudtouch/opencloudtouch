"""SSE endpoint for real-time device events.

Clients connect to ``GET /api/events/device-stream`` and receive
``DeviceEvent`` objects as Server-Sent Events.

Envelope (schema version 1, ADR 010): every bus event has an SSE ``id:`` that
increases for the server process, and its JSON data carries ``schema_version`` and
``timestamp``. A connect first replays a snapshot (``now_playing``/``volume``/
``connection`` per known device) and then sends ``event: snapshot`` with
``last_event_id``: the events that follow have larger ids. Delivery is at-most-once;
a client that falls behind has its stream ended and resyncs from a new snapshot.
"""

from __future__ import annotations

import asyncio
import json
import logging
from datetime import UTC, datetime
from typing import Annotated, AsyncGenerator

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse

from opencloudtouch.core.dependencies import (
    get_device_state_manager,
    get_preset_service,
)
from opencloudtouch.devices.client import NowPlayingInfo
from opencloudtouch.devices.state import DeviceStateManager
from opencloudtouch.devices.websocket.connection import ConnectionState
from opencloudtouch.devices.websocket.parser import DeviceEvent, EventType
from opencloudtouch.presets.service import (
    PresetService,
    match_content_item_preset,
    match_stored_music_preset,
)

logger = logging.getLogger(__name__)

event_router = APIRouter(tags=["Events"])

_KEEPALIVE_INTERVAL = 15  # seconds
SCHEMA_VERSION = 1


def _message(
    event_type: str, data: dict, timestamp: datetime, event_id: int = 0
) -> str:
    """One SSE message in the versioned envelope (``id:`` only for bus events)."""
    data = {
        **data,
        "schema_version": SCHEMA_VERSION,
        "timestamp": timestamp.isoformat(),
    }
    head = f"id: {event_id}\n" if event_id else ""
    return f"{head}event: {event_type}\ndata: {json.dumps(data)}\n\n"


def _dlna_fields(np: NowPlayingInfo, preset_number: int | None) -> dict[str, object]:
    """DLNA flag, preset slot and DLNA location of the REST now-playing shape."""
    return {
        "dlna": np.is_dlna,
        "preset_number": preset_number,
        "location": np.dlna_location,
    }


async def _preset_number(
    device_id: str,
    np: NowPlayingInfo | None,
    preset_service: PresetService | None,
) -> int | None:
    """Slot of the playing item, same lookup as the REST route (decision 31, T3)."""
    if preset_service is None or np is None:
        return None
    if np.source == "STORED_MUSIC":
        match = await match_stored_music_preset(
            {"artwork_url": np.artwork_url}, np, device_id, preset_service
        )
    else:
        match = await match_content_item_preset(np, device_id, preset_service)
    return match.preset_number if match else None


def _event_to_sse(event: DeviceEvent, preset_number: int | None = None) -> str:
    """Format a ``DeviceEvent`` as an SSE message.

    The ``event:`` field is the event type name (e.g. ``volume``).
    The ``data:`` payload matches the existing REST API format.
    """
    data: dict = {"device_id": event.device_id}

    if event.now_playing:
        data.update(
            {
                "source": event.now_playing.source,
                "state": event.now_playing.state,
                "station_name": event.now_playing.station_name,
                "artist": event.now_playing.artist,
                "track": event.now_playing.track,
                "album": event.now_playing.album,
                "artwork_url": event.now_playing.artwork_url,
                "shuffle_setting": event.now_playing.shuffle_setting,
                "repeat_setting": event.now_playing.repeat_setting,
                "skip_enabled": event.now_playing.skip_enabled,
                "skip_previous_enabled": event.now_playing.skip_previous_enabled,
                **_dlna_fields(event.now_playing, preset_number),
            }
        )

    if event.volume:
        data.update(
            {
                "actual": event.volume.actual,
                "target": event.volume.target,
                "muted": event.volume.muted,
            }
        )

    if event.connection_state is not None:
        data["connection_state"] = event.connection_state.value

    if event.presets is not None:
        data["presets"] = event.presets

    if event.event_type == EventType.SOURCE_ERROR:
        # the speaker's free text is deliberately not forwarded
        data.update(
            {
                "code": event.error_code,
                "name": event.error_name,
                "severity": event.error_severity,
            }
        )
        if event.not_set_up:
            data["not_set_up"] = True

    return _message(event.event_type.value, data, event.timestamp, event.event_id)


def _snapshot_to_sse(device_id: str, state, preset_number: int | None = None) -> str:
    """Format initial snapshot for a device as SSE messages."""
    messages = ""
    as_of = datetime.fromtimestamp(state.last_update, UTC)

    if state.now_playing:
        np = state.now_playing
        data = {
            "device_id": device_id,
            "source": np.source,
            "state": np.state,
            "station_name": np.station_name,
            "artist": np.artist,
            "track": np.track,
            "album": np.album,
            "artwork_url": np.artwork_url,
            "shuffle_setting": np.shuffle_setting,
            "repeat_setting": np.repeat_setting,
            "skip_enabled": np.skip_enabled,
            "skip_previous_enabled": np.skip_previous_enabled,
            **_dlna_fields(np, preset_number),
        }
        messages += _message("now_playing", data, as_of)

    if state.volume:
        vol = state.volume
        data = {
            "device_id": device_id,
            "actual": vol.actual,
            "target": vol.target,
            "muted": vol.muted,
        }
        messages += _message("volume", data, as_of)

    if messages or state.connection_state != ConnectionState.DISCONNECTED:
        data = {
            "device_id": device_id,
            "connection_state": state.connection_state.value,
        }
        messages += _message("connection", data, as_of)

    return messages


async def _stream_events(
    request: Request,
    state_manager: DeviceStateManager,
    preset_service: PresetService | None = None,
) -> AsyncGenerator[str, None]:
    """Generate SSE messages from the device state manager event bus."""
    queue = state_manager.subscribe()
    # Read together with subscribe(): every later event lands in the queue with a larger id
    last_event_id = state_manager.last_event_id
    try:
        # 2.3.2: Initial snapshot for all known devices
        device_ids = []
        for device_id, state in state_manager.get_all_states().items():
            slot = await _preset_number(device_id, state.now_playing, preset_service)
            snapshot = _snapshot_to_sse(device_id, state, slot)
            if snapshot:
                device_ids.append(device_id)
                yield snapshot
        yield _message(
            "snapshot",
            {"last_event_id": last_event_id, "device_ids": device_ids},
            datetime.now(UTC),
        )

        # Stream events with keepalive
        while True:
            if await request.is_disconnected():
                logger.debug("SSE client disconnected (request closed)")
                break
            try:
                event: DeviceEvent | None = await asyncio.wait_for(
                    queue.get(), timeout=_KEEPALIVE_INTERVAL
                )
                if event is None:
                    # This client fell behind (publish() overflow): end the response so
                    # EventSource reconnects and gets a fresh snapshot instead of a gap.
                    logger.info("SSE client fell behind: ending stream for a resync")
                    break
                slot = await _preset_number(
                    event.device_id, event.now_playing, preset_service
                )
                sse_msg = _event_to_sse(event, slot)
                logger.debug(
                    "SSE → %s for device %s",
                    event.event_type.value,
                    event.device_id,
                )
                yield sse_msg
            except asyncio.TimeoutError:
                # 2.3.3: Keepalive comment
                yield ": keepalive\n\n"
                # Browsers hide comments from scripts: the named event lets the page
                # notice a connection that died without any error.
                yield _message("heartbeat", {}, datetime.now(UTC))
    except asyncio.CancelledError:
        logger.debug("SSE client disconnected (cancelled)")
        raise
    finally:
        state_manager.unsubscribe(queue)
        logger.debug("SSE subscriber cleaned up")


@event_router.get(
    "/api/events/device-stream",
    response_class=StreamingResponse,
    responses={
        200: {
            "description": (
                "Server-Sent Events. The `event:` name selects the JSON schema of "
                "`data`: volume -> SseVolumeEvent; now_playing, metadata_enriched -> "
                "SseNowPlayingEvent; connection -> SseConnectionEvent; presets -> "
                "SsePresetsEvent; source_error -> SseSourceErrorEvent; zone, group -> "
                "SseDeviceEvent; snapshot -> SseSnapshotEvent."
            ),
            "content": {"text/event-stream": {"schema": {"type": "string"}}},
        }
    },
)
async def device_event_stream(
    request: Request,
    state_manager: Annotated[DeviceStateManager, Depends(get_device_state_manager)],
    preset_service: Annotated[PresetService, Depends(get_preset_service)],
):
    """Stream device events via Server-Sent Events.

    Pushes an initial snapshot of all known device states, then streams
    real-time updates. A keepalive comment is sent every 15 seconds.

    Event ``presets`` carries ``{"device_id": str, "presets": [...]}``: the
    device's full preset list in the shape of GET /api/presets/{device_id}.
    It follows a preset change on the speaker and a background sync that found
    a difference.
    """
    return StreamingResponse(
        _stream_events(request, state_manager, preset_service),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
