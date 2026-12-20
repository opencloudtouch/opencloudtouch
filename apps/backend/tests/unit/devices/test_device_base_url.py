"""device_base_url: the address a browser-started action programs into a speaker."""

from unittest.mock import AsyncMock

import httpx
import pytest

from opencloudtouch.core import base_url
from opencloudtouch.core.config import AppConfig
from opencloudtouch.devices import marge_url


@pytest.fixture(autouse=True)
def _fresh(monkeypatch):
    monkeypatch.delenv("OCT_BACKEND_URL", raising=False)
    monkeypatch.delenv("OCT_MOCK_MODE", raising=False)
    # keep a local .env (OCT_STATION_DESCRIPTOR_BASE_URL) out of the expected fallback
    monkeypatch.setattr(
        base_url,
        "get_config",
        lambda: AppConfig(
            port=7777, station_descriptor_base_url="http://localhost:7777"
        ),
    )
    marge_url._base_cache.clear()


def _speaker(monkeypatch, url, points=True):
    fetch = AsyncMock(return_value=url)
    monkeypatch.setattr(marge_url, "fetch_device_marge_url", fetch)
    monkeypatch.setattr(marge_url, "points_at_this_oct", AsyncMock(return_value=points))
    return fetch


async def test_uses_the_host_of_the_speakers_marge_url(monkeypatch):
    fetch = _speaker(monkeypatch, "http://192.168.1.5:7777/marge")

    assert await marge_url.device_base_url("192.0.2.1") == "http://192.168.1.5:7777"
    await marge_url.device_base_url("192.0.2.1")
    fetch.assert_awaited_once()  # the second call comes from the cache


async def test_a_bose_name_falls_back_to_the_legacy_default(monkeypatch):
    _speaker(monkeypatch, "http://content.api.bose.io:7777")
    assert await marge_url.device_base_url("192.0.2.2") == (
        "http://content.api.bose.io:7777"
    )


async def test_another_server_is_not_used(monkeypatch):
    _speaker(monkeypatch, "http://192.168.1.99:7777", points=False)
    assert "192.168.1.99" not in await marge_url.device_base_url("192.0.2.3")


async def test_an_unreachable_speaker_falls_back(monkeypatch):
    monkeypatch.setattr(
        marge_url,
        "fetch_device_marge_url",
        AsyncMock(side_effect=httpx.ConnectError("x")),
    )
    assert (await marge_url.device_base_url("192.0.2.4")).startswith("http://")


async def test_any_url_in_a_config_line(monkeypatch):
    monkeypatch.setattr(
        marge_url, "points_at_this_oct", AsyncMock(side_effect=lambda u: "5.5" in u)
    )
    line = "<bmxRegistryUrl>http://192.168.5.5:7777/bmx/registry</bmxRegistryUrl>"
    assert await marge_url.any_url_points_at_this_oct(line) is True
    assert await marge_url.any_url_points_at_this_oct("no url here") is False
