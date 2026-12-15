"""Marge calls the firmware makes that OCT did not serve (GAP-10, GAP-09, Milestone 7).

Baseline on the test speaker (2026-12-06): ``pushCustomerSupportInfoToMarge`` made the
speaker POST /streaming/support/customersupport, OCT answered 404 and the speaker logged
"SendCustomerSupportMessageCB Failed with status = 404"; an unmatched speaker got 503 on
/full every 60 s without any trace in OCT's diagnosis.
"""

import logging
from unittest.mock import AsyncMock

import pytest
from fastapi.testclient import TestClient

from opencloudtouch.core.dependencies import get_marge_service
from opencloudtouch.main import app
from opencloudtouch.marge.service import MargeService

DEVICE = "/streaming/account/123/device/AABBCCDDEEFF"


@pytest.fixture
def marge():
    service = AsyncMock(spec=MargeService)
    app.dependency_overrides[get_marge_service] = lambda: service
    yield service
    app.dependency_overrides.pop(get_marge_service, None)


@pytest.fixture
def client():
    return TestClient(app)


def test_customer_support_upload_is_accepted_and_discarded(client, marge, caplog):
    body = b"<device__hy__data><macaddress>secret</macaddress></device__hy__data>"
    with caplog.at_level(logging.INFO):
        response = client.post("/streaming/support/customersupport", content=body)

    assert response.status_code == 200
    assert "secret" not in caplog.text
    assert str(len(body)) in caplog.text


def test_deleted_recent_is_removed_in_oct(client, marge):
    marge.delete_recent.return_value = True

    response = client.delete(f"{DEVICE}/recent/42")

    assert response.status_code == 200
    marge.delete_recent.assert_awaited_once_with("AABBCCDDEEFF", 42)


def test_unknown_recent_delete_is_still_a_success(client, marge):
    marge.delete_recent.return_value = False

    assert client.delete(f"{DEVICE}/recent/42").status_code == 200


def test_remove_device_is_acknowledged_without_deleting_data(client, marge, caplog):
    with caplog.at_level(logging.WARNING):
        response = client.delete(DEVICE)

    assert response.status_code == 200
    assert "AABBCCDDEEFF" in caplog.text
    called = {c[0] for c in marge.method_calls}
    assert not called & {"delete_preset", "delete_recent", "remove_source"}


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", "/streaming/account/123/devices"),
        ("GET", f"{DEVICE}/presets"),
        ("GET", "/streaming/software/update/account/123"),
        ("POST", "/streaming/music/account/123/setting"),
    ],
)
def test_unserved_streaming_call_is_logged_and_answered_404(
    client, marge, caplog, method, path
):
    with caplog.at_level(logging.WARNING):
        response = client.request(method, path, content=b"abc")

    assert response.status_code == 404
    assert "text/html" not in response.headers.get("content-type", "")
    assert method in caplog.text
    assert path in caplog.text


def test_unmatched_full_caller_is_recorded_and_cleared_on_match(client, marge):
    marge.resolve_caller.return_value = (None, None)

    assert client.get("/streaming/account/123/full").status_code == 503
    marge.note_unmatched.assert_called_once()
    assert marge.note_unmatched.call_args[0][1] == "123"

    marge.resolve_caller.return_value = ("AABBCCDDEEFF", None)
    marge.get_full_account.return_value = ([], [])
    marge.list_sources.return_value = []
    marge.device_name.return_value = None
    client.get("/streaming/account/123/full")
    marge.clear_unmatched.assert_called_once()


class TestUnmatchedRecord:
    def _service(self):
        return MargeService(preset_repo=AsyncMock(), recents_repo=AsyncMock())

    def test_counts_requests_per_address(self):
        service = self._service()
        service.note_unmatched("10.0.0.5", "123")
        service.note_unmatched("10.0.0.5", "123")

        record = service.unmatched_caller("10.0.0.5")
        assert record["account"] == "123"
        assert record["requests"] == 2
        assert service.unmatched_caller("10.0.0.6") is None

    def test_clear_forgets_the_address(self):
        service = self._service()
        service.note_unmatched("10.0.0.5", "123")
        service.clear_unmatched("10.0.0.5")

        assert service.unmatched_caller("10.0.0.5") is None

    def test_record_is_bounded(self):
        service = self._service()
        for i in range(500):
            service.note_unmatched(f"10.0.{i // 250}.{i % 250}", "123")

        assert service.unmatched_caller("10.0.0.0") is None
        assert service.unmatched_caller("10.0.1.249") is not None


@pytest.mark.asyncio
async def test_adopted_media_servers_are_stored_for_the_account_without_a_push():
    """The setup wizard stores a moving speaker's media servers before its reboot."""
    devices = AsyncMock()
    devices.get_all_by_account_uuid = AsyncMock(return_value=[object()])
    sources = AsyncMock()
    service = MargeService(
        preset_repo=AsyncMock(),
        recents_repo=AsyncMock(),
        device_repo=devices,
        source_repo=sources,
    )
    service._push_sources_updated = AsyncMock()

    await service.adopt_media_servers(
        "1234567", [("udn-1", "Gerbera"), ("udn-2", "NAS")]
    )

    assert [c.args for c in sources.upsert.await_args_list] == [
        ("1234567", "udn-1", "Gerbera"),
        ("1234567", "udn-2", "NAS"),
    ]
    service._push_sources_updated.assert_not_awaited()
