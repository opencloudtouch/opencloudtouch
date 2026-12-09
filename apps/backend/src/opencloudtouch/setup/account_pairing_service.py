"""Account pairing service for SoundTouch devices.

Ensures the device has a margeAccountUUID. Without it, the device
cannot sync presets with the Marge server and preset playback fails
with INVALID_SOURCE (GitHub Issue #167).

The UUID is checked via the device's HTTP API (GET :8090/info).
If missing, it is written directly to the persistence file via SSH:
    /mnt/nv/BoseApp-Persistence/1/SystemConfigurationDB.xml
"""

import hashlib
import logging
from dataclasses import dataclass
from typing import Optional

import httpx
from defusedxml import ElementTree as ET

from opencloudtouch.core.logging import clip_for_log
from opencloudtouch.discovery import SOUNDTOUCH_HTTP_PORT as _DEFAULT_DEVICE_HTTP_PORT
from opencloudtouch.setup.persistence_service import (
    _PERSISTENCE_DIR,
    _file_exists,
    _write_file_atomic,
    build_system_config_xml,
)
from opencloudtouch.setup.ssh_client import SoundTouchSSHClient
from opencloudtouch.setup.wizard_helpers import ssh_operation

logger = logging.getLogger(__name__)

_INFO_TIMEOUT = 5.0
_SYS_CONFIG_PATH = f"{_PERSISTENCE_DIR}/SystemConfigurationDB.xml"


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


def _update_uuid_in_xml(xml_content: str, uuid: str) -> str:
    """Update AccountUUID, acctMode, isMultiDeviceAccount in existing XML."""
    from xml.etree.ElementTree import SubElement, tostring  # noqa: S405

    root = ET.fromstring(xml_content)

    uuid_elem = root.find("AccountUUID")
    if uuid_elem is None:
        uuid_elem = SubElement(root, "AccountUUID")
    uuid_elem.text = uuid

    acct_elem = root.find("acctMode")
    if acct_elem is None:
        acct_elem = SubElement(root, "acctMode")
    acct_elem.text = "local"

    multi_elem = root.find("isMultiDeviceAccount")
    if multi_elem is None:
        multi_elem = SubElement(root, "isMultiDeviceAccount")
    multi_elem.text = "true"

    return '<?xml version="1.0" encoding="UTF-8" ?>\n' + tostring(
        root, encoding="unicode"
    )


async def set_account_uuid_via_ssh(
    ssh: SoundTouchSSHClient,
    uuid: str,
    device_name: str = "SoundTouch",
) -> AccountPairingResult:
    """Set margeAccountUUID on device via SSH by writing SystemConfigurationDB.xml.

    Reads existing file (if present) and updates UUID in-place,
    or creates from template if missing. Also sets acctMode=local
    and isMultiDeviceAccount=true. Verifies write by reading back.

    /mnt/nv is made writable by ssh_operation(write=True) if it is mounted read-only.

    Args:
        ssh: Connected SoundTouchSSHClient
        uuid: 7-digit account UUID to set
        device_name: Device name for template (used when creating new file)

    Returns:
        AccountPairingResult with success status
    """
    try:
        await ssh.execute(f"mkdir -p {_PERSISTENCE_DIR}")

        if await _file_exists(ssh, _SYS_CONFIG_PATH):
            read_result = await ssh.execute(f"cat {_SYS_CONFIG_PATH}")
            if read_result.success and read_result.output:
                xml_content = _update_uuid_in_xml(read_result.output.strip(), uuid)
            else:
                xml_content = build_system_config_xml(device_name, uuid)
        else:
            xml_content = build_system_config_xml(device_name, uuid)

        await _write_file_atomic(ssh, _SYS_CONFIG_PATH, xml_content)

        # Verify write
        verify = await ssh.execute(f"cat {_SYS_CONFIG_PATH}")
        if not verify.success or uuid not in (verify.output or ""):
            return AccountPairingResult(
                success=False,
                had_uuid=False,
                error=f"Verification failed: UUID {uuid} not found after write",
            )

        logger.info("Set margeAccountUUID=%s via SSH", uuid)
        return AccountPairingResult(
            success=True,
            had_uuid=False,
            uuid=uuid,
            message=f"Account UUID {uuid} set via SSH",
        )
    except Exception as e:
        logger.exception("Failed to set account UUID via SSH")
        return AccountPairingResult(
            success=False,
            had_uuid=False,
            error=f"SSH write failed: {e}",
        )


async def ensure_account_uuid(
    device_ip: str,
    device_port: int = _DEFAULT_DEVICE_HTTP_PORT,
    ssh: Optional[SoundTouchSSHClient] = None,
    device_name: str = "SoundTouch",
    device_id: Optional[str] = None,
) -> AccountPairingResult:
    """Ensure device has a margeAccountUUID — set one if missing.

    1. GET /info → check <margeAccountUUID>
    2. If present → return success (no-op)
    3. If missing → generate UUID → write via SSH

    Args:
        device_ip: Device IP address
        device_port: Device HTTP API port
        ssh: Optional pre-connected SSH client (creates one if not provided)
        device_name: Device name for XML template

    Returns:
        AccountPairingResult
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

    if existing:
        logger.info("Device %s already has margeAccountUUID=%s", device_ip, existing)
        return AccountPairingResult(
            success=True,
            had_uuid=True,
            uuid=existing,
            message=f"Device already has account UUID: {existing}",
        )

    if not device_id:
        return AccountPairingResult(
            success=False,
            had_uuid=False,
            error="Device MAC address is required to derive an account UUID",
        )
    try:
        uuid = _generate_account_uuid(device_id)
    except ValueError as e:
        return AccountPairingResult(success=False, had_uuid=False, error=str(e))
    logger.info(
        "Device %s has no margeAccountUUID — setting %s via SSH",
        device_ip,
        uuid,
    )

    if ssh:
        return await set_account_uuid_via_ssh(ssh, uuid, device_name)

    async with SoundTouchSSHClient(device_ip) as ssh_client:
        return await set_account_uuid_via_ssh(ssh_client, uuid, device_name)


async def _household_uuid(device_repo, device_id: str) -> str:
    """OCT's stored household account, else one derived from the speaker's MAC."""
    household = await device_repo.get_household_account_uuid()
    if household and is_valid_account_uuid(household):
        return household
    return _generate_account_uuid(device_id)


async def _move_sources(source_repo, old_accounts: set, household: str) -> None:
    """Copy the sources registered under old accounts into the household account."""
    for old in old_accounts - {household, None}:
        for row in await source_repo.list_for_account(old):
            await source_repo.upsert(household, row.server_id, row.display_name)


async def _write_household(
    device_ip: str,
    household: str,
    ssh: Optional[SoundTouchSSHClient],
    device_name: str,
) -> AccountPairingResult:
    """Write the household account to the speaker; SSH errors become a failed result."""
    try:
        if ssh:
            return await set_account_uuid_via_ssh(ssh, household, device_name)
        async with ssh_operation(device_ip, "account-uuid", write=True) as client:
            return await set_account_uuid_via_ssh(client, household, device_name)
    except Exception as e:
        return AccountPairingResult(
            success=False, had_uuid=False, error=f"SSH write failed: {e}"
        )


async def ensure_household_account_uuid(
    device_ip: str,
    device_id: str,
    device_repo,
    source_repo=None,
    device_port: int = _DEFAULT_DEVICE_HTTP_PORT,
    ssh: Optional[SoundTouchSSHClient] = None,
    device_name: str = "SoundTouch",
) -> AccountPairingResult:
    """Put the speaker into OCT's one shared (household) Marge account.

    The household account is the one stored in OCT's DB (see
    DeviceRepository.get_household_account_uuid); without one it is derived
    once from this speaker's MAC. OCT's DB gets device -> account and the
    speaker's registered sources BEFORE the speaker is written, so its first
    /full after the reboot already resolves (hardware T45/T48/T50). /full
    answers only the calling speaker, so its presets stay its own.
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
        household = await _household_uuid(device_repo, device_id)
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
        "Moving device %s into household account %s",
        clip_for_log(device_id, 64),
        household,
    )
    result = await _write_household(device_ip, household, ssh, device_name)

    result.had_uuid = existing is not None
    if not result.success:
        if previous and stored:
            # The speaker keeps its old account, so OCT must keep resolving it.
            await device_repo.update_marge_account_uuid(
                device_id, previous, uuid_source=stored.uuid_source
            )
        return result

    result.uuid_source = "household"
    return result
