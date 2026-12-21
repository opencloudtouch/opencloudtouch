"""Speaker settings API: only what the speaker supports, every write read back.

Name and restart keep their endpoints (PUT /name, POST /reboot in routes.py).
"""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Path

from opencloudtouch.core.dependencies import (
    get_device_state_manager,
    get_speaker_settings_service,
)
from opencloudtouch.devices.api.routes import _device_op
from opencloudtouch.devices.services.speaker_settings import SpeakerSettingsService
from opencloudtouch.devices.settings_models import (
    AudioModeIn,
    AutoStandbyIn,
    BluetoothActionResponse,
    ClockDisplayIn,
    ClockTimeIn,
    LanguageIn,
    LevelControl,
    LevelIn,
    SpeakerSettings,
)
from opencloudtouch.devices.state import DeviceStateManager

settings_router = APIRouter(prefix="/api/devices", tags=["Devices"])

Settings = Annotated[SpeakerSettingsService, Depends(get_speaker_settings_service)]
States = Annotated[DeviceStateManager, Depends(get_device_state_manager)]

_READ: dict[int | str, dict[str, Any]] = {
    404: {"description": "Device not found"},
    503: {
        "description": "The speaker is unreachable and its support is not stored yet"
    },
}
_WRITE: dict[int | str, dict[str, Any]] = {
    400: {"description": "Value outside what the speaker accepts"},
    404: {"description": "Device not found"},
    409: {"description": "The speaker does not support this setting"},
    502: {"description": "The speaker rejected the value or did not apply it"},
    503: {"description": "Device unreachable"},
}


@settings_router.get("/{device_id}/settings", responses=_READ)
async def get_speaker_settings(
    device_id: str, service: Settings, states: States
) -> SpeakerSettings:
    """The settings the speaker supports (probed once, stored) and their current values."""
    return await _device_op(
        device_id, "read speaker settings", service.get(device_id), states
    )


@settings_router.post("/{device_id}/settings/refresh", responses=_READ)
async def refresh_speaker_settings(
    device_id: str, service: Settings, states: States
) -> SpeakerSettings:
    """Check again which settings the speaker supports and store the result."""
    return await _device_op(
        device_id,
        "probe speaker settings",
        service.get(device_id, refresh=True),
        states,
    )


@settings_router.put("/{device_id}/settings/language", responses=_WRITE)
async def set_speaker_language(
    device_id: str, body: LanguageIn, service: Settings, states: States
) -> SpeakerSettings:
    """Language of the speaker's announcements and display (any firmware language)."""
    return await _device_op(
        device_id, "set language", service.set_language(device_id, body.value), states
    )


@settings_router.put("/{device_id}/settings/clock-display", responses=_WRITE)
async def set_speaker_clock_display(
    device_id: str, body: ClockDisplayIn, service: Settings, states: States
) -> SpeakerSettings:
    """Clock in the speaker's display on or off, and its 12/24 h format."""
    return await _device_op(
        device_id,
        "set clock display",
        service.set_clock_display(device_id, body.enabled, body.format),
        states,
    )


@settings_router.post("/{device_id}/settings/clock-time/sync", responses=_WRITE)
async def sync_speaker_clock(
    device_id: str, service: Settings, states: States
) -> SpeakerSettings:
    """Set the speaker's clock to the OCT server's time."""
    return await _device_op(
        device_id, "set clock time", service.sync_clock_time(device_id), states
    )


@settings_router.put("/{device_id}/settings/clock-time", responses=_WRITE)
async def set_speaker_clock_time(
    device_id: str, body: ClockTimeIn, service: Settings, states: States
) -> SpeakerSettings:
    """Set the speaker's clock to a date and time entered by hand (read back)."""
    return await _device_op(
        device_id,
        "set clock time",
        service.set_clock_time(device_id, body.local_time),
        states,
    )


@settings_router.put("/{device_id}/settings/auto-standby", responses=_WRITE)
async def set_speaker_auto_standby(
    device_id: str, body: AutoStandbyIn, service: Settings, states: States
) -> SpeakerSettings:
    """Switch the speaker off by itself after a while without sound."""
    return await _device_op(
        device_id,
        "set auto standby",
        service.set_auto_standby(device_id, body.enabled),
        states,
    )


@settings_router.put("/{device_id}/settings/levels/{control}", responses=_WRITE)
async def set_speaker_level(
    device_id: str,
    control: Annotated[LevelControl, Path()],
    body: LevelIn,
    service: Settings,
    states: States,
) -> SpeakerSettings:
    """Bass, balance, treble or a soundbar's speaker levels."""
    return await _device_op(
        device_id,
        f"set {control}",
        service.set_level(device_id, control, body.value),
        states,
    )


@settings_router.put("/{device_id}/settings/audio-mode", responses=_WRITE)
async def set_speaker_audio_mode(
    device_id: str, body: AudioModeIn, service: Settings, states: States
) -> SpeakerSettings:
    """A soundbar's audio mode (for example dialogue mode)."""
    return await _device_op(
        device_id,
        "set audio mode",
        service.set_audio_mode(device_id, body.mode),
        states,
    )


@settings_router.post("/{device_id}/bluetooth/pairing", responses=_WRITE)
async def enter_bluetooth_pairing(
    device_id: str, service: Settings, states: States
) -> BluetoothActionResponse:
    """Make the speaker visible for a new Bluetooth device (pairing mode)."""
    await _device_op(
        device_id,
        "enter bluetooth pairing",
        service.enter_bluetooth_pairing(device_id),
        states,
    )
    return BluetoothActionResponse(device_id=device_id, action="pairing")


@settings_router.post("/{device_id}/bluetooth/clear", responses=_WRITE)
async def clear_bluetooth_paired(
    device_id: str, service: Settings, states: States
) -> BluetoothActionResponse:
    """Forget all Bluetooth devices paired with the speaker."""
    await _device_op(
        device_id,
        "clear bluetooth list",
        service.clear_bluetooth_paired(device_id),
        states,
    )
    return BluetoothActionResponse(device_id=device_id, action="cleared")
