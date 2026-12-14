"""Marge (streaming.bose.com) account sync routes."""

import logging
from datetime import datetime
from typing import Annotated
from xml.etree import ElementTree as ET

from defusedxml.ElementTree import ParseError
from defusedxml.ElementTree import fromstring as parse_xml_string
from fastapi import APIRouter, Depends, Request
from fastapi.responses import Response

from opencloudtouch.core.dependencies import (
    get_marge_service,
    get_stereo_pair_service,
)
from opencloudtouch.core.logging import clip_for_log
from opencloudtouch.core.source_types import BASE_SOURCES
from opencloudtouch.marge.service import MargeService
from opencloudtouch.migrations.service import SpeakerMigrationService
from opencloudtouch.recents.models import RecentPlay, recent_item_type
from opencloudtouch.stereo_pairs.repository import DeviceAlreadyPairedError
from opencloudtouch.stereo_pairs.service import StereoPairService, UnknownDeviceError
from opencloudtouch.stereo_pairs.xml import (
    EMPTY_GROUP_XML,
    GROUP_DELETED_XML,
    GROUP_TEARDOWN_XML,
    MARGE_ERROR_DEVICE_IN_GROUP,
    MARGE_ERROR_INVALID_REQUEST,
    MARGE_ERROR_UNKNOWN_DEVICE,
    InvalidGroupError,
    build_error_xml,
    build_group_xml,
    parse_group_request,
)
from opencloudtouch.marge.xml_builder import (
    build_streaming_account_xml,
    build_preset_response_xml,
    build_recent_response_xml,
    build_recents_response_xml,
    stored_music_source_element,
)

logger = logging.getLogger(__name__)

router = APIRouter(tags=["marge"])

_MEDIA_XML = "application/xml"
_MEDIA_STREAMING_XML = "application/vnd.bose.streaming-v1.2+xml"


def _xml_response(
    element: ET.Element, media_type: str = _MEDIA_XML, status_code: int = 200
) -> Response:
    """Serialize an ElementTree element to a FastAPI XML Response.

    Args:
        element: Root XML element to serialize
        media_type: MIME type for the response (default: application/xml)

    Returns:
        FastAPI Response with UTF-8 encoded XML content
    """
    content = ET.tostring(element, encoding="utf-8", xml_declaration=True)
    return Response(content=content, media_type=media_type, status_code=status_code)


# =============================================================================
# Streaming Endpoints (streaming.bose.com compatibility)
# =============================================================================


@router.post("/streaming/support/power_on")
@router.put("/streaming/support/power_on")
async def streaming_power_on() -> Response:
    """Device boot notification via streaming endpoint.

    SoundTouch devices call this on power-on to notify the server.
    The device data is in the XML body with device ID, serial number,
    firmware version, IP address, and diagnostic data.

    Returns:
        200 OK (acknowledgement)
    """
    logger.info("[MARGE/STREAMING] Device powered on via streaming endpoint")

    return Response(
        status_code=200, media_type="application/vnd.bose.streaming-v1.2+xml"
    )


@router.get("/streaming/sourceproviders")
async def streaming_sourceproviders() -> Response:
    """Get available source providers.

    Returns list of streaming source providers like TUNEIN, SPOTIFY, etc.

    Returns:
        XML Response with <sourceProviders> structure
    """
    logger.info("[MARGE/STREAMING] Get sourceproviders")

    root = ET.Element("sourceProviders")
    for src in BASE_SOURCES:
        elem = ET.SubElement(root, "sourceprovider")
        elem.set("id", src.streaming_id)
        ET.SubElement(elem, "createdOn").text = src.created_on
        ET.SubElement(elem, "name").text = src.source_type
        ET.SubElement(elem, "updatedOn").text = src.created_on

    return _xml_response(root, _MEDIA_STREAMING_XML)


def _set_token_header(response: Response, name: str, token: str) -> None:
    """The speaker looks the header up case-sensitively, so keep the exact name.

    Needs uvicorn ``http="h11"``; the httptools protocol lowercases header names.
    """
    response.raw_headers.append((name.encode("latin-1"), token.encode("latin-1")))


def _migration_service(request: Request) -> SpeakerMigrationService | None:
    return getattr(request.app.state, "speaker_migration_service", None)


@router.get("/streaming/account/{account_id}/full")
async def streaming_full_account(
    account_id: str,
    request: Request,
    marge: Annotated[MargeService, Depends(get_marge_service)],
    migrations: Annotated[
        SpeakerMigrationService | None, Depends(_migration_service)
    ] = None,
) -> Response:
    """Account sync the speaker requests at boot, answered in the ``<account>`` shape.

    Several speakers may share one account and the request carries no device id,
    so the caller is matched by its IP against the devices of the account and the
    answer holds exactly that device. A speaker takes the first listed device's
    presets and leaves the account on an empty list (T35/T47), so an unmatched
    caller gets HTTP 503 with an empty body: the speaker stays unchanged and
    retries later (T48).
    """
    client_ip = request.client.host if request.client else None
    logger.info(
        "[MARGE/STREAMING] Full account sync for account %s",
        clip_for_log(account_id, 64),
    )

    device_id, refresh = await marge.resolve_caller(
        account_id, client_ip, request.headers.get("authorization")
    )
    if not device_id:
        logger.warning(
            "[MARGE/STREAMING] No device of account %s at %s - answering 503",
            clip_for_log(account_id, 64),
            client_ip,
        )
        if client_ip:
            marge.note_unmatched(client_ip, account_id)
        return Response(status_code=503)
    if client_ip:
        marge.clear_unmatched(client_ip)

    presets, recents = await marge.get_full_account(device_id)
    stored = await marge.list_sources(account_id)
    # Version 0 keeps the old provider ids (decision 20, T14b).
    version = (await migrations.status(device_id))[0] if migrations else 0
    logger.info(
        "[MARGE/STREAMING] Returning %d presets, %d recents, %d stored sources "
        "for device %s (account %s, migration v%d)",
        len(presets),
        len(recents),
        len(stored),
        device_id,
        clip_for_log(account_id, 64),
        version,
    )
    response = _xml_response(
        build_streaming_account_xml(
            account_id,
            device_id,
            presets,
            recents,
            stored,
            version >= 1,
            await marge.device_name(device_id),
        ),
        _MEDIA_STREAMING_XML,
    )
    if refresh:
        _set_token_header(response, "Refresh", refresh)
    return response


@router.post("/v1/scmudc/{device_id}")
async def scmudc_reporting(device_id: str) -> Response:
    """Device reporting/telemetry endpoint.

    Devices periodically call this to report status/telemetry data.
    We acknowledge but don't process the data.

    Args:
        device_id: Device MAC address

    Returns:
        200 OK
    """
    logger.debug("[SCMUDC] Report from device %s", device_id)

    return Response(status_code=200)


# =============================================================================
# Auth-server info (requested at boot and before music-service playback)
# =============================================================================


@router.get("/streaming/device/{device_id}/streaming_token")
async def streaming_token(device_id: str) -> Response:
    """Auth-server info (firmware ``MargeClient::AuthServerInfoRequest``, GAP-12).

    The callback reads only the status and the ``Authorization`` header, never the body.
    The speaker stores the value unchecked and sends it back as ``Authorization`` when it
    refreshes a Spotify or Amazon login. It also logs the value: never put a secret here.
    """
    logger.info("[MARGE] Auth-server info requested by %s", clip_for_log(device_id, 64))
    response = Response(status_code=200)
    _set_token_header(response, "Authorization", "opencloudtouch")
    return response


# ---------------------------------------------------------------------------
# Stereo pair groups (speaker -> OCT). The shapes were checked against captures
# of real speakers.
# ---------------------------------------------------------------------------

StereoPairServiceDep = Annotated[StereoPairService, Depends(get_stereo_pair_service)]


def _log_group_call(request: Request, status_code: int, body: bytes = b"") -> None:
    logger.info(
        "[MARGE/GROUP] %s %s -> %d request=%s",
        request.method,
        request.url.path,
        status_code,
        clip_for_log(body.decode("utf-8", errors="replace")),
    )


def _group_response(body: bytes, status_code: int = 200) -> Response:
    return Response(
        content=body, media_type=_MEDIA_STREAMING_XML, status_code=status_code
    )


def _group_error(code: str, message: str) -> Response:
    return _group_response(build_error_xml(code, message), 400)


MargeServiceDep = Annotated[MargeService, Depends(get_marge_service)]


@router.post("/streaming/account/{account_id}/device/", include_in_schema=False)
async def add_device(
    account_id: str, request: Request, marge: MargeServiceDep
) -> Response:
    """Speaker registers itself; the 201 carries its Marge token as ``Credentials``."""
    try:
        root = parse_xml_string(await request.body())
    except (ParseError, ValueError):
        return Response(status_code=400)
    device_id = root.get("deviceid")
    if root.tag != "device" or not device_id:
        return Response(status_code=400)
    token = await marge.issue_token(device_id)
    if not token:
        return Response(status_code=404)
    logger.info(
        "[MARGE/DEVICE] AddDevice %s in account %s",
        clip_for_log(device_id, 64),
        clip_for_log(account_id, 64),
    )
    response = Response(status_code=201)
    _set_token_header(response, "Credentials", token)
    return response


@router.put(
    "/streaming/account/{account_id}/device/{device_id}", include_in_schema=False
)
async def rename_device(
    account_id: str, device_id: str, request: Request, marge: MargeServiceDep
) -> Response:
    """Speaker rename: the speaker stores a new name only after a 200 from here."""
    body = await request.body()
    logger.info(
        "[MARGE/DEVICE] PUT %s request=%s",
        request.url.path,
        clip_for_log(body.decode("utf-8", errors="replace")),
    )
    try:
        root = parse_xml_string(body)
    except (ParseError, ValueError):
        return Response(status_code=400)
    name = (root.findtext("name") or "").strip()
    if root.tag != "device" or not name or root.get("deviceid", device_id) != device_id:
        return Response(status_code=400)
    if not await marge.rename_device(device_id, name):
        return Response(status_code=404)
    device = ET.Element("device", {"deviceid": device_id})
    ET.SubElement(device, "name").text = name
    ET.SubElement(device, "macaddress").text = device_id
    return _xml_response(device, _MEDIA_STREAMING_XML)


@router.put(
    "/streaming/account/{account_id}/device/{device_id}/preset/{slot}",
    include_in_schema=False,
)
async def put_device_preset(
    account_id: str, device_id: str, slot: int, request: Request, marge: MargeServiceDep
) -> Response:
    """Speaker stored a preset on its own: take it over and echo the stored entry."""
    body = await request.body()
    logger.info(
        "[MARGE/PRESET] PUT %s request=%s",
        request.url.path,
        clip_for_log(body.decode("utf-8", errors="replace")),
    )
    try:
        root = parse_xml_string(body)
    except (ParseError, ValueError):
        return Response(status_code=400)
    location = (root.findtext("location") or "").strip()
    name = (root.findtext("name") or root.findtext("username") or "").strip()
    if root.tag != "preset" or not location or not 1 <= slot <= 6:
        return Response(status_code=400)
    # shortcut: the STORED_MUSIC callback body is not captured yet, so the account
    # is read from sourceaccount or sourceAccount; pin the element once captured.
    account = (
        root.findtext("sourceaccount") or root.findtext("sourceAccount") or ""
    ).strip()
    stored = await marge.store_preset(
        device_id,
        slot,
        (root.findtext("sourceid") or "").strip(),
        name,
        location,
        account or None,
        (root.findtext("containerArt") or "").strip() or None,
    )
    return _xml_response(build_preset_response_xml(stored), _MEDIA_STREAMING_XML)


@router.delete(
    "/streaming/account/{account_id}/device/{device_id}/preset/{slot}",
    include_in_schema=False,
)
async def delete_device_preset(
    account_id: str, device_id: str, slot: int, marge: MargeServiceDep
) -> Response:
    """Speaker removed a preset (also sent before it overwrites a duplicate)."""
    logger.info(
        "[MARGE/PRESET] DELETE device %s slot %d", clip_for_log(device_id, 64), slot
    )
    if not 1 <= slot <= 6:
        return Response(status_code=400)
    await marge.delete_preset(device_id, slot)
    return Response(status_code=200)


@router.get(
    "/streaming/account/{account_id}/device/{device_id}/recents",
    include_in_schema=False,
)
async def get_device_recents(
    account_id: str, device_id: str, marge: MargeServiceDep
) -> Response:
    """The speaker reads its recents back after reporting one."""
    recents = await marge.get_recents(device_id)
    stored = await marge.list_sources(account_id)
    return _xml_response(
        build_recents_response_xml(recents, stored), _MEDIA_STREAMING_XML
    )


@router.delete(
    "/streaming/account/{account_id}/device/{device_id}/recent/{recent_id}",
    include_in_schema=False,
)
async def delete_device_recent(
    account_id: str, device_id: str, recent_id: int, marge: MargeServiceDep
) -> Response:
    """Speaker deleted a recent (GAP-10); unknown ids still answer 200."""
    removed = await marge.delete_recent(device_id, recent_id)
    logger.info(
        "[MARGE/RECENT] DELETE device %s recent %d (removed=%s)",
        clip_for_log(device_id, 64),
        recent_id,
        removed,
    )
    return Response(status_code=200)


@router.delete(
    "/streaming/account/{account_id}/device/{device_id}", include_in_schema=False
)
async def remove_device(account_id: str, device_id: str) -> Response:
    """Speaker left the account (RemoveDevice, path a hypothesis, GAP-10).

    Acknowledged only: OCT keeps the speaker's presets, recents and sources, because
    removing a speaker from OCT is the owner's decision.
    """
    logger.warning(
        "[MARGE/DEVICE] Speaker %s reports it left account %s; OCT data kept",
        clip_for_log(device_id, 64),
        clip_for_log(account_id, 64),
    )
    return Response(status_code=200)


@router.post("/streaming/support/customersupport", include_in_schema=False)
async def customer_support_upload(request: Request) -> Response:
    """Speaker's support upload (pushCustomerSupportInfoToMarge): accepted, discarded.

    The body holds MAC addresses and network details, so only its size is logged.
    """
    size = len(await request.body())
    logger.info("[MARGE/SUPPORT] Customer support upload of %d bytes discarded", size)
    return Response(status_code=200)


@router.post(
    "/streaming/account/{account_id}/device/{device_id}/recent", include_in_schema=False
)
async def add_device_recent(
    account_id: str,
    device_id: str,
    request: Request,
    marge: Annotated[MargeService, Depends(get_marge_service)],
) -> Response:
    """Store what the speaker just played; answers 201 with the stored recent."""
    body = await request.body()
    logger.info(
        "[MARGE/RECENT] POST %s request=%s",
        request.url.path,
        clip_for_log(body.decode("utf-8", errors="replace")),
    )
    try:
        root = parse_xml_string(body)
    except (ParseError, ValueError):
        return Response(status_code=400)
    if root.tag != "recent" or not (root.findtext("location") or "").strip():
        return Response(status_code=400)
    source_id = (root.findtext("sourceid") or "").strip()
    played_at = None
    raw_time = (root.findtext("lastplayedat") or "").strip()
    if raw_time:
        try:
            played_at = datetime.fromisoformat(raw_time.replace("Z", "+00:00"))
        except ValueError:
            played_at = None  # shortcut: unparsable time falls back to "now"
    source, source_account = await marge.recent_source(device_id, source_id)
    location = (root.findtext("location") or "").strip()
    stored = await marge.add_recent(
        RecentPlay(
            device_id=device_id,
            source=source,
            location=location,
            name=(root.findtext("name") or "").strip(),
            played_at=played_at,
            source_account=source_account,
            item_type=recent_item_type(
                source, location, (root.findtext("contentItemType") or "").strip()
            ),
        )
    )
    return _xml_response(
        build_recent_response_xml(stored), _MEDIA_STREAMING_XML, status_code=201
    )


@router.post("/streaming/account/{account_id}/group/")
@router.post("/streaming/account/{account_id}/group", include_in_schema=False)
async def create_device_group(
    account_id: str, request: Request, stereo: StereoPairServiceDep
) -> Response:
    """Create a speaker group (stereo pair); idempotent for the same composition."""
    body = await request.body()
    try:
        pair = await stereo.marge_create(parse_group_request(body))
    except DeviceAlreadyPairedError as exc:
        logger.warning("[MARGE/GROUP] Cannot create group: %s", clip_for_log(str(exc)))
        _log_group_call(request, 400, body)
        return _group_error(MARGE_ERROR_DEVICE_IN_GROUP, str(exc))
    except InvalidGroupError as exc:
        logger.warning(
            "[MARGE/GROUP] Invalid group request: %s", clip_for_log(str(exc))
        )
        _log_group_call(request, 400, body)
        return _group_error(MARGE_ERROR_INVALID_REQUEST, str(exc))
    _log_group_call(request, 201, body)
    response = _group_response(build_group_xml(pair), 201)
    # same form as the reference Marge server (it omits the /streaming prefix)
    response.headers["Location"] = (
        f"{str(request.base_url).rstrip('/')}/account/{account_id}/group/{pair.id}"
    )
    return response


@router.get("/streaming/account/{account_id}/device/{device_id}/group/")
@router.get(
    "/streaming/account/{account_id}/device/{device_id}/group", include_in_schema=False
)
async def get_device_group(
    account_id: str, device_id: str, request: Request, stereo: StereoPairServiceDep
) -> Response:
    """Return the group of a device, or an empty <group/> if it is not in one."""
    try:
        pair = await stereo.get_for_device(device_id)
    except UnknownDeviceError:
        _log_group_call(request, 400)
        return _group_error(MARGE_ERROR_UNKNOWN_DEVICE, "Device does not exist")
    _log_group_call(request, 200)
    if pair is None:
        return _group_response(EMPTY_GROUP_XML)
    return _group_response(build_group_xml(pair))


@router.put("/streaming/account/{account_id}/group/{group_id}")
@router.post(
    "/streaming/account/{account_id}/group/{group_id}", include_in_schema=False
)
async def update_device_group(
    account_id: str, group_id: int, request: Request, stereo: StereoPairServiceDep
) -> Response:
    """Rename a group (the only field a speaker updates)."""
    body = await request.body()
    try:
        pair = await stereo.marge_rename(group_id, parse_group_request(body).name)
    except InvalidGroupError as exc:
        _log_group_call(request, 400, body)
        return _group_error(MARGE_ERROR_INVALID_REQUEST, str(exc))
    if pair is None:
        _log_group_call(request, 400, body)
        return _group_error(MARGE_ERROR_UNKNOWN_DEVICE, "Group does not exist")
    _log_group_call(request, 200, body)
    return _group_response(build_group_xml(pair))


@router.delete("/streaming/account/{account_id}/group/{group_id}")
async def delete_device_group(
    account_id: str, group_id: int, request: Request, stereo: StereoPairServiceDep
) -> Response:
    """Dissolve a group. Idempotent: an unknown id is also a success."""
    await stereo.marge_dissolve(group_id)
    _log_group_call(request, 200)
    return _group_response(GROUP_DELETED_XML)


@router.delete("/streaming/account/{account_id}/group/", include_in_schema=False)
@router.delete("/streaming/account/{account_id}/group", include_in_schema=False)
async def teardown_account_groups(account_id: str, request: Request) -> Response:
    """Acknowledge a speaker's own group teardown (no group id in the path).

    OCT dissolves groups through its own API and keeps the state itself, so the
    speaker's report only needs a success answer.
    """
    _log_group_call(request, 200)
    return _group_response(GROUP_TEARDOWN_XML)


@router.get(
    "/streaming/account/{account_id}/provider_settings", include_in_schema=False
)
async def get_provider_settings(account_id: str) -> Response:
    """Static provider settings, same document as the reference Marge servers."""
    root = ET.Element("providerSettings")
    for key, value, provider in (
        ("ELIGIBLE_FOR_TRIAL", "false", "14"),
        ("STREAMING_QUALITY", "2", "15"),
    ):
        setting = ET.SubElement(root, "providerSetting")
        ET.SubElement(setting, "boseId").text = account_id
        ET.SubElement(setting, "keyName").text = key
        ET.SubElement(setting, "value").text = value
        ET.SubElement(setting, "providerId").text = provider
    return _xml_response(root, _MEDIA_STREAMING_XML)


_MAX_SOURCE_BODY = 16 * 1024
_MAX_SOURCE_NAME = 64


@router.post("/streaming/account/{account_id}/source", include_in_schema=False)
async def add_account_source(
    account_id: str, request: Request, marge: MargeServiceDep
) -> Response:
    """Speaker registers a media server (setMusicServiceAccount, T11); answers 201."""
    body = await request.body()
    if len(body) > _MAX_SOURCE_BODY:
        return Response(status_code=413)
    try:
        root = parse_xml_string(body)
    except (ParseError, ValueError):
        return Response(status_code=400)
    username = (root.findtext("username") or "").strip()
    name = (root.findtext("sourcename") or "").strip()
    # The provider id is not checked: the speaker may send the text INVALID_SOURCE.
    if (
        root.tag != "source"
        or not username.endswith("/0")
        or len(username) <= 2
        or not name
        or len(name) > _MAX_SOURCE_NAME
    ):
        return Response(status_code=400)
    source = await marge.add_source(account_id, username[:-2], name)
    if source is None:
        logger.warning("[MARGE/SOURCE] POST for unknown account")
        return Response(status_code=404)
    # Answer shape of decision 11.
    el = ET.Element("source")
    ET.SubElement(el, "sourceID").text = str(source.source_id)
    ET.SubElement(el, "sourceProviderID").text = "7"
    ET.SubElement(el, "createdOn").text = source.created_at.isoformat()
    ET.SubElement(el, "updatedOn").text = source.updated_at.isoformat()
    response = _xml_response(el, _MEDIA_STREAMING_XML, status_code=201)
    response.headers["METHOD_NAME"] = "addSource"
    return response


@router.delete(
    "/streaming/account/{account_id}/source/{source_id}", include_in_schema=False
)
async def remove_account_source(
    account_id: str, source_id: int, marge: MargeServiceDep
) -> Response:
    """Speaker removes a media server; unknown ids still answer 200."""
    await marge.remove_source(account_id, source_id)
    return Response(status_code=200, headers={"METHOD_NAME": "removeSource"})


@router.get("/streaming/account/{account_id}/sources", include_in_schema=False)
async def list_account_sources(
    account_id: str,
    request: Request,
    marge: MargeServiceDep,
    migrations: Annotated[
        SpeakerMigrationService | None, Depends(_migration_service)
    ] = None,
) -> Response:
    """The account's stored media-server sources, provider id as in ``/full``.

    The sources belong to the account; only the provider id depends on the
    calling device's migration version, so an unmatched caller gets version 0.
    """
    client_ip = request.client.host if request.client else None
    device_id, _ = await marge.resolve_caller(
        account_id, client_ip, request.headers.get("authorization")
    )
    version = (await migrations.status(device_id))[0] if migrations and device_id else 0
    root = ET.Element("sources")
    for source in await marge.list_sources(account_id):
        stored_music_source_element(root, source, version >= 1)
    return _xml_response(root, _MEDIA_STREAMING_XML)


# Registered last: every /streaming call not served above (GAP-10).
@router.api_route(
    "/streaming/{path:path}",
    methods=["GET", "POST", "PUT", "DELETE", "PATCH"],
    include_in_schema=False,
)
async def unserved_streaming_call(path: str, request: Request) -> Response:
    """Answer 404 (the firmware treats it as a handled failure) and leave a trace."""
    size = len(await request.body())
    logger.warning(
        "[MARGE] Unserved firmware call %s %s (%d bytes body)",
        request.method,
        clip_for_log(request.url.path, 200),
        size,
    )
    return Response(status_code=404)
