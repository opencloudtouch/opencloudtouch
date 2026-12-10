"""Account pairing service for SoundTouch devices.

Ensures the device has a margeAccountUUID. Without it, the device
cannot sync presets with the Marge server and preset playback fails
with INVALID_SOURCE (GitHub Issue #167).

The UUID is read via GET :8090/info and set with the firmware's own
POST :8090/setMargeAccount (GAP-03): the speaker then registers itself at
OCT (AddDevice), stores the returned token and persists its account state.
OCT never writes BoseApp's SystemConfigurationDB.xml.
"""

import asyncio
import hashlib
import logging
from dataclasses import dataclass
from typing import Optional
from xml.sax.saxutils import escape as xml_escape

import httpx
from defusedxml import ElementTree as ET

from opencloudtouch.core.logging import clip_for_log
from opencloudtouch.discovery import SOUNDTOUCH_HTTP_PORT as _DEFAULT_DEVICE_HTTP_PORT

logger = logging.getLogger(__name__)

_INFO_TIMEOUT = 5.0
_PAIR_TIMEOUT = 15.0
# How long the speaker gets to finish AddDevice + /full and report the account in /info.
_PAIR_SETTLE_SECONDS = 30.0
_PAIR_POLL_SECONDS = 1.0
# The firmware requires a non-empty userAuthToken; OCT's AddDevice does not check it.
_USER_AUTH_TOKEN = "opencloudtouch"


@dataclass
class AccountPairingResult:
    """Result of an account pairing attempt."""

    success: bool
    had_uuid: bool
    uuid: str = ""
    message: str = ""
    error: Optional[str] = None
    uuid_source: str = "unknown"


def _normalize_device_id(device_id: str) -> str:
    """Normalize and validate a device MAC for stable UUID derivation."""
    normalized = device_id.replace(":", "").replace("-", "").upper()
    if len(normalized) != 12 or any(c not in "0123456789ABCDEF" for c in normalized):
        raise ValueError("device_id must be a 12-digit hexadecimal MAC address")
    return normalized


def _generate_account_uuid(device_id: str) -> str:
    """Derive a reproducible seven-digit account UUID from the device MAC."""
    normalized = _normalize_device_id(device_id)
    digest = hashlib.sha256(normalized.encode("ascii")).hexdigest()
    return str(1_000_000 + int(digest, 16) % 9_000_000)


def is_valid_account_uuid(uuid: str) -> bool:
    """Check if UUID matches Bose 7-digit format (digits only, ≥7 chars)."""
    return bool(uuid) and uuid.isdigit() and len(uuid) >= 7


async def check_marge_account_uuid(
    device_ip: str,
    device_port: int = _DEFAULT_DEVICE_HTTP_PORT,
    *,
    raise_on_error: bool = False,
) -> Optional[str]:
    """Check if device has a margeAccountUUID via GET /info.

    Args:
        device_ip: Device IP address
        device_port: Device HTTP API port (default 8090)

    Returns:
        The UUID string if present and non-empty, None otherwise
    """
    url = f"http://{device_ip}:{device_port}/info"  # NOSONAR — Bose devices only support HTTP
    try:
        async with httpx.AsyncClient(timeout=_INFO_TIMEOUT) as client:
            resp = await client.get(url)
            resp.raise_for_status()
    except (httpx.HTTPError, httpx.TimeoutException) as e:
        logger.warning(
            "Cannot read /info from %s: %s",
            clip_for_log(device_ip, 64),
            clip_for_log(str(e), 200),
        )
        if raise_on_error:
            raise
        return None

    try:
        root = ET.fromstring(resp.text)
    except ET.ParseError:
        logger.warning("Invalid XML from %s/info", clip_for_log(device_ip, 64))
        if raise_on_error:
            raise
        return None

    elem = root.find("margeAccountUUID")
    if elem is None or not elem.text or not elem.text.strip():
        return None

    uuid = elem.text.strip()
    if not is_valid_account_uuid(uuid):
        logger.warning(
            "Device %s has invalid margeAccountUUID=%s (not 7+ digits), treating as missing",
            clip_for_log(device_ip, 64),
            clip_for_log(uuid, 64),
        )
        return None

    return uuid


async def household_account_uuid(device_repo, device_id: str) -> str:
    """OCT's one shared account; derived once from this speaker's MAC if none exists.

    Raises ValueError when it must be derived and device_id is not a MAC.
    """
    household = await device_repo.get_household_account_uuid()
    if household and is_valid_account_uuid(household):
        return household
    return _generate_account_uuid(device_id)


async def pair_with_account(
    device_ip: str,
    account_id: str,
    device_port: int = _DEFAULT_DEVICE_HTTP_PORT,
) -> Optional[str]:
    """Pair the speaker with ``account_id`` through ``POST /setMargeAccount``.

    The speaker calls AddDevice on the Marge server it is configured for, so the
    OCT override must already be active (after the setup reboot). Returns None on
    success, otherwise an error message.
    """
    url = f"http://{device_ip}:{device_port}/setMargeAccount"  # NOSONAR — HTTP only
    body = (
        "<PairDeviceWithAccount>"
        f"<accountId>{xml_escape(account_id)}</accountId>"
        f"<userAuthToken>{_USER_AUTH_TOKEN}</userAuthToken>"
        "</PairDeviceWithAccount>"
    )
    try:
        async with httpx.AsyncClient(timeout=_PAIR_TIMEOUT) as client:
            resp = await client.post(
                url, content=body, headers={"Content-Type": "application/xml"}
            )
    except httpx.HTTPError as e:
        return f"setMargeAccount failed: {e}"
    if resp.status_code != 200:
        return f"setMargeAccount answered HTTP {resp.status_code}"

    deadline = asyncio.get_running_loop().time() + _PAIR_SETTLE_SECONDS
    while True:
        if await check_marge_account_uuid(device_ip, device_port) == account_id:
            return None
        if asyncio.get_running_loop().time() >= deadline:
            return (
                f"Speaker did not report account {account_id} within "
                f"{_PAIR_SETTLE_SECONDS:.0f}s (is the OCT override active?)"
            )
        await asyncio.sleep(_PAIR_POLL_SECONDS)


async def _move_sources(source_repo, old_accounts: set, household: str) -> None:
    """Copy the sources registered under old accounts into the household account."""
    for old in old_accounts - {household, None}:
        for row in await source_repo.list_for_account(old):
            await source_repo.upsert(household, row.server_id, row.display_name)


async def ensure_household_account_uuid(
    device_ip: str,
    device_id: str,
    device_repo,
    source_repo=None,
    device_port: int = _DEFAULT_DEVICE_HTTP_PORT,
) -> AccountPairingResult:
    """Put the speaker into OCT's one shared (household) Marge account.

    OCT's DB gets device -> account and the speaker's registered sources BEFORE
    the speaker is paired, so its AddDevice and first /full already resolve
    (hardware T45/T48/T50). /full answers only the calling speaker, so its
    presets stay its own. Pairing uses setMargeAccount, never an SSH write (GAP-03).
    """
    try:
        existing = await check_marge_account_uuid(
            device_ip, device_port, raise_on_error=True
        )
    except (httpx.HTTPError, ET.ParseError) as e:
        return AccountPairingResult(
            success=False,
            had_uuid=False,
            error=f"Cannot verify existing account UUID: {e}",
        )

    try:
        household = await household_account_uuid(device_repo, device_id)
    except ValueError as e:
        return AccountPairingResult(
            success=False, had_uuid=existing is not None, error=str(e)
        )

    stored = await device_repo.get_by_device_id(device_id)
    previous = stored.marge_account_uuid if stored else None
    await device_repo.update_marge_account_uuid(
        device_id, household, uuid_source="household"
    )
    if source_repo is not None:
        await _move_sources(source_repo, {existing, previous}, household)

    if existing == household:
        logger.info(
            "Device %s already uses household account %s",
            clip_for_log(device_id, 64),
            household,
        )
        return AccountPairingResult(
            success=True,
            had_uuid=True,
            uuid=household,
            message=f"Device already uses the household account {household}",
            uuid_source="household",
        )

    logger.info(
        "Pairing device %s with household account %s",
        clip_for_log(device_id, 64),
        household,
    )
    error = await pair_with_account(device_ip, household, device_port)
    if error:
        if previous and stored:
            # The speaker keeps its old account, so OCT must keep resolving it.
            await device_repo.update_marge_account_uuid(
                device_id, previous, uuid_source=stored.uuid_source
            )
        return AccountPairingResult(
            success=False, had_uuid=existing is not None, error=error
        )

    return AccountPairingResult(
        success=True,
        had_uuid=existing is not None,
        uuid=household,
        message=f"Device paired with the household account {household}",
        uuid_source="household",
    )
