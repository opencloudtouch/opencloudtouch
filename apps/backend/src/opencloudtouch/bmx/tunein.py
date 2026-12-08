"""TuneIn integration for BMX service.

Handles resolution of TuneIn station IDs to playable stream URLs,
as a replacement for the Bose Cloud TuneIn integration.
"""

import logging
import os
import re

import httpx
from defusedxml.ElementTree import fromstring as parse_xml_string

from opencloudtouch.bmx.models import BmxAudio, BmxPlaybackResponse, BmxStream
from opencloudtouch.bmx.stream_utils import convert_https_to_http
from opencloudtouch.core.config import get_config
from opencloudtouch.core.logging import clip_for_log

logger = logging.getLogger(__name__)

TUNEIN_DESCRIBE_URL = "https://opml.radiotime.com/describe.ashx?id=%s"
TUNEIN_STREAM_URL = "http://opml.radiotime.com/Tune.ashx?id=%s&formats=mp3,aac,ogg"

_STATION_ID_RE = re.compile(r"^[a-zA-Z0-9_-]+$")


def get_oct_base_url() -> str:
    """Get OCT backend URL from environment.

    Returns hostname-based URL so device can resolve via /etc/hosts.
    Device knows 'content.api.bose.io' from modified /etc/hosts.
    """
    return os.getenv(
        "OCT_BACKEND_URL", f"http://content.api.bose.io:{get_config().port}"
    )


def _parse_tunein_describe_xml(describe_xml: str) -> tuple[str, str]:
    """Parse station name and logo URL from TuneIn describe XML response.

    Returns:
        Tuple of (station_name, logo_url), using sane defaults on missing data.
    """
    root = parse_xml_string(describe_xml)
    body = root.find("body")
    outline = body.find("outline") if body is not None else None
    station_elem = outline.find("station") if outline is not None else None

    if station_elem is None:
        return "Unknown Station", ""

    name_elem = station_elem.find("name")
    logo_elem = station_elem.find("logo")
    name = (name_elem.text if name_elem is not None else None) or "Unknown Station"
    logo = (logo_elem.text if logo_elem is not None else None) or ""
    return name, logo


def _build_tunein_playback_response(
    station_id: str, stream_urls: list[str], name: str, logo: str
) -> BmxPlaybackResponse:
    """Build a BmxPlaybackResponse from resolved TuneIn stream data."""
    primary_url = stream_urls[0]
    base_url = get_oct_base_url()
    bmx_reporting = f"{base_url}/bmx/tunein/v1/reporting/station/{station_id}"

    streams = [
        BmxStream(streamUrl=url, links={"bmx_reporting": {"href": bmx_reporting}})
        for url in stream_urls
    ]
    audio = BmxAudio(streamUrl=primary_url, streams=streams)
    links = {
        "bmx_nowplaying": {
            "href": f"{base_url}/bmx/tunein/v1/now-playing/station/{station_id}",
            "useInternalClient": "ALWAYS",
        },
        "bmx_reporting": {"href": bmx_reporting},
        "bmx_favorite": {"href": f"{base_url}/bmx/tunein/v1/favorite/{station_id}"},
    }
    return BmxPlaybackResponse(audio=audio, links=links, imageUrl=logo, name=name)


async def resolve_tunein_station(station_id: str) -> BmxPlaybackResponse:
    """Resolve TuneIn station ID to playable stream URL.

    Args:
        station_id: TuneIn station ID (e.g., "s158432" for Absolut Relax)

    Returns:
        BmxPlaybackResponse with stream URLs
    """
    logger.info("[BMX TUNEIN] Resolving station: %s", clip_for_log(station_id, 64))

    if not _STATION_ID_RE.match(station_id):
        raise ValueError(f"Invalid station ID format: {station_id}")

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            describe_resp = await client.get(TUNEIN_DESCRIBE_URL % station_id)
            name, logo = _parse_tunein_describe_xml(describe_resp.text)

            stream_resp = await client.get(TUNEIN_STREAM_URL % station_id)
            stream_urls = [
                convert_https_to_http(u.strip())
                for u in stream_resp.text.splitlines()
                if u.strip()
            ]

            if not stream_urls:
                raise ValueError(f"No stream URLs found for station {station_id}")

            logger.info(
                "[BMX TUNEIN] Resolved %s → %s",
                clip_for_log(station_id, 64),
                stream_urls[0],
            )
            return _build_tunein_playback_response(station_id, stream_urls, name, logo)

    except Exception as e:
        logger.error(
            "[BMX TUNEIN] Error resolving %s: %s", clip_for_log(station_id, 64), e
        )
        raise


_TUNEIN_LOCATION_PREFIX = "/v1/playback/station/"
_stream_url_cache: dict[str, str] = {}
_STREAM_URL_CACHE_MAX = 64


async def resolve_tunein_location(location: str) -> str | None:
    """Turn a speaker's relative TuneIn location into a real stream URL.

    Presets learned from a speaker keep ``/v1/playback/station/sNNN`` as their
    location, which no HTTP client can open. Absolute URLs are returned as is;
    results are cached because callers poll every few seconds.
    """
    if not location.startswith(_TUNEIN_LOCATION_PREFIX):
        return location
    station_id = location[len(_TUNEIN_LOCATION_PREFIX) :]
    if station_id in _stream_url_cache:
        return _stream_url_cache[station_id]
    try:
        stream_url = (await resolve_tunein_station(station_id)).audio.streamUrl
    except Exception:
        logger.debug("TuneIn resolve failed for %s", station_id, exc_info=True)
        return None
    if len(_stream_url_cache) >= _STREAM_URL_CACHE_MAX:
        _stream_url_cache.pop(next(iter(_stream_url_cache)))
    _stream_url_cache[station_id] = stream_url
    return stream_url
