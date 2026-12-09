"""Payload schemas of the browser event stream (``GET /api/events/device-stream``).

Each SSE message's ``event:`` name selects one model below for its JSON ``data``.
The models are published in OpenAPI (``components.schemas``) so the frontend gets
generated types; ``test_event_contract`` validates the real output against them.
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, ConfigDict

from opencloudtouch.presets.api.routes import PresetResponse


class _Envelope(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: Literal[1]
    timestamp: datetime


class _DeviceEnvelope(_Envelope):
    device_id: str


class SseVolumeEvent(_DeviceEnvelope):
    """``volume``: the speaker-reported (actual) and requested (target) level."""

    actual: int
    target: int
    muted: bool


class SseNowPlayingEvent(_DeviceEnvelope):
    """``now_playing`` and ``metadata_enriched``: the REST now-playing shape."""

    source: str
    state: str
    station_name: str | None = None
    artist: str | None = None
    track: str | None = None
    album: str | None = None
    artwork_url: str | None = None
    shuffle_setting: str | None = None
    repeat_setting: str | None = None
    skip_enabled: bool = False
    skip_previous_enabled: bool = False
    dlna: bool = False
    preset_number: int | None = None
    location: str | None = None


class SseConnectionEvent(_DeviceEnvelope):
    """``connection``: OCT's WebSocket connection to the speaker."""

    connection_state: Literal[
        "connecting", "connected", "reconnecting", "disconnected", "failed"
    ]


class SsePresetsEvent(_DeviceEnvelope):
    """``presets``: the device's full preset list (GET /api/presets/{device_id})."""

    presets: list[PresetResponse]


class SseSourceErrorEvent(_DeviceEnvelope):
    """``source_error``: the speaker's error code; its free text is not forwarded."""

    code: int | None
    name: str
    severity: str
    not_set_up: bool | None = Field(
        default=None,
        description="Sent only as true: the speaker's margeURL is not this OCT, so it "
        "must be set up before it can play",
    )


class SseDeviceEvent(_DeviceEnvelope):
    """``zone`` and ``group``: a change notice; read the resource again."""


class SseSnapshotEvent(_Envelope):
    """``snapshot``: ends the initial replay; later events have ids > last_event_id."""

    last_event_id: int
    device_ids: list[str]


SSE_EVENT_MODELS: dict[str, type[BaseModel]] = {
    "volume": SseVolumeEvent,
    "now_playing": SseNowPlayingEvent,
    "metadata_enriched": SseNowPlayingEvent,
    "connection": SseConnectionEvent,
    "presets": SsePresetsEvent,
    "source_error": SseSourceErrorEvent,
    "zone": SseDeviceEvent,
    "group": SseDeviceEvent,
    "snapshot": SseSnapshotEvent,
}

EVENT_MODELS: tuple[type[BaseModel], ...] = tuple(
    dict.fromkeys(SSE_EVENT_MODELS.values())
)


class CapabilityFeatures(BaseModel):
    """UI feature flags; a missing flag means unknown for capabilities stored earlier."""

    model_config = ConfigDict(extra="allow")

    hdmi_control: bool | None = None
    bass_control: bool | None = None
    balance_control: bool | None = None
    advanced_audio: bool | None = None
    tone_controls: bool | None = None
    bluetooth: bool | None = None
    aux_input: bool | None = None
    zone_support: bool | None = None
    group_support: bool | None = None
    lr_stereo: bool | None = None


class BassSettings(BaseModel):
    available: bool
    minimum: int
    maximum: int
    default: int


class CapabilitySettings(BaseModel):
    model_config = ConfigDict(extra="allow")

    bass: BassSettings | None = None


class DeviceCapabilitiesResponse(BaseModel):
    """GET /api/devices/{device_id}/capabilities.

    ``listed_sources`` is the speaker's own source-key list; ``null`` means unknown
    (stored by an older release), not "no sources". Unknown stored keys are kept.
    """

    model_config = ConfigDict(extra="allow")

    device_id: str
    device_type: str | None = None
    is_soundbar: bool | None = None
    features: CapabilityFeatures = CapabilityFeatures()
    sources: list[str] = []
    listed_sources: list[str] | None = None
    advanced: dict[str, bool] = {}
    settings: CapabilitySettings | None = None
