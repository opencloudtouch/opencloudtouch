"""Diagnostics API: a device's read-only health report and its shareable export."""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from opencloudtouch.core.config import get_config
from opencloudtouch.core.dependencies import get_device_repo, get_device_state_manager
from opencloudtouch.diagnostics.service import (
    DeviceDiagnosticReport,
    DiagnosticsService,
    redact_report,
)

router = APIRouter(prefix="/api/diagnostics", tags=["diagnostics"])
_NOT_FOUND: dict[int | str, dict[str, Any]] = {404: {"description": "Device not found"}}


def get_diagnostics_service(request: Request) -> DiagnosticsService:
    return DiagnosticsService(
        get_device_repo(request),
        get_device_state_manager(request),
        oct_base_url=get_config().station_descriptor_base_url,
        marge=getattr(request.app.state, "marge_service", None),
    )


Service = Annotated[DiagnosticsService, Depends(get_diagnostics_service)]


async def _report(
    service: DiagnosticsService, device_id: str
) -> DeviceDiagnosticReport:
    try:
        return await service.device_report(device_id)
    except LookupError:
        raise HTTPException(status_code=404, detail=f"Device {device_id} not found")


@router.get(
    "/devices/{device_id}",
    response_model=DeviceDiagnosticReport,
    responses=_NOT_FOUND,
)
async def get_device_diagnosis(device_id: str, service: Service):
    """Diagnose one speaker from reads only (no writes, no automatic repair).

    A finding's ``status`` is ok, warning, problem or unknown; ``unknown`` means
    OCT could not observe it (for example the speaker did not answer), not a defect.
    """
    return await _report(service, device_id)


@router.get("/devices/{device_id}/export", responses=_NOT_FOUND)
async def export_device_diagnosis(device_id: str, service: Service) -> JSONResponse:
    """The same report for sharing: addresses masked, accounts and secrets removed,
    at most 64 KB."""
    report = await _report(service, device_id)
    return JSONResponse(
        redact_report(report),
        headers={
            "Content-Disposition": 'attachment; filename="oct-device-diagnosis.json"'
        },
    )


class SetLanguageRequest(BaseModel):
    ui_language: str | None = Field(
        None, description="OCT UI language (de, en, ...); English for any other"
    )


class SetLanguageResponse(BaseModel):
    """``language``: the speaker's language afterwards, null when it could not be read."""

    language: int | None
    changed: bool
    error: str | None = None


@router.post(
    "/devices/{device_id}/language",
    responses=_NOT_FOUND,
)
async def set_device_language(
    device_id: str, body: SetLanguageRequest, service: Service
) -> SetLanguageResponse:
    """Set the language of a speaker that has none (0 makes it wake into setup).

    A language the speaker already has is never changed. The write goes to the
    speaker's own ``POST /language`` and is read back.
    """
    try:
        result = await service.set_language(device_id, body.ui_language)
    except LookupError:
        raise HTTPException(status_code=404, detail=f"Device {device_id} not found")
    return SetLanguageResponse(
        language=result.value, changed=result.changed, error=result.error
    )
