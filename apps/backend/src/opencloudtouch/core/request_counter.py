"""Test/measurement-only counter of outgoing speaker HTTP requests."""

import logging
from collections import Counter
from collections.abc import Callable
from datetime import UTC, datetime
from urllib.parse import urlsplit

import httpx
from urllib3.connectionpool import HTTPConnectionPool

logger = logging.getLogger(__name__)

_originals: tuple | None = None


def _now() -> datetime:
    return datetime.now(UTC)


def install(
    port: int, clock: Callable[[], datetime] = _now, top_paths: int = 5
) -> None:
    """Count requests to ``port`` per host and minute; log each finished minute.

    Hook points: ``httpx.AsyncClient.send`` (OCT creates its own AsyncClient in many
    modules) and urllib3's ``HTTPConnectionPool.urlopen`` (bosesoundtouchapi uses requests).
    shortcut: a bucket is logged when the next minute's first request arrives,
    so the last bucket before idling is not logged; upgrade to a timer if needed.
    """
    global _originals
    if _originals is not None:
        return
    send, urlopen = httpx.AsyncClient.send, HTTPConnectionPool.urlopen
    _originals = (send, urlopen)
    buckets: dict[str, dict[str, Counter]] = {}  # minute -> host -> path counts

    def count(host: str | None, req_port: int | None, path: str) -> None:
        if req_port != port:
            return
        minute = clock().strftime("%Y-%m-%dT%H:%MZ")
        for old in [m for m in buckets if m < minute]:
            _log_bucket(old, buckets.pop(old), top_paths)
        buckets.setdefault(minute, {}).setdefault(host or "", Counter())[path] += 1

    async def counted_send(self, request, *args, **kwargs):
        count(request.url.host, request.url.port, request.url.path)
        return await send(self, request, *args, **kwargs)

    def counted_urlopen(self, method, url, *args, **kwargs):
        count(self.host, self.port, urlsplit(url).path)
        return urlopen(self, method, url, *args, **kwargs)

    httpx.AsyncClient.send = counted_send  # type: ignore[method-assign]
    HTTPConnectionPool.urlopen = counted_urlopen  # type: ignore[method-assign]


def uninstall() -> None:
    global _originals
    if _originals is not None:
        httpx.AsyncClient.send, HTTPConnectionPool.urlopen = _originals  # type: ignore[method-assign]
        _originals = None


def _log_bucket(minute: str, hosts: dict[str, Counter], top_paths: int) -> None:
    for host, paths in sorted(hosts.items()):
        top = ",".join(f"{p}:{n}" for p, n in paths.most_common(top_paths))
        logger.info(
            "speaker-requests minute=%s host=%s count=%d paths=%s",
            minute,
            host,
            paths.total(),
            top,
        )
