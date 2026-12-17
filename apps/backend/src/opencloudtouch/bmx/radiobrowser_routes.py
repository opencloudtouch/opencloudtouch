"""BMX RadioBrowser playback routes.

Resolves RadioBrowser station UUIDs to stream URLs in the BMX format
expected by SoundTouch devices. This enables RadioBrowser stations
to be used as device presets.

Endpoint:
    GET /bmx/radiobrowser/v1/playback/station/{uuid}
"""

import logging

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse

from opencloudtouch.bmx.models import BmxAudio, BmxPlaybackResponse, BmxStream
from opencloudtouch.core.base_url import bind_request_base, oct_base_url
from opencloudtouch.core.logging import clip_for_log
from opencloudtouch.radio.adapter import get_radio_adapter
from opencloudtouch.radio.providers.radiobrowser import (
    RadioBrowserConnectionError,
    RadioBrowserError,
    RadioBrowserTimeoutError,
)

logger = logging.getLogger(__name__)

radiobrowser_router = APIRouter(tags=["bmx"], dependencies=[Depends(bind_request_base)])


@radiobrowser_router.get("/bmx/radiobrowser/v1/playback/station/{uuid}")
async def bmx_radiobrowser_playback(uuid: str) -> JSONResponse:
    """Resolve RadioBrowser station UUID to stream URL.

    The device calls this with a station UUID and expects a BMX-format
    JSON response with stream URLs for playback.
    """
    logger.info("[BMX RADIOBROWSER] Resolving station: %s", clip_for_log(uuid, 64))

    adapter = get_radio_adapter()

    try:
        station = await adapter.get_station_by_uuid(uuid)
    except RadioBrowserTimeoutError as e:
        logger.warning("[BMX RADIOBROWSER] Timeout: %s", e)
        return JSONResponse(
            content={"error": "RadioBrowser timeout"},
            status_code=504,
            headers={"Access-Control-Allow-Origin": "*"},
        )
    except RadioBrowserConnectionError as e:
        logger.warning("[BMX RADIOBROWSER] Connection error: %s", e)
        return JSONResponse(
            content={"error": "RadioBrowser unavailable"},
            status_code=503,
            headers={"Access-Control-Allow-Origin": "*"},
        )
    except RadioBrowserError as e:
        if "not found" in str(e).lower():
            return JSONResponse(
                content={"error": f"Station {uuid} not found"},
                status_code=404,
                headers={"Access-Control-Allow-Origin": "*"},
            )
        logger.exception("[BMX RADIOBROWSER] Error: %s", e)
        return JSONResponse(
            content={"error": "RadioBrowser lookup failed"},
            status_code=500,
            headers={"Access-Control-Allow-Origin": "*"},
        )

    stream_url = station.url  # HTTPS plays on firmware 27.0.6 (GAP-15)
    logger.debug(
        "[BMX RADIOBROWSER] Station details: name=%s, url=%s, resolved=%s, codec=%s, bitrate=%s",
        station.name,
        station.url,
        stream_url,
        getattr(station, "codec", "?"),
        getattr(station, "bitrate", "?"),
    )

    base_url = oct_base_url()
    reporting_url = f"{base_url}/bmx/radiobrowser/v1/reporting/station/{uuid}"

    stream = BmxStream(
        streamUrl=stream_url,
        links={"bmx_reporting": {"href": reporting_url}},
    )
    audio = BmxAudio(streamUrl=stream_url, streams=[stream])

    links = {
        "bmx_nowplaying": {
            "href": f"{base_url}/bmx/radiobrowser/v1/now-playing/station/{uuid}",
            "useInternalClient": "ALWAYS",
        },
        "bmx_reporting": {"href": reporting_url},
    }

    response = BmxPlaybackResponse(
        audio=audio,
        links=links,
        imageUrl=station.favicon or "",
        name=station.name,
    )

    logger.info(
        "[BMX RADIOBROWSER] Resolved %s → %s", clip_for_log(uuid, 64), stream_url
    )

    return JSONResponse(
        content=response.model_dump(by_alias=True),
        headers={"Access-Control-Allow-Origin": "*"},
    )


@radiobrowser_router.get("/bmx/radiobrowser/v1/now-playing/station/{uuid}")
async def bmx_radiobrowser_now_playing(uuid: str) -> JSONResponse:
    """Now-playing stub for RadioBrowser stations."""
    logger.info("[BMX RADIOBROWSER NOW-PLAYING] Station: %s", clip_for_log(uuid, 64))
    return JSONResponse(
        content={"status": "playing", "stationId": uuid},
        headers={"Access-Control-Allow-Origin": "*"},
    )


@radiobrowser_router.post("/bmx/radiobrowser/v1/reporting/station/{uuid}")
async def bmx_radiobrowser_reporting(uuid: str) -> JSONResponse:
    """Reporting stub for RadioBrowser stations."""
    logger.info("[BMX RADIOBROWSER REPORTING] Station: %s", clip_for_log(uuid, 64))
    return JSONResponse(
        content={"status": "ok"},
        headers={"Access-Control-Allow-Origin": "*"},
    )
