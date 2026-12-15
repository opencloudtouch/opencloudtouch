"""Library search on/off per media server (Settings, design round 3)."""

from dataclasses import asdict
from typing import Annotated, Literal
from urllib.parse import urlparse

from fastapi import APIRouter, Body, Query
from pydantic import BaseModel

from opencloudtouch.core.dependencies import DlnaServiceDep
from opencloudtouch.dlna.search_state import (
    RetestOutcome,
    SearchState,
    SearchStatus,
    UserChoice,
)
from opencloudtouch.dlna.service import SEARCH_FIELD_TIMEOUT

router = APIRouter(prefix="/api/dlna", tags=["dlna"])


class DlnaSearchStatus(BaseModel):
    """State of a server's library search, with the facts the UI texts need."""

    state: SearchState
    enabled: bool
    user_choice: UserChoice | None
    probed_at: str | None
    error_code: str | None
    failed_at: str | None
    timeout_seconds: float = SEARCH_FIELD_TIMEOUT


class DlnaSearchSetting(DlnaSearchStatus):
    server_id: str
    name: str
    host: str | None
    hidden: bool = False


class DlnaProbeStep(BaseModel):
    field: str
    result: Literal["passed", "slow", "error"]
    seconds: float


class DlnaRetestResponse(BaseModel):
    steps: list[DlnaProbeStep]
    outcome: RetestOutcome
    setting: DlnaSearchSetting


def search_status_model(status: SearchStatus) -> DlnaSearchStatus:
    data = asdict(status)
    data.pop("server_id")
    return DlnaSearchStatus(**data)


async def _setting(service: DlnaServiceDep, server_id: str) -> DlnaSearchSetting:
    server = await service.resolve(server_id)
    status = await service.search_status(server.id)
    return DlnaSearchSetting(
        server_id=server.id,
        name=server.name,
        host=urlparse(server.location).hostname,
        hidden=await service.is_hidden(server.id),
        **search_status_model(status).model_dump(),
    )


@router.get("/search-settings")
async def list_search_settings(
    service: DlnaServiceDep, discover: Annotated[bool, Query()] = False
) -> list[DlnaSearchSetting]:
    """Known media servers with their library search state; ``discover`` scans first."""
    servers = await service.get_servers() if discover else service.known_servers()
    return [await _setting(service, s.id) for s in servers]


@router.put("/servers/{server_id}/search")
async def set_search(
    server_id: str,
    service: DlnaServiceDep,
    enabled: Annotated[bool, Body(embed=True)],
) -> DlnaSearchSetting:
    """The user switches the library search on or off; saved at once."""
    server = await service.resolve(server_id)
    await service.set_search_choice(server.id, enabled=enabled)
    return await _setting(service, server.id)


@router.put("/servers/{server_id}/hidden")
async def set_hidden(
    server_id: str,
    service: DlnaServiceDep,
    hidden: Annotated[bool, Body(embed=True)],
) -> DlnaSearchSetting:
    """The user hides the server from the source dialog or shows it again."""
    server = await service.resolve(server_id)
    await service.set_hidden(server.id, hidden=hidden)
    return await _setting(service, server.id)


@router.post("/servers/{server_id}/search/retest")
async def retest_search(server_id: str, service: DlnaServiceDep) -> DlnaRetestResponse:
    """Run the small staggered test again (title, album, artist; 3 s each)."""
    server = await service.resolve(server_id)
    result = await service.retest_search(server)
    return DlnaRetestResponse(
        steps=[DlnaProbeStep(**asdict(s)) for s in result.steps],
        outcome=result.outcome,
        setting=await _setting(service, server.id),
    )
