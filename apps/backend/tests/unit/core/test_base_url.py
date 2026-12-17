"""The base URL OCT hands to speakers: explicit, the speaker's own Host, or legacy."""

import pytest
from starlette.requests import Request

from opencloudtouch.core import base_url
from opencloudtouch.core.base_url import (
    base_url_from_marge_url,
    bind_request_base,
    is_bose_host,
    oct_base_url,
)
from opencloudtouch.core.config import AppConfig


def _request(host: str) -> Request:
    return Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/",
            "headers": [(b"host", host.encode())],
            "server": ("oct", 7777),
            "scheme": "http",
            "query_string": b"",
        }
    )


@pytest.fixture(autouse=True)
def _clean(monkeypatch):
    monkeypatch.delenv("OCT_BACKEND_URL", raising=False)
    monkeypatch.setattr(
        base_url,
        "get_config",
        lambda: AppConfig(
            port=7777, station_descriptor_base_url="http://localhost:7777"
        ),
    )
    token = base_url._request_netloc.set(None)
    yield
    base_url._request_netloc.reset(token)


@pytest.mark.parametrize(
    ("host", "expected"),
    [
        ("content.api.bose.io", True),
        ("streaming.bose.com", True),
        ("events.api.bosecm.com", True),
        ("bose.vtuner.com", True),
        ("192.168.1.5", False),
        ("oct.local", False),
        ("bose.com.example.net", False),
        (None, False),
    ],
)
def test_is_bose_host(host, expected):
    assert is_bose_host(host) is expected


def test_without_a_request_the_legacy_name_is_used():
    assert oct_base_url() == "http://content.api.bose.io:7777"


async def test_the_speakers_own_host_is_used():
    await bind_request_base(_request("192.168.1.5:7777"))
    assert oct_base_url() == "http://192.168.1.5:7777"


async def test_a_bose_host_header_keeps_the_legacy_name():
    await bind_request_base(_request("content.api.bose.io:7777"))
    assert oct_base_url() == "http://content.api.bose.io:7777"


async def test_a_malformed_host_header_is_ignored():
    request = _request('x"><evil')
    assert "evil" in request.headers["host"]
    await bind_request_base(request)
    assert "evil" not in oct_base_url()


async def test_env_beats_the_request_host(monkeypatch):
    monkeypatch.setenv("OCT_BACKEND_URL", "http://proxy.lan:9")
    await bind_request_base(_request("192.168.1.5:7777"))
    assert oct_base_url() == "http://proxy.lan:9"


async def test_an_explicit_station_base_beats_the_request_host(monkeypatch):
    monkeypatch.setattr(
        base_url,
        "get_config",
        lambda: AppConfig(
            port=7777, station_descriptor_base_url="http://10.1.1.1:7777"
        ),
    )
    await bind_request_base(_request("192.168.1.5:7777"))
    assert oct_base_url() == "http://10.1.1.1:7777"


def test_base_from_marge_url():
    assert base_url_from_marge_url("http://192.168.1.5:7777/marge") == (
        "http://192.168.1.5:7777"
    )
    assert base_url_from_marge_url("https://streaming.bose.com") is None
    assert base_url_from_marge_url("http://content.api.bose.io:7777") is None
    assert base_url_from_marge_url(None) is None
