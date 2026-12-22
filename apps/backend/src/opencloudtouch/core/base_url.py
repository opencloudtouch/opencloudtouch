"""The base URL of OCT as the speakers must reach it.

Precedence: explicit configuration, else the address the speaker itself used
(Host header of its request), else the legacy ``content.api.bose.io`` name that
old /etc/hosts based setups resolve to OCT.
"""

import os
import re
from contextvars import ContextVar
from urllib.parse import urlsplit

from fastapi import Request

from opencloudtouch.core.config import get_config

_BOSE_SUFFIXES = (".bose.com", ".bose.io", ".bosecm.com", ".vtuner.com")
_NETLOC_RE = re.compile(r"^[A-Za-z0-9.\-]+(:\d{1,5})?$|^\[[0-9A-Fa-f:.]+\](:\d{1,5})?$")

# Set per speaker-facing request by bind_request_base; browser requests never set it.
_request_netloc: ContextVar[str | None] = ContextVar("request_netloc", default=None)


def is_bose_host(host: str | None) -> bool:
    """True for names of Bose's cloud (a hosts redirect makes them point at OCT)."""
    host = (host or "").lower().rstrip(".")
    return host.endswith(_BOSE_SUFFIXES) or host in ("bose.com", "bose.io")


def legacy_base_url() -> str:
    return f"http://content.api.bose.io:{get_config().port}"  # NOSONAR — Bose devices use HTTP


def _explicit_base_url() -> str | None:
    env = os.getenv("OCT_BACKEND_URL")
    if env:
        return env
    configured = get_config().station_descriptor_base_url
    return None if is_bose_host(urlsplit(configured).hostname) else configured


def oct_base_url() -> str:
    """Base URL for links handed to a speaker (see module docstring)."""
    explicit = _explicit_base_url()
    if explicit:
        return explicit
    netloc = _request_netloc.get()
    if netloc and not is_bose_host(netloc.rsplit(":", 1)[0].strip("[]")):
        return f"http://{netloc}"  # NOSONAR — Bose devices use HTTP
    return legacy_base_url()


# NOSONAR below: must stay async; FastAPI runs sync dependencies in a worker thread,
# where the ContextVar would be set in a copied context the request never sees.
async def bind_request_base(request: Request) -> None:  # NOSONAR
    """Router dependency: remember the address a speaker used to reach OCT."""
    netloc = request.url.netloc
    _request_netloc.set(netloc if _NETLOC_RE.match(netloc) else None)


def base_url_from_marge_url(marge_url: str | None) -> str | None:
    """OCT's base URL as the speaker's margeURL names it; None for Bose names."""
    parts = urlsplit((marge_url or "").strip())
    if not parts.hostname or is_bose_host(parts.hostname):
        return None
    return f"http://{parts.netloc}"  # NOSONAR — Bose devices use HTTP
