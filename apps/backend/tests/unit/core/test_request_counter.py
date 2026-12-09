import logging
from datetime import UTC, datetime

import httpx
import pytest

from opencloudtouch.core import request_counter

ORIG = httpx.AsyncClient.send


@pytest.fixture(autouse=True)
def _restore():
    yield
    request_counter.uninstall()


def _client():
    return httpx.AsyncClient(
        transport=httpx.MockTransport(lambda r: httpx.Response(200))
    )


async def test_counts_speaker_port_only_and_logs_per_minute(caplog):
    now = [datetime(2026, 11, 29, 20, 15, 5, tzinfo=UTC)]
    request_counter.install(8090, clock=lambda: now[0])
    caplog.set_level(logging.INFO, logger=request_counter.logger.name)
    async with _client() as c:
        for _ in range(2):
            await c.get("http://10.0.0.5:8090/now_playing")
        await c.get("http://10.0.0.5:8090/volume")
        await c.get("http://10.0.0.5:8080/ignored")
        assert caplog.messages == []
        now[0] = datetime(2026, 11, 29, 20, 16, 0, tzinfo=UTC)
        await c.get("http://10.0.0.5:8090/volume")
    assert caplog.messages == [
        (
            "speaker-requests minute=2026-11-29T20:15Z host=10.0.0.5 count=3 "
            "paths=/now_playing:2,/volume:1"
        )
    ]


def test_nothing_installed_by_default():
    assert httpx.AsyncClient.send is ORIG
    request_counter.install(8090)
    assert httpx.AsyncClient.send is not ORIG
    request_counter.uninstall()
    assert httpx.AsyncClient.send is ORIG


def test_counts_urllib3_requests_of_the_soundtouch_library(caplog, monkeypatch):
    from urllib3.connectionpool import HTTPConnectionPool

    monkeypatch.setattr(HTTPConnectionPool, "urlopen", lambda self, m, url, **kw: None)
    now = [datetime(2026, 11, 29, 20, 15, 5, tzinfo=UTC)]
    request_counter.install(8090, clock=lambda: now[0])
    caplog.set_level(logging.INFO, logger=request_counter.logger.name)
    HTTPConnectionPool("10.0.0.6", 8090).urlopen("GET", "/now_playing?x=1")
    HTTPConnectionPool("10.0.0.6", 8080).urlopen("GET", "/ignored")
    now[0] = datetime(2026, 11, 29, 20, 16, 0, tzinfo=UTC)
    HTTPConnectionPool("10.0.0.6", 8090).urlopen("GET", "/volume")
    assert caplog.messages == [
        "speaker-requests minute=2026-11-29T20:15Z host=10.0.0.6 count=1 paths=/now_playing:1"
    ]
