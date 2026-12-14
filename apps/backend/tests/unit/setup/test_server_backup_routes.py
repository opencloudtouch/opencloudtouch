"""Server backup API (Milestone 12)."""

from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi.testclient import TestClient

from opencloudtouch.main import app
from opencloudtouch.setup.restore_models import (
    RestoreResult,
    RestoreStep,
    RestoreStepName,
    StepStatus,
)
from opencloudtouch.setup.server_backup import BackupInfo, BackupTooLargeError
from opencloudtouch.setup.server_backup_routes import get_server_backup_service

BASE = "/api/devices/689E194F7D2F/backups"
INFO = BackupInfo(
    id="20261207T120000Z",
    device_id="689E194F7D2F",
    created_at="2026-12-07T12:00:00+00:00",
    size=46592,
    sha256="a" * 64,
    files={"etc/hosts": "b" * 32},
)


@pytest.fixture
def backups():
    service = MagicMock()
    service.create = AsyncMock(return_value=INFO)
    service.list = MagicMock(return_value=[INFO])
    service.delete = MagicMock()
    service.restore = AsyncMock(
        return_value=RestoreResult(
            success=True,
            restore_type="server_backup",
            steps=[
                RestoreStep(name=RestoreStepName.REBOOT, status=StepStatus.COMPLETED)
            ],
            device_rebooted=True,
        )
    )
    app.dependency_overrides[get_server_backup_service] = lambda: service
    yield service
    app.dependency_overrides.pop(get_server_backup_service, None)


@pytest.fixture
def client():
    return TestClient(app)


def test_create_lists_files_by_name_only(client, backups):
    response = client.post(BASE)
    assert response.status_code == 201
    body = response.json()
    assert body["id"] == INFO.id
    assert body["file_count"] == 1
    assert "files" not in body  # names and checksums stay on the server


def test_list(client, backups):
    assert [b["id"] for b in client.get(BASE).json()] == [INFO.id]


def test_unknown_device_or_backup_is_404(client, backups):
    backups.create.side_effect = LookupError("x")
    assert client.post(BASE).status_code == 404
    backups.delete.side_effect = LookupError("x")
    assert client.delete(f"{BASE}/20261207T120000Z").status_code == 404


def test_too_large_is_413(client, backups):
    backups.create.side_effect = BackupTooLargeError("3 MB")
    assert client.post(BASE).status_code == 413


def test_restore_answers_the_restore_result(client, backups):
    body = client.post(f"{BASE}/20261207T120000Z/restore").json()
    assert body["success"]
    assert body["device_rebooted"]
    assert body["steps"][0] == {
        "name": "reboot",
        "status": "completed",
        "message": "",
        "error": None,
        "duration_seconds": 0.0,
        "message_code": None,
        "message_params": {},
    }


def test_there_is_no_download(client, backups):
    assert client.get(f"{BASE}/20261207T120000Z").status_code in (404, 405)
