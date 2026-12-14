"""Marge answers checked against the shipped firmware (Milestone 8).

- streaming_token is MargeClient::AuthServerInfoRequest: its callback reads only the
  status and an optional Authorization header, never the body (GAP-12).
- No firmware binary contains /v1/systems, /streaming/stats/usage, /v1/blacklist; no
  speaker ever called them or POST /setMargeAccount on OCT (GAP-11, GAP-05).
- The firmware takes the speaker name from its own /full device entry, so OCT leaves
  the name out: the speaker stays authoritative for its name (GAP-08).
"""

import pytest
from fastapi.testclient import TestClient

from opencloudtouch.main import app
from opencloudtouch.marge.xml_builder import build_streaming_account_xml


@pytest.fixture
def client():
    return TestClient(app)


def test_streaming_token_is_an_empty_200_without_authorization(client):
    response = client.get("/streaming/device/AABBCCDDEEFF/streaming_token")

    assert response.status_code == 200
    assert response.content == b""
    assert "authorization" not in {k.lower() for k in response.headers}


@pytest.mark.parametrize(
    "path",
    [
        "/v1/systems/devices/AABBCCDDEEFF",
        "/v1/systems/devices/AABBCCDDEEFF/presets",
        "/v1/systems/devices/AABBCCDDEEFF/recents",
        "/v1/systems/devices/AABBCCDDEEFF/sources",
        "/v1/systems/devices/AABBCCDDEEFF/devices",
        "/v1/systems/devices/AABBCCDDEEFF/sourceproviders",
        "/v1/blacklist/AABBCCDDEEFF",
    ],
)
def test_routes_no_firmware_calls_are_gone(client, path):
    response = client.get(path)

    assert response.status_code == 404
    assert "text/html" not in response.headers.get("content-type", "")


def test_stats_usage_set_marge_account_and_power_on_variant_are_not_served(client):
    assert client.post("/streaming/stats/usage").status_code == 404
    # SPA page or JSON 404, depending on a built frontend; the Marge route answered XML
    assert "xml" not in client.post("/setMargeAccount").headers["content-type"]
    assert client.post("/v1/systems/devices/AABBCCDDEEFF/power_on").status_code == 404
    # the real power-on notice stays
    assert client.post("/streaming/support/power_on").status_code == 200


def test_full_device_entry_carries_no_name():
    root = build_streaming_account_xml("123", "AABBCCDDEEFF", [], [])
    device = root.find("devices/device")

    assert device is not None
    assert device.find("name") is None
