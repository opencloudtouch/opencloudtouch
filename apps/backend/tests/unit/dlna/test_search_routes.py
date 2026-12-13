"""Routes of the library search setting per media server (design round 3)."""

from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from opencloudtouch.core.dependencies import get_dlna_service
from opencloudtouch.core.exception_handlers import register_exception_handlers
from opencloudtouch.dlna.models import DlnaServer
from opencloudtouch.dlna.search_routes import router
from opencloudtouch.dlna.search_state import ProbeStep, RetestResult, SearchStatus

SERVER = DlnaServer(
    "u1", "NAS", "http://192.0.2.20:8200/d.xml", "http://192.0.2.20:8200/c"
)


def _status(state="ok", enabled=True, choice=None):
    return SearchStatus(
        "u1", state, enabled, choice, "2026-11-30T10:00:00+00:00", None, None
    )


@pytest.fixture
def deps():
    dlna = AsyncMock()
    dlna.known_servers = MagicMock(return_value=[SERVER])
    dlna.get_servers.return_value = [SERVER]
    dlna.resolve.return_value = SERVER
    dlna.search_status.return_value = _status()
    dlna.is_hidden.return_value = False
    app = FastAPI()
    register_exception_handlers(app)
    app.include_router(router)
    app.dependency_overrides[get_dlna_service] = lambda: dlna
    return TestClient(app), dlna


def test_list_uses_known_servers_unless_asked_to_discover(deps):
    client, dlna = deps
    body = client.get("/api/dlna/search-settings").json()
    assert body == [
        {
            "server_id": "u1",
            "name": "NAS",
            "host": "192.0.2.20",
            "state": "ok",
            "enabled": True,
            "user_choice": None,
            "probed_at": "2026-11-30T10:00:00+00:00",
            "error_code": None,
            "failed_at": None,
            "timeout_seconds": 3.0,
            "hidden": False,
        }
    ]
    dlna.get_servers.assert_not_awaited()
    client.get("/api/dlna/search-settings", params={"discover": "true"})
    dlna.get_servers.assert_awaited_once()


def test_put_saves_the_user_choice(deps):
    client, dlna = deps
    dlna.search_status.return_value = _status("userOff", False, "off")
    body = client.put("/api/dlna/servers/u1/search", json={"enabled": False}).json()
    dlna.set_search_choice.assert_awaited_once_with("u1", enabled=False)
    assert (body["state"], body["enabled"], body["user_choice"]) == (
        "userOff",
        False,
        "off",
    )


def test_retest_returns_steps_outcome_and_setting(deps):
    client, dlna = deps
    dlna.retest_search.return_value = RetestResult(
        [ProbeStep("dc:title", "passed", 0.4), ProbeStep("upnp:album", "slow", 3.0)],
        "switched_on",
        _status(),
    )
    body = client.post("/api/dlna/servers/u1/search/retest").json()
    assert body["outcome"] == "switched_on"
    assert body["steps"] == [
        {"field": "dc:title", "result": "passed", "seconds": 0.4},
        {"field": "upnp:album", "result": "slow", "seconds": 3.0},
    ]
    assert body["setting"]["state"] == "ok"


def test_put_hidden_saves_the_choice_and_returns_the_setting(deps):
    client, dlna = deps
    dlna.is_hidden.return_value = True
    body = client.put("/api/dlna/servers/u1/hidden", json={"hidden": True}).json()
    dlna.set_hidden.assert_awaited_once_with("u1", hidden=True)
    assert body["hidden"] is True
    assert body["server_id"] == "u1"
