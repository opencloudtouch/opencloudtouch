"""The speaker's system language (``sysLanguage``); 0 means "not set up" for the firmware.

A speaker at 0 reports ``systemstate="SETUP_LANG_NOT_SET"`` in ``/setup`` and wakes into the
SETUP source instead of its last one (firmware analysis; seen on the Testgerät and the
Zweitgerät, 2026-12-08). OCT only ever replaces 0: a language a user chose stays.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass

import httpx
from defusedxml import ElementTree as ET

from opencloudtouch.discovery import SOUNDTOUCH_HTTP_PORT

logger = logging.getLogger(__name__)

NOT_SET = 0
ENGLISH = 3
# OCT's UI languages -> firmware sysLanguage (the firmware enum, as the Bose app sets it)
_BY_UI_LANGUAGE = {
    "de": 2,
    "en": 3,
    "es": 4,
    "fr": 5,
    "it": 6,
    "nl": 7,
    "sv": 8,
    "ja": 9,
    "pl": 19,
    "pt": 20,
}
_TIMEOUT = 5.0


def sys_language_for(ui_language: str | None) -> int:
    """Firmware code for an OCT UI language (``de``, ``pt-BR``); English otherwise."""
    return _BY_UI_LANGUAGE.get((ui_language or "").split("-")[0].lower(), ENGLISH)


@dataclass
class LanguageResult:
    """``value``: the speaker's language after the call, None when it could not be read."""

    value: int | None
    changed: bool = False
    error: str | None = None


def _url(ip: str) -> str:
    return f"http://{ip}:{SOUNDTOUCH_HTTP_PORT}/language"  # NOSONAR - speakers serve HTTP only


async def _read(client: httpx.AsyncClient, ip: str) -> int:
    response = await client.get(_url(ip))
    response.raise_for_status()
    return int((ET.fromstring(response.text).text or "").strip())


async def ensure_sys_language(ip: str, ui_language: str | None) -> LanguageResult:
    """Set the speaker's language to the UI language when it is 0; never overwrite one."""
    value: int | None = None
    try:
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            value = await _read(client, ip)
            if value != NOT_SET:
                return LanguageResult(value)
            wanted = sys_language_for(ui_language)
            response = await client.post(
                _url(ip),
                content=f"<sysLanguage>{wanted}</sysLanguage>",
                headers={"Content-Type": "application/xml"},
            )
            response.raise_for_status()
            value = await _read(client, ip)
    except (httpx.HTTPError, ET.ParseError, ValueError) as exc:
        logger.warning("Speaker language on %s not set: %s", ip, type(exc).__name__)
        return LanguageResult(
            value,
            error=f"Speaker language not readable or writable ({type(exc).__name__})",
        )
    if value != wanted:
        return LanguageResult(
            value,
            error=f"The speaker reports language {value} after OCT wrote {wanted}",
        )
    logger.info("Set the speaker language on %s to %d (was not set)", ip, wanted)
    return LanguageResult(value, changed=True)
