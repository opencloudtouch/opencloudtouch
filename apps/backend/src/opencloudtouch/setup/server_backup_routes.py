"""Server-side speaker backups (Milestone 12). No download route: a backup holds
music-service credentials and stays on the server."""

from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from opencloudtouch.core.speaker_lock import EXCLUSIVE_RESPONSES, SHARED_RESPONSES
from opencloudtouch.setup.api_models import RestoreStepResponse, RestoreWizardResponse
from opencloudtouch.setup.server_backup import (
    BackupInfo,
    BackupTooLargeError,
    ServerBackupService,
)

router = APIRouter(prefix="/api/devices/{device_id}/backups", tags=["Recovery"])


def get_server_backup_service(request: Request) -> ServerBackupService:
    return request.app.state.server_backup_service


Backups = Annotated[ServerBackupService, Depends(get_server_backup_service)]


class ServerBackupResponse(BaseModel):
    id: str
    created_at: str
    size: int
    sha256: str
    file_count: int


def _response(info: BackupInfo) -> ServerBackupResponse:
    return ServerBackupResponse(
        id=info.id,
        created_at=info.created_at,
        size=info.size,
        sha256=info.sha256,
        file_count=len(info.files),
    )


def _not_found(exc: LookupError) -> HTTPException:
    return HTTPException(status_code=404, detail=f"Not found: {exc}")


@router.post(
    "",
    status_code=201,
    responses={**SHARED_RESPONSES, 413: {"description": "Backup too large"}},
)
async def create_backup(device_id: str, backups: Backups) -> ServerBackupResponse:
    """Read the speaker's settings and persistence over SSH and keep them on the server."""
    try:
        return _response(await backups.create(device_id))
    except LookupError as exc:
        raise _not_found(exc) from exc
    except BackupTooLargeError as exc:
        raise HTTPException(status_code=413, detail=f"Backup too large: {exc}") from exc


@router.get("")
async def list_backups(device_id: str, backups: Backups) -> list[ServerBackupResponse]:
    """The speaker's backups on the server, newest first (at most five are kept)."""
    try:
        return [_response(b) for b in backups.list(device_id)]
    except LookupError as exc:
        raise _not_found(exc) from exc


@router.delete("/{backup_id}", status_code=204)
async def delete_backup(device_id: str, backup_id: str, backups: Backups) -> None:
    try:
        backups.delete(device_id, backup_id)
    except LookupError as exc:
        raise _not_found(exc) from exc


@router.post("/{backup_id}/restore", responses=EXCLUSIVE_RESPONSES)
async def restore_backup(
    device_id: str, backup_id: str, backups: Backups
) -> RestoreWizardResponse:
    """Write OCT's setup files from the backup back to the speaker and reboot it."""
    try:
        result = await backups.restore(device_id, backup_id)
    except LookupError as exc:
        raise _not_found(exc) from exc
    return RestoreWizardResponse(
        success=result.success,
        restore_type=result.restore_type,
        steps=[
            RestoreStepResponse(
                name=getattr(s.name, "value", s.name),
                status=getattr(s.status, "value", s.status),
                message=s.message,
                error=s.error,
                duration_seconds=s.duration_seconds,
                message_code=s.message_code,
                message_params=s.message_params,
            )
            for s in result.steps
        ],
        device_rebooted=result.device_rebooted,
        total_duration_seconds=result.total_duration_seconds,
    )


def backup_root(db_path: str) -> Path:
    """Backups live next to the database, in OCT's data directory."""
    return Path(db_path).resolve().parent
