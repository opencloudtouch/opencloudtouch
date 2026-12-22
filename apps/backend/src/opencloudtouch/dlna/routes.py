"""DLNA API routes."""

from dataclasses import asdict
from typing import Annotated, Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel, StringConstraints

from opencloudtouch.core.dependencies import DlnaServiceDep
from opencloudtouch.core.exceptions import raise_coded
from opencloudtouch.dlna.client import DlnaBrowseError
from opencloudtouch.dlna.errors import classify
from opencloudtouch.dlna.models import BrowsePage, DlnaItem, is_audio_item
from opencloudtouch.dlna.service import SearchKind

router = APIRouter(prefix="/api/dlna", tags=["dlna"])


class DlnaBrowseResponse(BaseModel):
    server_id: str
    object_id: str
    items: list[DlnaItem]
    starting_index: int
    number_returned: int
    total_matches: int | None
    next_index: int
    has_more: bool


class DlnaSearchResponse(DlnaBrowseResponse):
    """Merged first page per field; has_more is always false (no deep paging)."""

    more_hits: bool  # some field found more matches than it returned
    partial: bool  # some field failed or timed out; the others are shown


class DlnaPathEntry(BaseModel):
    object_id: str
    title: str


class DlnaObjectPath(BaseModel):
    server_id: str
    server_name: str
    object_id: str
    title: str
    is_container: bool
    path: list[DlnaPathEntry]


class DlnaAlbumRoot(BaseModel):
    object_id: str | None


class FirstChildAudio(BaseModel):
    first_child_is_audio: bool
    # Tells a subfolder from another non-audio item (cover image) in the save warning
    first_child_is_container: bool


class DlnaFolderPlayabilityEntry(BaseModel):
    object_id: str
    # unplayable: audio found and all of it FLAC the speaker cannot play;
    # unknown: no audio directly inside, too many children or the read failed.
    playability: Literal["playable", "unplayable", "unknown"]


class DlnaFolderPlayability(BaseModel):
    folders: list[DlnaFolderPlayabilityEntry]


class DlnaStartFailure(BaseModel):
    # unreadable_listing: the server answers the speaker's own read of the folder
    # with XML that is not well-formed (speaker error 1621, not reported);
    # unsupported_flac: only FLAC the speaker cannot play; unknown: neither found.
    cause: Literal["unreadable_listing", "unsupported_flac", "unknown"]


@router.get("/servers")
async def get_dlna_servers(service: DlnaServiceDep) -> list[dict]:
    """Discover DLNA media servers."""
    servers = await service.get_servers()
    return [asdict(server) for server in servers]


@router.get("/servers/{server_id}/browse")
async def browse_dlna_server(
    server_id: str,
    service: DlnaServiceDep,
    object_id: Annotated[str, Query(max_length=512)] = "0",
    starting_index: Annotated[int, Query(ge=0)] = 0,
    requested_count: Annotated[int, Query(ge=1, le=200)] = 50,
) -> DlnaBrowseResponse:
    """Browse one page of a media server folder."""
    try:
        page = await service.browse_page(
            server_id, object_id, starting_index, requested_count
        )
    except (LookupError, DlnaBrowseError) as exc:
        raise_coded(*classify(exc))
    return _page_response(server_id, object_id, page, starting_index, requested_count)


@router.get("/servers/{server_id}/search")
async def search_dlna_server(
    server_id: str,
    service: DlnaServiceDep,
    q: Annotated[
        str,
        StringConstraints(strip_whitespace=True, min_length=2, max_length=100),
        Query(),
    ],
    container_id: Annotated[str, Query(max_length=512)] = "0",
    kind: SearchKind = "all",
    # Kept for client compatibility; the search always returns the merged first page.
    starting_index: Annotated[int, Query(ge=0)] = 0,
    requested_count: Annotated[int, Query(ge=1, le=50)] = 50,
) -> DlnaSearchResponse:
    """Search title, artist and album in parallel (UPnP ContentDirectory Search)."""
    try:
        page = await service.search_page(server_id, q, kind, container_id)
    except (LookupError, DlnaBrowseError) as exc:
        raise_coded(*classify(exc))
    return DlnaSearchResponse(
        server_id=server_id,
        object_id=container_id,
        items=page.items,
        starting_index=0,
        number_returned=page.number_returned,
        total_matches=page.total_matches,
        next_index=page.number_returned,
        has_more=False,
        more_hits=page.more_hits,
        partial=page.partial,
    )


def _page_response(
    server_id: str,
    object_id: str,
    page: BrowsePage,
    starting_index: int,
    requested_count: int,
) -> DlnaBrowseResponse:
    next_index = starting_index + page.number_returned
    # number_returned also counts filtered-out items, so clients must use has_more.
    has_more = (
        next_index < page.total_matches
        if page.total_matches is not None
        else page.number_returned >= requested_count
    )
    return DlnaBrowseResponse(
        server_id=server_id,
        object_id=object_id,
        items=page.items,
        starting_index=starting_index,
        number_returned=page.number_returned,
        total_matches=page.total_matches,
        next_index=next_index,
        has_more=has_more,
    )


@router.get("/servers/{server_id}/first-child-audio")
async def first_child_audio(
    server_id: str,
    service: DlnaServiceDep,
    object_id: Annotated[str, Query(max_length=512)],
) -> FirstChildAudio:
    """Tell whether a folder starts with an audio item (playable as preset)."""
    try:
        first = await service.first_child(server_id, object_id)
        return FirstChildAudio(
            first_child_is_audio=first is not None and is_audio_item(first),
            first_child_is_container=first is not None and first.is_container,
        )
    except (LookupError, DlnaBrowseError) as exc:
        raise_coded(*classify(exc))


@router.get("/servers/{server_id}/folder-playability")
async def folder_playability(
    server_id: str,
    service: DlnaServiceDep,
    object_id: Annotated[
        list[Annotated[str, StringConstraints(max_length=512)]],
        Query(min_length=1, max_length=50),
    ],
) -> DlnaFolderPlayability:
    """Whether folders hold only FLAC the speaker cannot play (album rows)."""
    try:
        verdicts = await service.folder_playability(server_id, object_id)
    except LookupError as exc:
        raise_coded(*classify(exc))
    return DlnaFolderPlayability(
        folders=[
            DlnaFolderPlayabilityEntry(object_id=oid, playability=value)
            for oid, value in verdicts.items()
        ]
    )


@router.get("/servers/{server_id}/objects/path")
async def get_dlna_object_path(
    server_id: str,
    service: DlnaServiceDep,
    object_id: Annotated[str, Query(min_length=1, max_length=512)],
) -> DlnaObjectPath:
    """Ancestor folders of a saved object, read live (edit prefill)."""
    try:
        found = await service.get_object_path(server_id, object_id)
    except (LookupError, DlnaBrowseError) as exc:
        raise_coded(*classify(exc))
    return DlnaObjectPath(
        server_id=server_id,
        server_name=found.server_name,
        object_id=found.item.id,
        title=found.item.title,
        is_container=found.item.is_container,
        path=[DlnaPathEntry(object_id=a.id, title=a.title) for a in found.ancestors],
    )


@router.get("/servers/{server_id}/album-root")
async def get_dlna_album_root(server_id: str, service: DlnaServiceDep) -> DlnaAlbumRoot:
    """Locate the folder holding a server's albums (album view link)."""
    try:
        return DlnaAlbumRoot(object_id=await service.find_album_root(server_id))
    except (LookupError, DlnaBrowseError) as exc:
        raise_coded(*classify(exc))


@router.get("/servers/{server_id}/start-failure")
async def start_failure(
    server_id: str,
    service: DlnaServiceDep,
    object_id: Annotated[str, Query(min_length=1, max_length=512)],
    is_container: bool,
) -> DlnaStartFailure:
    """Why the speaker could not start a folder or track (read after it gave up)."""
    try:
        cause = await service.start_failure_cause(server_id, object_id, is_container)
    except LookupError as exc:
        raise_coded(*classify(exc))
    return DlnaStartFailure(cause=cause)
