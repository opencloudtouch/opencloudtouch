"""FastAPI routes for station descriptors.

These endpoints serve SoundTouch preset URLs. When a physical preset button
is pressed on a SoundTouch device, it fetches the descriptor from this endpoint
to determine which stream to play.
"""

import logging

from typing import Annotated
from fastapi import APIRouter, Depends, HTTPException
from fastapi import Path as FastAPIPath
from fastapi.responses import JSONResponse

from opencloudtouch.core.dependencies import get_preset_service
from opencloudtouch.core.exceptions import CodedApiError
from opencloudtouch.core.logging import clip_for_log
from opencloudtouch.presets.api.descriptor_service import StationDescriptorService
from opencloudtouch.presets.service import PresetService

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/stations/preset", tags=["stations"])


def get_descriptor_service(
    preset_service: Annotated[PresetService, Depends(get_preset_service)],
) -> StationDescriptorService:
    """Dependency: Get StationDescriptorService instance."""
    return StationDescriptorService(preset_service)


@router.get(
    "/{device_id}/{preset_number}.json",
    responses={
        404: {"description": "Preset not configured for this device"},
        500: {"description": "Failed to get station descriptor"},
    },
)
async def get_station_descriptor(
    device_id: Annotated[str, FastAPIPath(description="Device identifier")],
    preset_number: Annotated[
        int, FastAPIPath(ge=1, le=6, description="Preset number (1-6)")
    ],
    descriptor_service: Annotated[
        StationDescriptorService, Depends(get_descriptor_service)
    ],
):
    """
    Get station descriptor for a device preset.

    This endpoint is called by SoundTouch devices when a preset button is pressed.
    It returns the stream URL and metadata for playback.

    Response format:
    ```json
    {
        "stationName": "Station Name",
        "streamUrl": "http://stream.url/path",
        "homepage": "https://station.homepage",
        "favicon": "https://station.favicon/icon.png",
        "uuid": "radiobrowser-uuid"
    }
    ```
    """
    try:
        descriptor = await descriptor_service.get_descriptor(device_id, preset_number)

        if not descriptor:
            logger.warning(
                f"Station descriptor not found for device {clip_for_log(device_id, 64)}, "
                f"preset {preset_number}"
            )
            raise HTTPException(
                status_code=404,
                detail=f"Preset {preset_number} not configured for device {device_id}",
            )

        logger.debug(
            f"Serving descriptor for {clip_for_log(device_id, 64)} preset {preset_number}: "
            f"{descriptor['stationName']}"
        )

        return JSONResponse(content=descriptor)

    except (HTTPException, CodedApiError):
        raise
    except Exception:
        logger.exception(
            f"Error getting descriptor for {clip_for_log(device_id, 64)} preset {preset_number}"
        )
        raise HTTPException(status_code=500, detail="Failed to get station descriptor")
