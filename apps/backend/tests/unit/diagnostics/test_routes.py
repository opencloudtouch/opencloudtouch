"""Diagnostics API routes (Milestone 2, task 11)."""

from __future__ import annotations

from datetime import UTC, datetime
from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from opencloudtouch.diagnostics.api.routes import get_diagnostics_service, router
from opencloudtouch.diagnostics.service import DeviceDiagnosticReport, Finding


def _report() -> DeviceDiagnosticReport:
    return DeviceDiagnosticReport(
        device_id="AABBCC",
        collected_at=datetime(2026, 12, 3, tzinfo=UTC),
        findings=[
            Finding(
                id="speaker_reachable",
                code="reachable.ok",
                title="The speaker answers",
                status="ok",
                confidence="verified",
                evidence={"ip": "192.168.1.79"},
                scope="this speaker",
                impact="None.",
                next_step="Nothing to do.",
            )
        ],
    )


@pytest.fixture
def client_and_service():
    service = AsyncMock()
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_diagnostics_service] = lambda: service
    return TestClient(app), service


def test_report_route_returns_the_findings(client_and_service):
    client, service = client_and_service
    service.device_report.return_value = _report()

    response = client.get("/api/diagnostics/devices/AABBCC")

    assert response.status_code == 200
    body = response.json()
    assert body["findings"][0]["id"] == "speaker_reachable"
    assert body["findings"][0]["evidence"]["ip"] == "192.168.1.79"


def test_unknown_device_is_404(client_and_service):
    client, service = client_and_service
    service.device_report.side_effect = LookupError("AABBCC")

    assert client.get("/api/diagnostics/devices/AABBCC").status_code == 404


def test_export_is_a_redacted_download(client_and_service):
    client, service = client_and_service
    service.device_report.return_value = _report()

    response = client.get("/api/diagnostics/devices/AABBCC/export")

    assert response.status_code == 200
    assert "attachment" in response.headers["content-disposition"]
    assert "192.168.1.79" not in response.text
    assert "192.x.x.79" in response.text
