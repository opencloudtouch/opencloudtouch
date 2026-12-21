"""Per-speaker media server routes; every state is read live from the speaker."""

from typing import Annotated, Literal
from urllib.parse import urlparse

from fastapi import APIRouter, Query, Response
from pydantic import BaseModel

from opencloudtouch.core import error_codes
from opencloudtouch.core.dependencies import (
    DlnaNativeServiceDep,
    DlnaServiceDep,
    SpeakerMigrationServiceDep,
)
from opencloudtouch.core.exceptions import raise_coded
from opencloudtouch.dlna.models import DlnaServer
from opencloudtouch.dlna.native_service import NativeState
from opencloudtouch.dlna.search_routes import DlnaSearchStatus, search_status_model

router = APIRouter(prefix="/api/dlna/native", tags=["dlna"])


class NativeServer(BaseModel):
    server_id: str
    name: str
    state: Literal["not_enabled", "ready", "unavailable", "pending"]
    discovered: bool
    # Two servers on one host hide each other in the speaker (decision 22).
    host: str | None
    # Search probe (B2a): False = no library search, None = not probed yet.
    search: bool | None = None
    # Why the library search is on or off (design round 3); None when not discovered.
    search_status: DlnaSearchStatus | None = None


class NativeServerList(BaseModel):
    servers: list[NativeServer]
    migration_failed: bool
    migration_reason: str | None
    # Live from the speaker: False = it has no OCT account, so no server can be set up
    # there yet; None = the speaker could not be asked.
    speaker_has_account: bool | None = None


def _discovered(
    server: DlnaServer,
    state: NativeState,
    search: bool | None = None,
    search_status: DlnaSearchStatus | None = None,
) -> NativeServer:
    return NativeServer(
        server_id=server.id,
        name=server.name,
        state=state.value,
        discovered=True,
        host=urlparse(server.location).hostname,
        search=search,
        search_status=search_status,
    )


def _undiscovered(
    udn: str, state: NativeState, name: str | None = None
) -> NativeServer:
    return NativeServer(
        server_id=udn, name=name or udn, state=state.value, discovered=False, host=None
    )


@router.get("")
async def list_native_servers(
    native: DlnaNativeServiceDep,
    dlna: DlnaServiceDep,
    migrations: SpeakerMigrationServiceDep,
    device_id: Annotated[str, Query()],
    discover: Annotated[bool, Query()] = True,
) -> NativeServerList:
    """Discovered servers plus registered ones, with live states (decision 32).

    ``discover=false`` skips the SSDP scan and uses the servers already known.
    """
    states = {
        k.lower(): (k, v) for k, v in (await native.read_states(device_id)).items()
    }
    servers = []
    known = await dlna.get_servers() if discover else dlna.known_servers()
    for server in known:
        _, state = states.pop(server.id.lower(), (None, NativeState.NOT_ENABLED))
        status = await dlna.search_status(server.id)
        # search: the effective on/off (the user's choice included); None = not probed yet
        search = None if status.state == "untested" else status.enabled
        servers.append(_discovered(server, state, search, search_status_model(status)))
    # Not discovered (yet): the speaker's own name beats the bare UDN.
    names = await native.display_names(device_id) if states else {}
    servers += [
        _undiscovered(udn, state, names.get(udn.lower()))
        for udn, state in states.values()
    ]
    _, last_error = await migrations.status(device_id)
    return NativeServerList(
        servers=servers,
        migration_failed=last_error is not None,
        migration_reason=last_error,
        speaker_has_account=await native.speaker_has_account(device_id),
    )


@router.put("/{device_id}/servers/{server_id}")
async def enable_native_server(
    device_id: str,
    server_id: str,
    native: DlnaNativeServiceDep,
    dlna: DlnaServiceDep,
) -> NativeServer:
    """Register a server on the speaker; UNAVAILABLE is a state, not an error."""
    found = next(
        (s for s in await dlna.get_servers() if s.id.lower() == server_id.lower()),
        None,
    )
    if found is not None:
        state = await native.enable(device_id, found.id, found.name)
        dlna.probe_in_background(found)  # a new setup probes the search again (B2a)
        return _discovered(found, state)
    # Not discovered: only an already registered server may be enabled again.
    udn = next(
        (
            u
            for u in await native.read_states(device_id)
            if u.lower() == server_id.lower()
        ),
        None,
    )
    if udn is None:
        raise_coded(
            404, error_codes.DLNA_SERVER_NOT_FOUND, f"Unknown server {server_id}"
        )
    return _undiscovered(udn, await native.enable(device_id, udn, udn))


@router.delete("/{device_id}/servers/{server_id}", status_code=204)
async def remove_native_server(
    device_id: str,
    server_id: str,
    native: DlnaNativeServiceDep,
    force: Annotated[bool, Query()] = False,
) -> Response:
    """Remove a server; 409 with the live slot list unless ``force`` (decision 29)."""
    await native.remove(device_id, server_id, force)
    return Response(status_code=204)
