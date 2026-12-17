"""A speaker's Marge server: does its margeURL point at this OCT?"""

import asyncio
import os
import re
import time
from urllib.parse import urlsplit

import httpx

from opencloudtouch.core.base_url import (
    base_url_from_marge_url,
    oct_base_url,
)
from opencloudtouch.core.config import _detect_host_ip, get_config
from opencloudtouch.devices.startup_check import StartupCheck
from opencloudtouch.discovery import SOUNDTOUCH_HTTP_PORT

# Speakers set up with the /etc/hosts redirect reach OCT under Bose's own name
_HOSTS_REDIRECT = "content.api.bose.io"


async def fetch_device_marge_url(device_ip: str) -> str | None:
    """Read the margeURL from a speaker's /info; raises httpx errors when unreachable."""
    url = f"http://{device_ip}:{SOUNDTOUCH_HTTP_PORT}/info"  # NOSONAR — Bose devices only support HTTP
    async with httpx.AsyncClient(timeout=3.0) as client:
        response = await client.get(url)
        response.raise_for_status()
    return StartupCheck._extract_marge_url(response.text)


async def _resolve(host: str | None) -> set[str]:
    """The addresses of *host*; empty when it does not resolve within 2 s."""
    if not host:
        return set()
    try:
        infos = await asyncio.wait_for(
            asyncio.get_running_loop().getaddrinfo(host, None), timeout=2.0
        )
    except OSError:  # TimeoutError of wait_for is an OSError
        return set()
    return {str(info[4][0]) for info in infos}


async def points_at_this_oct(marge_url: str) -> bool:
    """True if *marge_url* is this OCT's Marge base URL (wizard: build_marge_url).

    The port must be OCT's port; the host is the hosts-redirect name, the configured
    station base host, or a name/address that resolves to OCT's LAN address.
    """
    config = get_config()
    parts = urlsplit(marge_url.strip())
    try:
        port = parts.port or (443 if parts.scheme.lower() == "https" else 80)
    except ValueError:
        return False
    if port != config.port or not parts.hostname:
        return False
    own_host = urlsplit(config.station_descriptor_base_url).hostname
    if parts.hostname in (_HOSTS_REDIRECT, own_host):
        return True
    # The redirect name resolves to Bose on OCT's side, so it is never looked up here.
    own = await _resolve(own_host if own_host != _HOSTS_REDIRECT else None)
    own |= {ip for ip in [_detect_host_ip()] if ip}
    return bool(await _resolve(parts.hostname) & own)


async def any_url_points_at_this_oct(text: str) -> bool:
    """True if any http(s) URL inside *text* (e.g. a config line) is this OCT."""
    for url in re.findall(r"https?://[^\s<>\"']+", text):
        if await points_at_this_oct(url):
            return True
    return False


_BASE_TTL = 60.0
_base_cache: dict[str, tuple[float, str]] = {}


async def device_base_url(device_ip: str) -> str:
    """OCT's base URL for links a browser action programs into a speaker.

    No speaker request exists, so use the host of the speaker's own margeURL when it
    points at this OCT (not a Bose name); else the configured or legacy address.
    """
    if os.getenv("OCT_MOCK_MODE", "false").lower() == "true":
        return oct_base_url()
    cached = _base_cache.get(device_ip)
    if cached and cached[0] > time.monotonic():
        return cached[1]
    base = None
    try:
        marge_url = await fetch_device_marge_url(device_ip)
        if marge_url and await points_at_this_oct(marge_url):
            base = base_url_from_marge_url(marge_url)
    except httpx.HTTPError:
        pass
    base = base or oct_base_url()
    _base_cache[device_ip] = (time.monotonic() + _BASE_TTL, base)
    return base


async def speaker_not_set_up(device_ip: str) -> bool:
    """True when the speaker's margeURL does not point at this OCT.

    False in mock mode (mock speakers have no /info) and when /info is unreadable.
    """
    if os.getenv("OCT_MOCK_MODE", "false").lower() == "true":
        return False
    try:
        marge_url = await fetch_device_marge_url(device_ip)
    except httpx.HTTPError:
        return False
    return not (marge_url and await points_at_this_oct(marge_url))
