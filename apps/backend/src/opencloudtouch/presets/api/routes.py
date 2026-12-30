"""FastAPI routes for preset management."""

import logging
from typing import Annotated, List, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from fastapi import Path as FastAPIPath
from pydantic import BaseModel, Field

from opencloudtouch.core.dependencies import (
    RecentsServiceDep,
    SpeakerLockDep,
    get_preset_service,
)
from opencloudtouch.core.exceptions import (
    CodedApiError,
    DeviceConnectionError,
    DeviceNotFoundError,
)
from opencloudtouch.core.logging import clip_for_log
from opencloudtouch.core.speaker_lock import SHARED_RESPONSES
from opencloudtouch.presets.models import SourceTab
from opencloudtouch.presets.service import PresetService

logger = logging.getLogger(__name__)

_DEVICE_ID_DESC = "Device identifier"
_PRESET_NUMBER_DESC = "Preset number (1-6)"

router = APIRouter(prefix="/api/presets", tags=["presets"])


# Pydantic models for API requests/responses
class PresetSetRequest(BaseModel):
    """Request model for setting a preset."""

    device_id: str = Field(..., description=_DEVICE_ID_DESC)
    preset_number: int = Field(..., ge=1, le=6, description=_PRESET_NUMBER_DESC)
    station_uuid: str = Field(..., description="RadioBrowser station UUID")
    station_name: str = Field(..., description="Station name")
    station_url: str = Field(..., description="Stream URL")
    station_homepage: Optional[str] = Field(None, description="Station homepage URL")
    station_favicon: Optional[str] = Field(None, description="Station favicon URL")
    source_tab: SourceTab | None = Field(
        None, description="Preset dialog tab the station was picked in"
    )


class PresetDlnaRequest(BaseModel):
    """Request model for saving a DLNA folder/track as a native preset."""

    device_id: str
    preset_number: int = Field(..., ge=1, le=6, description=_PRESET_NUMBER_DESC)
    server_id: str
    parent_id: str = "0"
    object_id: str
    confirm: bool = Field(False, description="Save a folder without audio first")
    index: int | None = Field(
        None, ge=0, description="0-based position in OCT's browse of the parent (hint)"
    )
    artwork_url: str | None = Field(
        None, description="album_art_url from OCT's browse; skips the path lookup"
    )
    artist: str | None = Field(
        None, max_length=500, description="Artist of the item from OCT's browse"
    )


class PresetResponse(BaseModel):
    """Response model for a preset."""

    id: int
    device_id: str
    preset_number: int
    station_uuid: str
    station_name: str
    station_url: str
    station_homepage: Optional[str] = None
    station_favicon: Optional[str] = None
    source: Optional[str] = None
    source_account: Optional[str] = None
    station_artist: Optional[str] = None
    source_tab: SourceTab = Field(
        description="Preset dialog tab; unmarked presets: dlna for DLNA, else stream"
    )
    dlna: bool = False
    created_at: str
    updated_at: str


class PresetDlnaFromRecentRequest(BaseModel):
    """Request model for saving a media library recent as a native preset."""

    device_id: str
    preset_number: int = Field(..., ge=1, le=6, description=_PRESET_NUMBER_DESC)
    recent_id: int = Field(..., description="id of the entry in the device's recents")
    confirm: bool = Field(False, description="Save a folder without audio first")


class MessageResponse(BaseModel):
    """Generic message response."""

    message: str


class PresetSyncResponse(MessageResponse):
    """Result of a sync from the speaker."""

    kept_stored_presets: bool = Field(
        False,
        description="True when the speaker uses another Marge server and OCT kept its stored presets",
    )


@router.post(
    "/set",
    response_model=PresetResponse,
    status_code=201,
    responses={
        **SHARED_RESPONSES,
        400: {"description": "Invalid preset data"},
        404: {"description": "Device not found"},
        500: {"description": "Failed to set preset"},
    },
)
async def set_preset(
    request: PresetSetRequest,
    preset_service: Annotated[PresetService, Depends(get_preset_service)],
    speaker_lock: SpeakerLockDep,
):
    """
    Set a preset for a device.

    Creates or updates a preset mapping. When the physical preset button
    is pressed on the SoundTouch device, it will load the configured station.
    """
    try:
        async with speaker_lock.shared(device_id=request.device_id):
            saved_preset = await preset_service.set_preset(
                device_id=request.device_id,
                preset_number=request.preset_number,
                station_uuid=request.station_uuid,
                station_name=request.station_name,
                station_url=request.station_url,
                station_homepage=request.station_homepage,
                station_favicon=request.station_favicon,
                source_tab=request.source_tab,
            )

        return PresetResponse(**saved_preset.to_dict(), dlna=saved_preset.is_dlna)

    except (CodedApiError, DeviceConnectionError):
        raise
    except DeviceNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))  # NOSONAR
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception:
        logger.exception("Error setting preset")
        raise HTTPException(status_code=500, detail="Failed to set preset")


@router.post(
    "/dlna",
    response_model=PresetResponse,
    status_code=201,
    responses={
        409: {
            "description": "dlna_folder_no_audio_first (unless confirm) or restore_already_running"
        }
    },
)
async def set_dlna_preset(
    request: PresetDlnaRequest,
    preset_service: Annotated[PresetService, Depends(get_preset_service)],
    speaker_lock: SpeakerLockDep,
):
    """Save a DLNA folder/track as a native preset (409 unless confirmed)."""
    async with speaker_lock.shared(device_id=request.device_id):
        preset = await preset_service.set_dlna_preset(
            request.device_id,
            request.preset_number,
            request.server_id,
            request.parent_id,
            request.object_id,
            request.confirm,
            index=request.index,
            artwork_url=request.artwork_url,
            artist=request.artist,
        )
    return PresetResponse(**preset.to_dict(), dlna=preset.is_dlna)


@router.post(
    "/dlna/from-recent",
    response_model=PresetResponse,
    status_code=201,
    responses={
        404: {
            "description": "Device not found, recent_not_saveable, "
            "dlna_server_not_found or dlna_object_not_found"
        },
        409: {
            "description": "dlna_folder_no_audio_first (unless confirm) or "
            "restore_already_running"
        },
        502: {"description": "Speaker or media server error"},
        504: {"description": "Media server or speaker browse timed out"},
    },
)
async def set_dlna_preset_from_recent(
    request: PresetDlnaFromRecentRequest,
    preset_service: Annotated[PresetService, Depends(get_preset_service)],
    recents: RecentsServiceDep,
    speaker_lock: SpeakerLockDep,
):
    """Save a media library entry of the device's recents as a native preset."""
    recent = next(
        (
            r
            for r in await recents.get_recents(request.device_id)
            if r.id == request.recent_id and r.device_id == request.device_id
        ),
        None,
    )
    async with speaker_lock.shared(device_id=request.device_id):
        preset = await preset_service.set_dlna_preset_from_recent(
            request.device_id, request.preset_number, recent, request.confirm
        )
    return PresetResponse(**preset.to_dict(), dlna=preset.is_dlna)


@router.get(
    "/{device_id}",
    response_model=List[PresetResponse],
    responses={500: {"description": "Failed to get presets"}},
)
async def get_device_presets(
    background_tasks: BackgroundTasks,
    device_id: Annotated[str, FastAPIPath(description=_DEVICE_ID_DESC)],
    preset_service: Annotated[PresetService, Depends(get_preset_service)],
):
    """
    Get all presets for a device.

    Answers at once from the OCT database; empty slots are not included. After
    the response OCT reads the speaker's presets and, if they differ, pushes the
    new list as SSE event ``presets`` on /api/events/device-stream.
    """
    try:
        presets = await preset_service.get_all_presets(device_id)
        background_tasks.add_task(
            preset_service.refresh_from_device, device_id, presets
        )

        logger.debug("Retrieved %d presets for device %s", len(presets), device_id)

        return [PresetResponse(**p.to_dict(), dlna=p.is_dlna) for p in presets]

    except Exception:
        logger.exception("Error getting presets for device %s", device_id)
        raise HTTPException(status_code=500, detail="Failed to get presets")


@router.get(
    "/{device_id}/{preset_number}",
    response_model=PresetResponse,
    responses={
        404: {"description": "Preset not found"},
        500: {"description": "Failed to get preset"},
    },
)
async def get_preset(
    device_id: Annotated[str, FastAPIPath(description=_DEVICE_ID_DESC)],
    preset_number: Annotated[
        int, FastAPIPath(ge=1, le=6, description=_PRESET_NUMBER_DESC)
    ],
    preset_service: Annotated[PresetService, Depends(get_preset_service)],
):
    """
    Get a specific preset.

    Returns the preset configuration for the specified device and preset number.
    """
    try:
        preset = await preset_service.get_preset(device_id, preset_number)

        if not preset:
            raise HTTPException(
                status_code=404,
                detail=f"Preset {preset_number} not found for device {device_id}",
            )

        logger.debug(
            "Retrieved preset %d for device %s: %s",
            preset_number,
            clip_for_log(device_id, 64),
            preset.station_name,
        )

        return PresetResponse(**preset.to_dict(), dlna=preset.is_dlna)

    except HTTPException:
        raise
    except Exception:
        logger.exception(
            "Error getting preset %d for device %s",
            preset_number,
            clip_for_log(device_id, 64),
        )
        raise HTTPException(status_code=500, detail="Failed to get preset")


@router.delete(
    "/{device_id}/{preset_number}",
    response_model=MessageResponse,
    responses={
        **SHARED_RESPONSES,
        404: {"description": "Preset not found"},
        500: {"description": "Failed to clear preset"},
    },
)
async def clear_preset(
    device_id: Annotated[str, FastAPIPath(description=_DEVICE_ID_DESC)],
    preset_number: Annotated[
        int, FastAPIPath(ge=1, le=6, description=_PRESET_NUMBER_DESC)
    ],
    preset_service: Annotated[PresetService, Depends(get_preset_service)],
    speaker_lock: SpeakerLockDep,
):
    """
    Clear a specific preset.

    Removes the preset configuration. The physical preset button will no
    longer trigger playback until a new station is assigned.
    """
    try:
        async with speaker_lock.shared(device_id=device_id):
            deleted = await preset_service.clear_preset(device_id, preset_number)

        if not deleted:
            raise HTTPException(
                status_code=404,
                detail=f"Preset {preset_number} not found for device {device_id}",
            )

        return MessageResponse(
            message=f"Preset {preset_number} cleared for device {device_id}"
        )

    except (HTTPException, CodedApiError, DeviceConnectionError):
        raise
    except Exception:
        logger.exception(
            "Error clearing preset %d for device %s",
            preset_number,
            clip_for_log(device_id, 64),
        )
        raise HTTPException(status_code=500, detail="Failed to clear preset")


@router.delete(
    "/{device_id}",
    response_model=MessageResponse,
    responses={**SHARED_RESPONSES, 500: {"description": "Failed to clear presets"}},
)
async def clear_all_presets(
    device_id: Annotated[str, FastAPIPath(description=_DEVICE_ID_DESC)],
    preset_service: Annotated[PresetService, Depends(get_preset_service)],
    speaker_lock: SpeakerLockDep,
):
    """
    Clear all presets for a device.

    Removes all preset configurations for the specified device.
    """
    try:
        async with speaker_lock.shared(device_id=device_id):
            count = await preset_service.clear_all_presets(device_id)

        return MessageResponse(
            message=f"Cleared {count} presets for device {device_id}"
        )

    except (CodedApiError, DeviceConnectionError):
        raise
    except Exception:
        logger.exception("Error clearing all presets for device %s", device_id)
        raise HTTPException(status_code=500, detail="Failed to clear presets")


@router.post(
    "/{device_id}/sync",
    response_model=PresetSyncResponse,
    responses={
        **SHARED_RESPONSES,
        404: {"description": "Device not found"},
        502: {"description": "Failed to sync presets from device"},
    },
)
async def sync_presets_from_device(
    device_id: Annotated[str, FastAPIPath(description=_DEVICE_ID_DESC)],
    preset_service: Annotated[PresetService, Depends(get_preset_service)],
    speaker_lock: SpeakerLockDep,
):
    """
    Sync presets from device to OCT database.

    Fetches presets from the physical device and imports them into OCT.
    Only a speaker that uses this OCT as its Marge server is imported; for any
    other speaker the stored presets stay unchanged, 0 presets are synced and
    ``kept_stored_presets`` is true.

    Returns:
        Message with sync count and whether the stored presets were kept

    Raises:
        404: Device not found
        502: Device unreachable
        500: Internal error
    """
    try:
        async with speaker_lock.shared(device_id=device_id):
            count = await preset_service.sync_presets_from_device(device_id)

        return PresetSyncResponse(
            message=f"Synced {count or 0} presets from device {device_id}",
            kept_stored_presets=count is None,
        )

    except (CodedApiError, DeviceConnectionError):
        raise
    except ValueError as e:
        logger.exception("Device %s not found", device_id)
        raise HTTPException(status_code=404, detail=str(e))
    except Exception:
        logger.exception("Error syncing presets from device %s", device_id)
        raise HTTPException(
            status_code=502, detail="Failed to sync presets from device"
        )
