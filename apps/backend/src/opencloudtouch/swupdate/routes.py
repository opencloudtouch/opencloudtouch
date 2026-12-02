"""SWUpdate routes for SoundTouch firmware index emulation.

Emulates the firmware update endpoints normally served by worldwide.bose.com.
The device's SoundTouchSdkPrivateCfg.xml redirects firmware checks to OCT via:
  <swUpdateUrl>http://content.api.bose.io:7777/updates/soundtouch</swUpdateUrl>

Endpoints:
  GET /updates/soundtouch          → Firmware INDEX.XML (real Bose format)
  GET /ced/eup/downloads/rel/{file} → Blocked (prevents unintended updates)
  GET /ced/soundtouch/downloads_stockholm/... → Blocked
"""

import html
import logging
import re
from pathlib import Path

from fastapi import APIRouter, Request, Response

logger = logging.getLogger(__name__)

router = APIRouter(tags=["swupdate"])

_MEDIA_XML = "application/xml"
_INDEX_XML_PATH = Path(__file__).parent / "firmware_index.xml"
_INDEX_XML: str | None = None
# Keeps the index's own form per entry: with scheme ("https://...") becomes "http://<oct>",
# bare host ("downloads.bose.com") becomes "<oct>". OCT serves plain HTTP only.
_HTTPHOST = re.compile(r'HTTPHOST="(https?://)?[^"]*"')


def _load_index_xml() -> str:
    """Load the static firmware index XML (cached after first read)."""
    global _INDEX_XML
    if _INDEX_XML is None:
        logger.debug("Loading firmware index from %s", _INDEX_XML_PATH)
        _INDEX_XML = _INDEX_XML_PATH.read_text(encoding="utf-8")
        logger.debug("Firmware index loaded: %d bytes", len(_INDEX_XML))
    return _INDEX_XML


@router.get("/updates/soundtouch")
async def firmware_index(request: Request):
    """Return firmware INDEX.XML with every download pointing back at OCT (GAP-07).

    The update check accepts any image whose CRC32 matches; there is no signature (pkg-10).
    The original index names downloads.bose.com, so a speaker on older firmware could pull
    and flash a real image. Each HTTPHOST is rewritten to the address the speaker used to
    reach OCT, whose download routes refuse every image: no firmware byte reaches it.
    """
    logger.info("[swupdate] Firmware index requested")
    host = html.escape(request.url.netloc, quote=True)
    xml = _HTTPHOST.sub(
        lambda m: f'HTTPHOST="{"http://" if m.group(1) else ""}{host}"',
        _load_index_xml(),
    )
    return Response(content=xml, media_type=_MEDIA_XML)


@router.get("/ced/eup/downloads/rel/{filename:path}")
async def firmware_download_legacy(filename: str):
    """Block legacy firmware download path."""
    logger.warning("[swupdate] Firmware download requested (legacy) — blocked")
    return Response(
        content="<error>Firmware downloads disabled by OCT</error>",
        media_type=_MEDIA_XML,
        status_code=404,
    )


@router.get("/ced/soundtouch/downloads_stockholm/{path:path}")
async def firmware_download(path: str):
    """Block real Bose firmware download path.

    The real index XML references https://downloads.bose.com/ced/soundtouch/...
    but since swUpdateUrl points to OCT, the device may try to fetch from here.
    We return 404 to prevent unintended firmware updates.
    """
    logger.warning("[swupdate] Firmware download requested — blocked")
    return Response(
        content="<error>Firmware downloads disabled by OCT</error>",
        media_type=_MEDIA_XML,
        status_code=404,
    )
