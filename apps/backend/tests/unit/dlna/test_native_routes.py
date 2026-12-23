"""Tests for the per-speaker native media server routes."""

from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from opencloudtouch.core import error_codes
from opencloudtouch.core.dependencies import (
    get_dlna_native_service,
    get_dlna_service,
    get_speaker_migration_service,
)
from opencloudtouch.core.exception_handlers import register_exception_handlers
from opencloudtouch.core.exceptions import DeviceNotFoundError, raise_coded
from opencloudtouch.dlna.models import DlnaServer
from opencloudtouch.dlna.native_routes import router
from opencloudtouch.dlna.native_service import NativeState
from opencloudtouch.dlna.search_state import SearchStatus

UDN = "Aa000000-0000-4000-8000-0000000000Bb"
ORPHAN = "Cc000000-0000-4000-8000-0000000000Dd"
OTHER = "Ee000000-0000-4000-8000-0000000000Ff"


def _server(udn: str = UDN, name: str = "NAS", host: str = "192.0.2.20") -> DlnaServer:
    return DlnaServer(
        id=udn,
        name=name,
        location=f"http://{host}:8200/rootDesc.xml",
        control_url=f"http://{host}:8200/ctl/ContentDir",
    )


def _status(
    server_id: str, state: str = "untested", enabled: bool = True
) -> SearchStatus:
    return SearchStatus(server_id, state, enabled, None, None, None, None)  # type: ignore[arg-type]


@pytest.fixture
def deps():
    native = AsyncMock()
    native.read_states.return_value = {}
    native.display_names.return_value = {}
    native.enable.return_value = NativeState.READY
    native.speaker_has_account.return_value = True
    dlna = AsyncMock()
    dlna.get_servers.return_value = [_server()]
    dlna.known_servers = MagicMock(return_value=[])
    dlna.probe_in_background = MagicMock()
    dlna.search_status.side_effect = _status
    migrations = AsyncMock()
    migrations.status.return_value = (0, None)
    app = FastAPI()
    register_exception_handlers(app)
    app.include_router(router)
    app.dependency_overrides[get_dlna_native_service] = lambda: native
    app.dependency_overrides[get_dlna_service] = lambda: dlna
    app.dependency_overrides[get_speaker_migration_service] = lambda: migrations
    return TestClient(app), native, dlna, migrations


def test_list_unions_discovered_and_registered(deps):
    client, native, dlna, _ = deps
    dlna.get_servers.return_value = [_server(), _server(OTHER, "Other", "192.0.2.21")]
    native.read_states.return_value = {UDN.lower(): NativeState.READY}

    body = client.get("/api/dlna/native", params={"device_id": "device-a"}).json()

    assert body["migration_failed"] is False
    assert body["migration_reason"] is None
    assert [(s["server_id"], s["state"], s["discovered"]) for s in body["servers"]] == [
        (UDN, "ready", True),
        (OTHER, "not_enabled", True),
    ]
    native.read_states.assert_awaited_once_with("device-a")


def test_list_tells_the_search_probe_result_per_discovered_server(deps):
    client, native, dlna, _ = deps
    dlna.get_servers.return_value = [_server(), _server(OTHER, "Other", "192.0.2.21")]
    dlna.search_status.side_effect = lambda server_id: (
        _status(server_id, "autoSlow", False)
        if server_id == UDN
        else _status(server_id)
    )
    native.read_states.return_value = {ORPHAN: NativeState.UNAVAILABLE}

    body = client.get("/api/dlna/native", params={"device_id": "device-a"}).json()

    # false = the title probe failed, null = not probed yet (or not discovered).
    assert [(s["server_id"], s["search"]) for s in body["servers"]] == [
        (UDN, False),
        (OTHER, None),
        (ORPHAN, None),
    ]
    # the reason travels along for the DLNA tab note (design round 3)
    assert body["servers"][0]["search_status"]["state"] == "autoSlow"
    assert body["servers"][0]["search_status"]["timeout_seconds"] == 3.0
    assert body["servers"][2]["search_status"] is None


def test_list_without_discovery_uses_known_servers_with_live_states(deps):
    client, native, dlna, _ = deps
    dlna.known_servers.return_value = [_server(OTHER, "Other", "192.0.2.21")]
    native.read_states.return_value = {
        OTHER.lower(): NativeState.READY,
        ORPHAN: NativeState.UNAVAILABLE,
    }

    body = client.get(
        "/api/dlna/native", params={"device_id": "device-a", "discover": "false"}
    ).json()

    assert [(s["server_id"], s["state"], s["discovered"]) for s in body["servers"]] == [
        (OTHER, "ready", True),
        (ORPHAN, "unavailable", False),
    ]
    dlna.get_servers.assert_not_awaited()


def test_undiscovered_server_is_named_by_the_speaker(deps):
    client, native, _, _ = deps
    native.read_states.return_value = {
        ORPHAN: NativeState.READY,
        OTHER: NativeState.UNAVAILABLE,
    }
    native.display_names.return_value = {ORPHAN.lower(): "Gerbera"}

    body = client.get(
        "/api/dlna/native", params={"device_id": "device-a", "discover": "false"}
    ).json()

    assert [(s["server_id"], s["name"]) for s in body["servers"]] == [
        (ORPHAN, "Gerbera"),
        (OTHER, OTHER),
    ]
    native.display_names.assert_awaited_once_with("device-a")


def test_list_without_undiscovered_servers_skips_the_names(deps):
    client, native, _, _ = deps

    client.get("/api/dlna/native", params={"device_id": "device-a"})

    native.display_names.assert_not_awaited()


def test_list_discovers_by_default(deps):
    client, _, dlna, _ = deps

    client.get("/api/dlna/native", params={"device_id": "device-a"})

    dlna.get_servers.assert_awaited_once()
    dlna.known_servers.assert_not_called()


def test_registered_not_found_is_listed_unavailable_and_removable(deps):
    client, native, _, _ = deps
    native.read_states.return_value = {ORPHAN: NativeState.UNAVAILABLE}

    body = client.get("/api/dlna/native", params={"device_id": "device-a"}).json()

    assert body["servers"][-1] == {
        "server_id": ORPHAN,
        "name": ORPHAN,
        "state": "unavailable",
        "discovered": False,
        "host": None,
        "search": None,
        "search_status": None,
    }
    response = client.delete(f"/api/dlna/native/device-a/servers/{ORPHAN}")
    assert response.status_code == 204
    native.remove.assert_awaited_once_with("device-a", ORPHAN, False)


def test_host_is_reported(deps):
    client, _, _, _ = deps

    body = client.get("/api/dlna/native", params={"device_id": "device-a"}).json()

    assert body["servers"][0]["host"] == "192.0.2.20"


def test_list_reports_migration_failure(deps):
    client, _, _, migrations = deps
    migrations.status.return_value = (0, "step 0->1 failed")

    body = client.get("/api/dlna/native", params={"device_id": "device-a"}).json()

    assert body["migration_failed"] is True
    assert body["migration_reason"] == "step 0->1 failed"


def test_states_are_read_live_each_request(deps):
    client, native, _, _ = deps
    native.read_states.side_effect = [
        {UDN: NativeState.READY},
        {UDN: NativeState.UNAVAILABLE},
    ]

    first = client.get("/api/dlna/native", params={"device_id": "device-a"}).json()
    second = client.get("/api/dlna/native", params={"device_id": "device-a"}).json()

    assert first["servers"][0]["state"] == "ready"
    assert second["servers"][0]["state"] == "unavailable"
    assert native.read_states.await_count == 2


def test_unknown_device_404(deps):
    client, native, _, _ = deps
    native.read_states.side_effect = DeviceNotFoundError("nope")

    response = client.get("/api/dlna/native", params={"device_id": "nope"})

    assert response.status_code == 404
    assert response.json()["code"] == error_codes.DEVICE_NOT_FOUND


def test_enable_returns_state(deps):
    client, native, dlna, _ = deps
    native.enable.return_value = NativeState.UNAVAILABLE

    response = client.put(f"/api/dlna/native/device-a/servers/{UDN.lower()}")

    assert response.status_code == 200
    assert response.json() == {
        "server_id": UDN,
        "name": "NAS",
        "state": "unavailable",
        "discovered": True,
        "host": "192.0.2.20",
        "search": None,
        "search_status": None,
    }
    native.enable.assert_awaited_once_with("device-a", UDN, "NAS")
    # A new setup probes the server's search again, without blocking the answer.
    dlna.probe_in_background.assert_called_once_with(_server())


def test_enable_registered_undiscovered_uses_its_id(deps):
    client, native, dlna, _ = deps
    dlna.get_servers.return_value = []
    native.read_states.return_value = {ORPHAN: NativeState.UNAVAILABLE}

    response = client.put(f"/api/dlna/native/device-a/servers/{ORPHAN.lower()}")

    assert response.json()["discovered"] is False
    native.enable.assert_awaited_once_with("device-a", ORPHAN, ORPHAN)
    dlna.probe_in_background.assert_not_called()


def test_enable_unknown_server_404_code(deps):
    client, native, _, _ = deps

    response = client.put(f"/api/dlna/native/device-a/servers/{OTHER}")

    assert response.status_code == 404
    assert response.json()["code"] == error_codes.DLNA_SERVER_NOT_FOUND
    native.enable.assert_not_awaited()


def test_enable_migration_failed_409(deps):
    client, native, _, _ = deps

    def refuse(*_args):
        raise_coded(
            409, error_codes.DLNA_MIGRATION_FAILED, "failed", extra={"reason": "x"}
        )

    native.enable.side_effect = refuse

    response = client.put(f"/api/dlna/native/device-a/servers/{UDN}")

    assert response.status_code == 409
    assert response.json()["code"] == error_codes.DLNA_MIGRATION_FAILED


def test_disable_409_code_and_slots(deps):
    client, native, _, _ = deps

    def refuse(*_args):
        raise_coded(
            409, error_codes.DLNA_NATIVE_SLOTS_AFFECTED, "used", extra={"slots": [3]}
        )

    native.remove.side_effect = refuse

    response = client.delete(f"/api/dlna/native/device-a/servers/{UDN}")

    assert response.status_code == 409
    body = response.json()
    assert body["code"] == error_codes.DLNA_NATIVE_SLOTS_AFFECTED
    assert body["extra"]["slots"] == [3]


def test_disable_204(deps):
    client, native, _, _ = deps

    response = client.delete(f"/api/dlna/native/device-a/servers/{UDN}")

    assert response.status_code == 204
    native.remove.assert_awaited_once_with("device-a", UDN, False)


def test_delete_force_param(deps):
    client, native, _, _ = deps

    response = client.delete(
        f"/api/dlna/native/device-a/servers/{UDN}", params={"force": "true"}
    )

    assert response.status_code == 204
    native.remove.assert_awaited_once_with("device-a", UDN, True)


def test_list_tells_a_household_server_not_yet_on_this_speaker(deps):
    """Stored for the account, not picked up by this speaker yet (14.C)."""
    client, native, *_ = deps
    native.read_states.return_value = {UDN.lower(): NativeState.PENDING}

    body = client.get("/api/dlna/native", params={"device_id": "device-a"}).json()

    assert [(s["server_id"], s["state"]) for s in body["servers"]] == [(UDN, "pending")]


@pytest.mark.parametrize("has_account", [True, False, None])
def test_list_tells_whether_the_speaker_has_an_oct_account(deps, has_account):
    client, native, _, _ = deps
    native.speaker_has_account.return_value = has_account

    body = client.get("/api/dlna/native", params={"device_id": "device-a"}).json()

    assert body["speaker_has_account"] is has_account
    native.speaker_has_account.assert_awaited_once_with("device-a")
