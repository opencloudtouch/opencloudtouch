"""
Device API Routes
CRUD endpoints for device management. Discovery endpoints extracted to discovery_routes.py.
"""

import logging
from collections.abc import Awaitable
from dataclasses import replace
from datetime import UTC, datetime
from typing import Annotated, Literal, TypeVar

from fastapi import APIRouter, Body, Depends, HTTPException
from pydantic import BaseModel, Field, StrictInt

from opencloudtouch.bmx.tunein import resolve_tunein_location
from opencloudtouch.core.config import AppConfig, get_config
from opencloudtouch.core.dependencies import (
    PlayServiceDep,
    RecentsServiceDep,
    SpeakerLockDep,
    get_device_service,
    get_device_state_manager,
    get_preset_service,
    get_sleep_timer_service,
    get_stereo_pair_repo,
    get_wake_timer_service,
    get_zone_repo,
)
from opencloudtouch.core.exceptions import (
    CodedApiError,
    DeviceConnectionError,
    DeviceNotFoundError,
    DomainValidationError,
)
from opencloudtouch.core.speaker_lock import SHARED_RESPONSES
from opencloudtouch.core.image_url import is_image_url as _is_image_url
from opencloudtouch.devices.api.event_models import DeviceCapabilitiesResponse
from opencloudtouch.devices.client import (
    SHUFFLE_REPEAT_KEYS,
    ContentItem,
    NowPlayingInfo,
)
from opencloudtouch.devices.service import DeviceService
from opencloudtouch.devices.services.play_service import RADIO_SOURCE, replayable
from opencloudtouch.devices.services.sleep_timer import SleepTimer, SleepTimerService
from opencloudtouch.devices.services.wake_timer import WakeTimer, WakeTimerService
from opencloudtouch.devices.state import DeviceState, DeviceStateManager
from opencloudtouch.devices.websocket.connection import ConnectionState
from opencloudtouch.devices.websocket.icy_worker import RADIO_SOURCES
from opencloudtouch.presets.models import Preset
from opencloudtouch.presets.parser import orion_station
from opencloudtouch.presets.service import (
    PresetService,
    match_content_item_preset,
    match_stored_music_preset,
)
from opencloudtouch.recents.models import RecentPlay
from opencloudtouch.stereo_pairs.device_info import load_stereo_context, stereo_fields
from opencloudtouch.stereo_pairs.repository import StereoPairRepository
from opencloudtouch.streaming.icy_metadata import IcyMetadata, probe_stream
from opencloudtouch.streaming.metadata_cache import MISSING, MetadataCache, _Missing
from opencloudtouch.zones.repository import ZoneRepository

logger = logging.getLogger(__name__)

T = TypeVar("T")

# Module-level singleton — no DB, no DI needed
_metadata_cache = MetadataCache(ttl=15.0)

router = APIRouter(prefix="/api/devices", tags=["Devices"])


async def _device_op(
    device_id: str,
    action: str,
    coro: Awaitable[T],
    state_manager: DeviceStateManager | None = None,
) -> T:
    """Execute a device service call with standardized error handling.

    Domain exceptions (DeviceNotFoundError, DomainValidationError,
    DeviceConnectionError) propagate to global handlers.
    Only unexpected exceptions are wrapped in 500.

    When *state_manager* is provided and a DeviceConnectionError occurs,
    the device is marked offline via SSE so all connected clients learn
    immediately.
    """
    try:
        return await coro
    except DeviceConnectionError:
        if state_manager:
            await state_manager.mark_device_offline(device_id)
        raise
    except (
        CodedApiError,
        DeviceNotFoundError,
        DomainValidationError,
        HTTPException,
    ):
        raise
    except Exception as e:
        logger.exception("Failed to %s for device %s", action, device_id)
        raise HTTPException(  # NOSONAR
            status_code=500, detail=f"Failed to {action}"
        ) from e


class DeviceResponse(BaseModel):
    """Stored device information, including UUID provenance."""

    id: int | None
    device_id: str
    ip: str
    name: str
    model: str
    mac_address: str
    firmware_version: str
    schema_version: str
    last_seen: str | None
    setup_status: str
    ssh_permanent: bool
    setup_completed_at: str | None
    marge_account_uuid: str | None
    uuid_source: str
    stereo_capable: bool = False
    oct_provisioned: bool = False
    stereo_ineligible_reason: str | None = None
    stereo_pair_id: int | None = None
    stereo_role: str | None = None
    stereo_master: bool = False
    stereo_partner_name: str | None = None
    stereo_master_name: str | None = None
    stereo_pair_name: str | None = None


class DeviceListResponse(BaseModel):
    """Response containing all stored devices."""

    count: int
    devices: list[DeviceResponse]


@router.get("", response_model=DeviceListResponse)
async def get_devices(
    device_service: Annotated[DeviceService, Depends(get_device_service)],
    stereo_repo: Annotated[StereoPairRepository | None, Depends(get_stereo_pair_repo)],
    zone_repo: Annotated[ZoneRepository | None, Depends(get_zone_repo)],
):
    """
    Get all devices from database.

    Returns:
        List of devices with details
    """
    devices = await device_service.get_all_devices()
    names = {d.device_id: d.name for d in devices}
    try:
        pairs, zone_ids = await load_stereo_context(stereo_repo, zone_repo)
    except Exception:
        logger.warning("Stereo pair info unavailable for device list", exc_info=True)
        pairs, zone_ids = {}, set()

    return {
        "count": len(devices),
        "devices": [
            {**d.to_dict(), **stereo_fields(d, pairs, zone_ids, names)} for d in devices
        ],
    }


@router.delete(
    "",
    responses={403: {"description": "Dangerous operations are disabled"}},
)
async def delete_all_devices(
    device_service: Annotated[DeviceService, Depends(get_device_service)],
    cfg: Annotated[AppConfig, Depends(get_config)],
):
    """
    Delete all devices from database.

    **Testing/Development endpoint only.**
    Use for cleaning database before E2E tests or manual testing.

    **Protected**: Requires OCT_ALLOW_DANGEROUS_OPERATIONS=true

    Returns:
        Confirmation message

    Raises:
        HTTPException(403): If dangerous operations are disabled in production
    """
    try:
        await device_service.delete_all_devices(
            allow_dangerous_operations=cfg.allow_dangerous_operations
        )
        return {"message": "All devices deleted"}
    except PermissionError as e:
        raise HTTPException(status_code=403, detail=str(e)) from e


@router.delete("/{device_id}")
async def delete_by_device_id(
    device_id: str,
    device_service: Annotated[DeviceService, Depends(get_device_service)],
):
    """
    Delete device by id from database.

    Args:
        device_id: Device ID

    Returns:
        Confirmation message
    """
    await device_service.delete_by_device_id(device_id)
    return {"message": "Device successfully deleted"}


@router.get("/{device_id}", response_model=DeviceResponse)
async def get_device(
    device_id: str,
    device_service: Annotated[DeviceService, Depends(get_device_service)],
):
    """
    Get single device by device_id.

    Args:
        device_id: Device ID

    Returns:
        Device details

    Raises:
        DeviceNotFoundError: If device does not exist
    """
    device = await device_service.get_device_by_id(device_id)

    if not device:
        raise DeviceNotFoundError(device_id)

    return device.to_dict()


@router.get("/{device_id}/capabilities", response_model=DeviceCapabilitiesResponse)
async def get_device_capabilities_endpoint(
    device_id: str,
    device_service: Annotated[DeviceService, Depends(get_device_service)],
):
    """
    Get device capabilities for UI feature detection.

    Returns which features this specific device supports:
    - HDMI control (ST300 only)
    - Bass/balance controls
    - Available input sources
    - Zone/group support
    - All supported endpoints

    Args:
        device_id: Device ID

    Returns:
        Feature flags and capabilities for UI rendering

    Example Response:
        {
            "device_id": "AABBCC112233",
            "device_type": "SoundTouch 30 Series III",
            "is_soundbar": false,
            "features": {
                "hdmi_control": false,
                "bass_control": true,
                "bluetooth": true,
                ...
            },
            "sources": ["BLUETOOTH", "AUX", "INTERNET_RADIO"],
            "advanced": {...}
        }
    """
    return await _device_op(
        device_id,
        "query device capabilities",
        device_service.get_device_capabilities(device_id),
    )


class SetBassRequest(BaseModel):
    """Request body for setting a device's bass level."""

    level: StrictInt


@router.get("/{device_id}/settings/bass")
async def get_device_bass(
    device_id: str,
    device_service: Annotated[DeviceService, Depends(get_device_service)],
    state_manager: Annotated[DeviceStateManager, Depends(get_device_state_manager)],
):
    """Get the current bass state reported by a SoundTouch device."""
    bass = await _device_op(
        device_id,
        "get bass",
        device_service.get_device_bass(device_id),
        state_manager,
    )
    return {"actual": bass.actual, "target": bass.target}


@router.put(
    "/{device_id}/settings/bass",
    responses={422: {"description": "Invalid bass level"}},
)
async def set_device_bass(
    device_id: str,
    body: Annotated[SetBassRequest, Body()],
    device_service: Annotated[DeviceService, Depends(get_device_service)],
    state_manager: Annotated[DeviceStateManager, Depends(get_device_state_manager)],
):
    """Set the bass level supported by the selected SoundTouch device."""
    level = body.level

    async def validate_and_set_bass() -> None:
        try:
            await device_service.set_device_bass(device_id, level)
        except ValueError as e:
            raise HTTPException(status_code=422, detail=str(e)) from e

    await _device_op(
        device_id,
        "set bass",
        validate_and_set_bass(),
        state_manager,
    )

    return {
        "message": "Bass level updated successfully",
        "device_id": device_id,
        "level": level,
    }


class KeyPressResponse(BaseModel):
    """Key press answer; shuffle/repeat keys add the settings read back."""

    message: str
    device_id: str
    shuffle_setting: str | None = None
    repeat_setting: str | None = None


@router.post(
    "/{device_id}/key",
    response_model=KeyPressResponse,
    response_model_exclude_unset=True,  # other keys keep the two-field answer
)
async def press_key(
    device_id: str,
    key: str,
    device_service: Annotated[DeviceService, Depends(get_device_service)],
    state: str = "both",
):
    """
    Simulate a key press on a device.

    The answer means the speaker accepted the key, not that it acted: transport keys are
    no-ops on AUX, Bluetooth and in standby (GAP-42). The effect shows in the SSE
    ``now_playing`` events; shuffle/repeat keys add the settings read back.

    Args:
        device_id: Device ID
        key: Key name (e.g., "PRESET_1", "PRESET_2", "PRESET_3", ...)
        state: Key state ("press", "release", or "both"). Default: "both"

    Returns:
        Success message

    Raises:
        DeviceNotFoundError: If device does not exist
        HTTPException(400): If key or state is invalid
        HTTPException(500): If key press fails

    Example:
        POST /api/devices/AABBCC112233/key?key=PRESET_1&state=both
    """
    message = {"message": f"Key {key} accepted by the speaker", "device_id": device_id}
    if key not in SHUFFLE_REPEAT_KEYS:
        await _device_op(
            device_id, "press key", device_service.press_key(device_id, key, state)
        )
        return message
    # Shuffle/repeat always press "both"; the answer is read back (speaker is the truth)
    await _device_op(
        device_id, "press key", device_service.press_key(device_id, key, "both")
    )
    info = await _device_op(
        device_id, "read back settings", device_service.get_now_playing(device_id)
    )
    return {
        **message,
        "shuffle_setting": info.shuffle_setting,
        "repeat_setting": info.repeat_setting,
    }


@router.put(
    "/{device_id}/name",
    responses={
        422: {"description": "Invalid name"},
        502: {"description": "Could not rename device"},
        503: {"description": "The device is unreachable or rejected the new name"},
    },
)
async def rename_device(
    device_id: str,
    body: Annotated[dict, Body()],
    device_service: Annotated[DeviceService, Depends(get_device_service)],
):
    """
    Rename a SoundTouch device.

    Uses the device REST API (POST /name), like the Bose app.
    Updates the local database after successful rename.

    Args:
        device_id: Device ID (MAC address)
        body: {"name": "New Name"} — 1-30 characters

    Returns:
        Updated device info with previous name

    Raises:
        DeviceNotFoundError: If device does not exist
        HTTPException(422): If name validation fails
        DeviceConnectionError: If the device is unreachable (503, nothing changed)
    """
    name = body.get("name", "").strip()

    if not name:
        raise HTTPException(status_code=422, detail="Device name must not be empty")
    if len(name) > 30:
        raise HTTPException(
            status_code=422, detail="Device name must be 30 characters or fewer"
        )
    if any(ord(c) < 32 or ord(c) == 127 for c in name):
        raise HTTPException(
            status_code=422, detail="Device name must not contain control characters"
        )

    device = await device_service.get_device_by_id(device_id)
    if not device:
        raise DeviceNotFoundError(device_id)

    previous_name = device.name

    # Same call as the Bose app (POST /name). There is deliberately no SSH fallback: editing the device
    # configuration over SSH risks a broken file and a name that the device does not report back.
    try:
        async with device_service._device_client(device_id) as client:
            await client.set_name(name)
    except DeviceConnectionError:
        raise
    except Exception as e:
        logger.exception("Rename of device %r failed", device.device_id)
        raise HTTPException(status_code=502, detail="Could not rename device") from e
    logger.info(
        "Device %r renamed via REST API: %r -> %r",
        device.device_id,
        previous_name,
        name,
    )

    # Update local DB
    device.name = name
    await device_service.repository.upsert(device)

    logger.info(
        "Device %r renamed: %r -> %r", device.device_id, previous_name, device.name
    )

    return {
        "device_id": device_id,
        "name": name,
        "previous_name": previous_name,
    }


def _apply_icy_metadata(
    result: dict[str, object],
    icy: IcyMetadata,
    artist: str | None,
    track: str | None,
) -> None:
    """Apply ICY metadata fields to the result dict when missing."""
    if not artist and icy.artist:
        result["artist"] = icy.artist
    if not track and icy.track:
        result["track"] = icy.track
    if not result["artwork_url"] and icy.station_logo_url:
        result["artwork_url"] = icy.station_logo_url


async def _enrich_from_icy(
    result: dict[str, object],
    stream_url: str,
    station_name: str | None,
    artist: str | None,
    track: str | None,
) -> None:
    """Enrich result dict with ICY metadata (cached or probed)."""
    cached = _metadata_cache.get(stream_url)
    if cached is MISSING:
        try:
            icy = await probe_stream(stream_url, station_name=station_name)
            _metadata_cache.put(stream_url, icy)
            if icy:
                _apply_icy_metadata(result, icy, artist, track)
        except Exception:
            logger.debug(
                "[NowPlaying] ICY probe failed for %s", stream_url, exc_info=True
            )
    elif cached is not None and not isinstance(cached, _Missing):
        _apply_icy_metadata(result, cached, artist, track)


async def _enrich_from_presets(
    result: dict[str, object],
    info: NowPlayingInfo,
    device_id: str,
    preset_service: PresetService,
) -> Preset | None:
    """Enrich artwork and the preset slot from presets. Returns matched preset or None."""
    if info.source == "STORED_MUSIC":
        return await match_stored_music_preset(result, info, device_id, preset_service)
    match = await match_content_item_preset(info, device_id, preset_service)
    if match:
        result["preset_number"] = match.preset_number
        if not result["artwork_url"] and match.station_favicon:
            result["artwork_url"] = match.station_favicon
        return match
    # Fallback without a ContentItem match: artwork by station name, no slot
    if info.source not in RADIO_SOURCES:
        return None
    if not info.station_name:
        return None
    return await _match_preset_by_station_name(
        result, info.station_name, device_id, preset_service
    )


async def _match_preset_by_station_name(
    result: dict[str, object],
    station_name: str,
    device_id: str,
    preset_service: PresetService,
) -> Preset | None:
    """Find a preset by station name and fill missing artwork from its favicon."""
    try:
        presets = await preset_service.get_all_presets(device_id)
        station_lower = station_name.casefold()
        best_preset = None
        for preset in presets:
            if preset.station_name and preset.station_name.casefold() == station_lower:
                if best_preset is None:
                    best_preset = preset
                if not result["artwork_url"] and preset.station_favicon:
                    result["artwork_url"] = preset.station_favicon
                    best_preset = preset
                    logger.debug(
                        "[NowPlaying] Enriched artwork from preset DB: %s",
                        preset.station_favicon,
                    )
                    break  # Found a preset with favicon — done
        return best_preset
    except Exception:
        logger.debug(
            "[NowPlaying] Preset lookup failed for %s", device_id, exc_info=True
        )
    return None


_OFFLINE_FALLBACK_INFO = NowPlayingInfo(source="", state="STOP_STATE")


def _now_playing_to_dict(info: NowPlayingInfo, *, online: bool) -> dict[str, object]:
    """Serialize NowPlayingInfo to the API response shape (`online` added for #319)."""
    return {
        "source": info.source,
        "state": info.state,
        "station_name": info.station_name,
        "artist": info.artist,
        "track": info.track,
        "album": info.album,
        "artwork_url": info.artwork_url,
        "online": online,
        "dlna": info.is_dlna,
        "preset_number": None,
        "location": info.dlna_location,
        "shuffle_setting": info.shuffle_setting,
        "repeat_setting": info.repeat_setting,
        "skip_enabled": info.skip_enabled,
        "skip_previous_enabled": info.skip_previous_enabled,
    }


def _sync_enriched_state(
    state_manager: DeviceStateManager,
    device_id: str,
    info: NowPlayingInfo,
    result: dict[str, object],
) -> None:
    """Write enriched artist/track/artwork back to the state cache.

    Keeps SSE snapshots (which read from the cache) in sync with what
    _enrich_from_presets/_enrich_from_icy just added to *result*.
    """
    enriched_info = replace(
        info,
        artist=str(result["artist"]) if result.get("artist") else info.artist,
        track=str(result["track"]) if result.get("track") else info.track,
        artwork_url=(
            str(result["artwork_url"])
            if result.get("artwork_url")
            else info.artwork_url
        ),
    )
    if enriched_info.artist != info.artist or enriched_info.track != info.track:
        state_manager.update_now_playing(device_id, enriched_info)
        logger.debug(
            "[NowPlaying] Wrote enriched data back to state cache for %s", device_id
        )


class NowPlayingResponse(BaseModel):
    """Current playback status (`online` False = last known state)."""

    source: str
    state: str
    station_name: str | None
    artist: str | None
    track: str | None
    album: str | None
    artwork_url: str | None
    online: bool
    dlna: bool
    preset_number: int | None
    location: str | None = Field(
        default=None,
        description="Location of a playing DLNA item; null for other sources.",
    )
    shuffle_setting: str | None
    repeat_setting: str | None
    skip_enabled: bool
    skip_previous_enabled: bool


def _usable_cached_now_playing(cached: DeviceState | None) -> NowPlayingInfo | None:
    """Now-playing entry of the state cache, unless the connection failed."""
    if cached and cached.connection_state != ConnectionState.FAILED:
        return cached.now_playing
    return None


def _drop_non_image_artwork(result: dict[str, object]) -> None:
    """Filter out non-image artwork URLs (e.g. station homepages)."""
    artwork_url = result["artwork_url"]
    if isinstance(artwork_url, str) and not _is_image_url(artwork_url):
        logger.debug(
            "[NowPlaying] Filtered non-image artwork_url: %s", result["artwork_url"]
        )
        result["artwork_url"] = None


async def _enrich_radio_from_icy(
    result: dict[str, object], info: NowPlayingInfo, matched_preset: Preset | None
) -> None:
    """Fill missing artist/track/artwork of a matched radio preset from ICY."""
    if not (
        matched_preset
        and info.source in RADIO_SOURCES
        and (not info.artist or not info.track or not result["artwork_url"])
    ):
        return
    stream_url = await resolve_tunein_location(matched_preset.stream_location)
    if stream_url:
        await _enrich_from_icy(
            result, stream_url, info.station_name, info.artist, info.track
        )


@router.get("/{device_id}/now-playing", response_model=NowPlayingResponse)
async def get_now_playing(
    device_id: str,
    device_service: Annotated[DeviceService, Depends(get_device_service)],
    preset_service: Annotated[PresetService, Depends(get_preset_service)],
    state_manager: Annotated[DeviceStateManager, Depends(get_device_state_manager)],
) -> dict[str, object]:
    """Get current playback status for a device.

    Answers from the websocket-fed state cache (nowPlaying events carry
    shuffle/repeat and the skip markers too); the speaker is read only when
    there is no state yet or the device was marked offline.
    """
    cached = state_manager.get_state(device_id)
    info = _usable_cached_now_playing(cached)
    if info is None:
        try:
            info = await _device_op(
                device_id,
                "get playback status",
                device_service.get_now_playing(device_id),
                state_manager=state_manager,
            )
        except DeviceConnectionError:
            # Offline devices are expected, not exceptional: return the last
            # known state (if any) instead of a 503 that just spams the
            # poller's browser console every cycle (#319).
            fallback = (
                cached.now_playing
                if cached and cached.now_playing
                else _OFFLINE_FALLBACK_INFO
            )
            return _now_playing_to_dict(fallback, online=False)
        state_manager.update_now_playing(device_id, info)
        state_manager.update_connection(device_id, ConnectionState.CONNECTED)
    result = _now_playing_to_dict(info, online=True)
    _drop_non_image_artwork(result)

    # Enrich from preset DB and ICY metadata for radio sources
    matched_preset = await _enrich_from_presets(result, info, device_id, preset_service)
    await _enrich_radio_from_icy(result, info, matched_preset)

    _sync_enriched_state(state_manager, device_id, info, result)

    logger.debug(
        "[NowPlaying] device=%s source=%s state=%s track=%r artist=%r art=%r station=%r",
        device_id,
        info.source,
        info.state,
        result.get("track", info.track),
        result.get("artist", info.artist),
        result["artwork_url"],
        info.station_name,
    )
    return result


@router.get("/{device_id}/volume")
async def get_volume(
    device_id: str,
    device_service: Annotated[DeviceService, Depends(get_device_service)],
    state_manager: Annotated[DeviceStateManager, Depends(get_device_state_manager)],
):
    """Get current volume state for a device."""
    cfg = get_config()
    cached = state_manager.get_state(device_id)
    if cached and cached.volume and cached.is_fresh(cfg.state_cache_max_age):
        vol = cached.volume
    else:
        vol = await _device_op(
            device_id,
            "get volume",
            device_service.get_volume(device_id),
            state_manager=state_manager,
        )
    return {"actual": vol.actual, "target": vol.target, "muted": vol.muted}


@router.put("/{device_id}/volume")
async def set_volume(
    device_id: str,
    level: Annotated[int, Body(embed=True, ge=0, le=100)],
    device_service: Annotated[DeviceService, Depends(get_device_service)],
):
    """Set volume level (0-100)."""
    vol = await _device_op(
        device_id,
        "set volume",
        device_service.set_volume(device_id, level),
    )
    return {"actual": vol.actual, "target": vol.target, "muted": vol.muted}


@router.put("/{device_id}/mute")
async def set_mute(
    device_id: str,
    muted: Annotated[bool, Body(embed=True)],
    device_service: Annotated[DeviceService, Depends(get_device_service)],
):
    """Set mute state."""
    vol = await _device_op(
        device_id,
        "set mute",
        device_service.set_mute(device_id, muted),
    )
    return {"actual": vol.actual, "target": vol.target, "muted": vol.muted}


@router.put(
    "/{device_id}/source",
    responses={
        404: {"description": "Device not found"},
        503: {"description": "Device unreachable"},
    },
)
async def select_source(
    device_id: str,
    source: Annotated[Literal["BLUETOOTH", "AUX", "AIRPLAY"], Body(embed=True)],
    device_service: Annotated[DeviceService, Depends(get_device_service)],
):
    """Switch the device to an input source (Bluetooth, AUX or AirPlay)."""
    await _device_op(
        device_id,
        "select source",
        device_service.select_source(device_id, source),
    )
    return {"source": source, "device_id": device_id}


@router.post(
    "/{device_id}/reboot",
    responses={
        **SHARED_RESPONSES,
        404: {"description": "Device not found"},
        503: {"description": "Device unreachable"},
    },
)
async def reboot_device(
    device_id: str,
    device_service: Annotated[DeviceService, Depends(get_device_service)],
    state_manager: Annotated[DeviceStateManager, Depends(get_device_state_manager)],
    speaker_lock: SpeakerLockDep,
):
    """Reboot a device."""
    async with speaker_lock.shared(device_id=device_id) as hold:
        await _device_op(
            device_id,
            "reboot device",
            device_service.reboot_device(device_id),
            state_manager=state_manager,
        )
        hold.restarting()
    return {"message": "Reboot command sent", "device_id": device_id}


class RadioPlayRequest(BaseModel):
    """A TuneIn, RadioBrowser or stream-URL station to play now."""

    kind: Literal["radio"]
    name: str = Field(min_length=1)
    stream_url: str = Field(min_length=1, pattern=r"^https?://")
    logo_url: str | None = None


class DlnaPlayRequest(BaseModel):
    """A DLNA folder or track of a server registered on the speaker."""

    kind: Literal["dlna"]
    server_id: str = Field(min_length=1)
    object_id: str = Field(min_length=1)
    is_container: bool
    name: str = Field(min_length=1)


PlayRequest = Annotated[RadioPlayRequest | DlnaPlayRequest, Field(discriminator="kind")]


class PlayResponse(BaseModel):
    """The ContentItem sent to the speaker's /select."""

    device_id: str
    source: str
    location: str
    name: str


_PLAY_RESPONSES: dict[int | str, dict[str, object]] = {
    404: {"description": "Device or media server not found"},
    502: {
        "description": "The speaker could not play the item (play_failed); "
        "its margeURL does not point at this OCT (speaker_not_set_up)"
    },
    503: {"description": "Device unreachable"},
}


def _play_response(device_id: str, item: ContentItem) -> PlayResponse:
    return PlayResponse(
        device_id=device_id, source=item.source, location=item.location, name=item.name
    )


@router.post(
    "/{device_id}/play",
    status_code=202,
    responses=_PLAY_RESPONSES,
)
async def play_item(
    device_id: str, body: Annotated[PlayRequest, Body()], play: PlayServiceDep
) -> PlayResponse:
    """Play a station, stream or DLNA folder/track now without changing a preset."""
    if isinstance(body, RadioPlayRequest):
        item = await play.play_radio(
            device_id, body.name, body.stream_url, body.logo_url
        )
    else:
        item = await play.play_dlna(
            device_id, body.server_id, body.object_id, body.is_container, body.name
        )
    return _play_response(device_id, item)


@router.post(
    "/{device_id}/play-recent",
    status_code=202,
    responses={
        **_PLAY_RESPONSES,
        404: {"description": "Device not found or no playable recent item"},
    },
)
async def play_recent(device_id: str, play: PlayServiceDep) -> PlayResponse:
    """Play the newest playable item of OCT's recents for this device."""
    return _play_response(device_id, await play.play_recent(device_id))


@router.post(
    "/{device_id}/recents/{recent_id}/play",
    status_code=202,
    responses={
        **_PLAY_RESPONSES,
        404: {
            "description": "Device not found, or the recent item is gone or unplayable"
        },
    },
)
async def play_recent_item(
    device_id: str, recent_id: int, play: PlayServiceDep
) -> PlayResponse:
    """Play one item of OCT's recents for this device (the "Recently played" list)."""
    return _play_response(device_id, await play.play_recent(device_id, recent_id))


class RecentResponse(BaseModel):
    """One item of OCT's recents for a device (GAP-16)."""

    id: int
    name: str
    source: str
    image_url: str | None
    played_at: datetime
    playable: bool = Field(
        description="OCT can play it again: radio through its station descriptor, "
        "DLNA with its media server account"
    )
    stream_url: str | None = Field(
        description="Stream URL of a radio item played through OCT; saves it as preset"
    )
    tunein_id: str | None = Field(
        description="TuneIn station id of a radio item played through OCT"
    )


def _recent_response(recent: RecentPlay, recent_id: int) -> RecentResponse:
    orion = orion_station(recent.location) if recent.source == RADIO_SOURCE else {}
    return RecentResponse(
        id=recent_id,
        name=recent.name,
        source=recent.source,
        image_url=recent.image_url or orion.get("imageUrl") or None,
        played_at=recent.played_at,
        playable=replayable(recent),
        stream_url=orion.get("streamUrl") or None,
        tunein_id=orion.get("tuneinId") or None,
    )


@router.get("/{device_id}/recents")
async def get_recents(
    device_id: str, recents: RecentsServiceDep
) -> list[RecentResponse]:
    """OCT's recents of this device, newest first (at most 50, like the speaker keeps)."""
    rows = await recents.get_recents(device_id)
    return [_recent_response(r, r.id) for r in rows if r.id is not None]


# --- Sleep timer (Milestone 11; the SoundTouch 10 has none, pkg-11 section 9) ------------


_SERVER_TIME = "OCT's clock at the answer; the browser's clock may differ"


class SleepTimerRequest(BaseModel):
    minutes: StrictInt = Field(ge=1, le=240, description="Minutes until standby")


class SleepTimerResponse(BaseModel):
    """A running timer, or ``ends_at`` null when there is none."""

    device_id: str
    server_time: datetime = Field(description=_SERVER_TIME)
    ends_at: datetime | None = None
    fading: bool = False
    devices: list[str] = Field(
        default_factory=list, description="The speaker, then the members of its zone"
    )


def _timer_response(device_id: str, timer: SleepTimer | None) -> SleepTimerResponse:
    if timer is None:
        return SleepTimerResponse(device_id=device_id, server_time=datetime.now(UTC))
    return SleepTimerResponse(
        device_id=device_id,
        server_time=datetime.now(UTC),
        ends_at=timer.ends_at,
        fading=timer.fading,
        devices=timer.devices,
    )


SleepTimers = Annotated[SleepTimerService, Depends(get_sleep_timer_service)]


@router.put(
    "/{device_id}/sleep-timer",
    responses={404: {"description": "Device not found"}},
)
async def set_sleep_timer(
    device_id: str, body: SleepTimerRequest, timers: SleepTimers
) -> SleepTimerResponse:
    """Put the speaker (a zone master: the whole zone) into standby after *minutes*.

    The last minute fades the volume down; after standby the volume is set back. A new
    timer replaces a running one. A running timer survives an OCT restart.
    """
    try:
        timer = await timers.start(device_id, body.minutes)
    except LookupError as exc:
        raise DeviceNotFoundError(device_id) from exc
    return _timer_response(device_id, timer)


@router.get("/{device_id}/sleep-timer")
async def get_sleep_timer(device_id: str, timers: SleepTimers) -> SleepTimerResponse:
    """The running timer of the speaker, if any."""
    return _timer_response(device_id, timers.get(device_id))


@router.delete("/{device_id}/sleep-timer", status_code=204)
async def cancel_sleep_timer(device_id: str, timers: SleepTimers) -> None:
    """Cancel the speaker's timer; a fade in progress gets its volume back."""
    await timers.cancel(device_id)


class WakeTimerRequest(BaseModel):
    seconds: StrictInt = Field(
        ge=60, le=86400, description="Seconds from now until the speaker is switched on"
    )


class WakeTimerResponse(BaseModel):
    """A running wake timer, or ``wakes_at`` null when there is none."""

    device_id: str
    server_time: datetime = Field(description=_SERVER_TIME)
    wakes_at: datetime | None = None


WakeTimers = Annotated[WakeTimerService, Depends(get_wake_timer_service)]


def _wake_response(device_id: str, timer: WakeTimer | None) -> WakeTimerResponse:
    return WakeTimerResponse(
        device_id=device_id,
        server_time=datetime.now(UTC),
        wakes_at=timer.wakes_at if timer else None,
    )


@router.put(
    "/{device_id}/wake-timer",
    responses={404: {"description": "Device not found"}},
)
async def set_wake_timer(
    device_id: str, body: WakeTimerRequest, timers: WakeTimers
) -> WakeTimerResponse:
    """Switch the speaker on once after *seconds* (POWER only if it is in standby).

    The standby volume is kept. A new timer replaces a running one. A running timer survives
    an OCT restart; a time that passed while OCT was down is dropped.
    """
    try:
        timer = await timers.start(device_id, body.seconds)
    except LookupError as exc:
        raise DeviceNotFoundError(device_id) from exc
    return _wake_response(device_id, timer)


@router.get("/{device_id}/wake-timer")
async def get_wake_timer(device_id: str, timers: WakeTimers) -> WakeTimerResponse:
    """The running wake timer of the speaker, if any."""
    return _wake_response(device_id, timers.get(device_id))


@router.delete("/{device_id}/wake-timer", status_code=204)
async def cancel_wake_timer(device_id: str, timers: WakeTimers) -> None:
    """Cancel the speaker's wake timer."""
    await timers.cancel(device_id)
