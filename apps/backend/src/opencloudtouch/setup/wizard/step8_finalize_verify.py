"""Setup Wizard Step 8 (Verification): finalize, firmware reboot, account pairing,
DNS redirect check and the post-setup verification sweep (Issue #184).

Order (GAP-03): finalize (Sources.xml only) -> reboot (``sys reboot``, the OCT
override becomes active) -> pair_account (setMargeAccount) -> verify_setup.
All of it fires from Step8Verification.tsx.
"""

import asyncio
import logging
import re
import shlex
import socket
from typing import TYPE_CHECKING, Any, Dict

from defusedxml import ElementTree as ET
from fastapi import APIRouter, HTTPException, Request
from fastapi import status as http_status

from opencloudtouch.core.dependencies import SpeakerLockDep, WizardServiceDep
from opencloudtouch.core.speaker_lock import SHARED_RESPONSES
from opencloudtouch.core.logging import clip_for_log
from opencloudtouch.devices.adapter import get_device_client
from opencloudtouch.discovery import SOUNDTOUCH_HTTP_PORT
from opencloudtouch.oct_core.cli import sys_reboot
from opencloudtouch.setup.account_pairing_service import (
    check_marge_account_uuid,
    ensure_household_account_uuid,
    household_account_uuid,
)
from opencloudtouch.setup.api_models import (
    ConnectivityCheckRequest,
    FinalizeRequest,
    FinalizeResponse,
    PairAccountResponse,
    VerifyRedirectRequest,
    VerifyRedirectResponse,
    VerifySetupRequest,
    VerifySetupResponse,
)
from opencloudtouch.setup.config_service import (
    BASE_CONFIG_PATH,
    OVERRIDE_PATH,
    SoundTouchConfigService,
)
from opencloudtouch.setup.hosts_service import SoundTouchHostsService
from opencloudtouch.setup.ntp_service import SoundTouchNtpService
from opencloudtouch.setup.persistence_service import (
    _PERSISTENCE_DIR,
    REQUIRED_SOURCE_TYPES,
    ensure_sources_xml,
)
from opencloudtouch.setup.speaker_language import ensure_sys_language
from opencloudtouch.setup.ssh_client import SoundTouchSSHClient
from opencloudtouch.setup.wizard.base import _ERR_DEVICE_REPO_UNAVAILABLE
from opencloudtouch.setup.wizard_helpers import ssh_operation

if TYPE_CHECKING:
    from opencloudtouch.setup.wizard.service import WizardService

logger = logging.getLogger(__name__)

step8_router = APIRouter()

# BoseApp flushes its stores about 3 s after a change (pkg-06 F); wait longer before rebooting.
_FLUSH_WAIT_SECONDS = 10.0
# BoseApp writes Sources.xml and SystemConfigurationDB.xml a few seconds after the pairing's
# /full: verify re-reads only these two checks, bounded (hardware run 2026-12-05)
_FIRMWARE_WRITTEN_CHECKS = frozenset({"sources_complete", "system_config_uuid_match"})
_FLUSH_ATTEMPTS = 6
_FLUSH_POLL_SECONDS = 3.0


class Step8FinalizeVerifyMixin:
    """WizardService methods for Step 8 (Verification, incl. Issue #184).

    Covers device reboot, DNS redirect verification, UUID/config
    finalization, and the 11-point post-setup verification sweep.
    """

    if TYPE_CHECKING:
        _device_repo: Any
        _source_repo: Any

    async def reboot_device(self, device_ip: str) -> dict:
        """Flush to flash, then reboot through the firmware's ``sys reboot`` (GAP-03).

        A raw ``reboot`` can lose BoseApp's unflushed state.
        """
        ssh_client = SoundTouchSSHClient(host=device_ip, port=22)
        try:
            conn_result = await ssh_client.connect(timeout=10.0)
            if not conn_result.success:
                return {
                    "success": False,
                    "error": f"SSH connection failed: {conn_result.error}",
                }
            await ssh_client.execute("sync", timeout=15.0)
        except Exception as e:
            logger.exception("Unexpected error before reboot: %s", e)
            return {"success": False, "error": f"Unexpected error: {str(e)}"}
        finally:
            await ssh_client.close()

        await asyncio.sleep(_FLUSH_WAIT_SECONDS)
        try:
            await sys_reboot(device_ip)
        except OSError as e:  # includes TimeoutError
            return {"success": False, "error": f"Firmware reboot failed: {e}"}
        return {"success": True}

    async def verify_redirect(
        self, device_ip: str, domain: str, expected_ip: str
    ) -> dict:
        """Verify a domain resolves to expected IP on the device via SSH ping.

        Returns:
            Dict with domain, resolved_ip, expected_ip, matches_expected, message
        """
        # Resolve expected_ip on the server side (handles hostname like 'myserver')
        try:
            expected_resolved = socket.gethostbyname(expected_ip)
        except socket.gaierror:
            expected_resolved = expected_ip

        async with ssh_operation(device_ip, "verify-redirect") as ssh:
            result = await ssh.execute(
                f"ping -c 1 -W 2 {shlex.quote(domain)} 2>&1 | head -2"
            )
            output = (result.output or "").strip()

            match = re.search(r"PING [^\(]*\(([^\)]+)\)", output)
            if not match:
                return {
                    "domain": domain,
                    "resolved_ip": "",
                    "expected_ip": expected_resolved,
                    "matches_expected": False,
                    "message": f"Could not resolve {domain} on device. Output: {output[:200]}",
                }

            resolved_ip = match.group(1).strip()
            matches = resolved_ip == expected_resolved

            return {
                "domain": domain,
                "resolved_ip": resolved_ip,
                "expected_ip": expected_resolved,
                "matches_expected": matches,
                "message": (
                    f"{domain} → {resolved_ip} ✓"
                    if matches
                    else f"{domain} → {resolved_ip} (expected {expected_resolved})"
                ),
            }

    # ========================================================================
    # Finalize & Verify (Issue #184)
    # ========================================================================

    async def finalize_device(self, device_ip: str, device_id: str) -> dict:
        """Prepare the speaker before the setup reboot.

        Ensures Sources.xml exists (never replaced, GAP-02) and names the household
        account the speaker is paired with after the reboot (``pair_account``).
        Nothing account-related is written here: the speaker only reaches OCT's
        Marge server once the override is active, i.e. after the reboot (GAP-03).

        Returns:
            Dict with success, uuid, had_uuid, uuid_source,
            sources_written, sources_created, sources_backup_path, system_config_written,
            message, error
        """
        if not self._device_repo:
            return {"success": False, "error": _ERR_DEVICE_REPO_UNAVAILABLE}

        try:
            # Do not write to the speaker if its discovered DB row was removed.
            if await self._device_repo.get_by_device_id(device_id) is None:
                raise ValueError(f"Device not found in database: {device_id}")

            existing = await check_marge_account_uuid(device_ip, raise_on_error=True)
            household = await household_account_uuid(self._device_repo, device_id)

            async with ssh_operation(device_ip, "finalize", write=True) as ssh:
                try:
                    # Sources.xml: created on a factory-new speaker only, never replaced (GAP-02)
                    sources_result = await ensure_sources_xml(ssh)
                finally:
                    await ssh.execute("sync")

            return {
                "success": True,
                "uuid": household,
                "had_uuid": existing is not None,
                "uuid_source": "household",
                "sources_written": sources_result.success,
                # Only a factory-new speaker gets one; an existing file is never touched
                "sources_created": bool(sources_result.written_path),
                "sources_backup_path": sources_result.backup_path,
                "system_config_written": False,
                "message": (
                    f"Device prepared: household account {household} is paired after "
                    f"the reboot, Sources={'present' if sources_result.success else 'FAILED'}"
                ),
                "error": None,
            }

        except Exception as e:
            logger.exception("Finalize failed for %s: %s", device_ip, e)
            return {
                "success": False,
                "uuid": "",
                "had_uuid": False,
                "sources_written": False,
                "sources_created": False,
                "sources_backup_path": "",
                "system_config_written": False,
                "message": "",
                "error": f"Finalize failed: {e}",
            }

    async def pair_account(self, device_ip: str, device_id: str) -> dict:
        """After the setup reboot: pair the speaker with the household account (GAP-03).

        Uses the firmware's setMargeAccount, so the speaker registers itself at OCT
        and persists its own account state.
        """
        if not self._device_repo:
            return {"success": False, "error": _ERR_DEVICE_REPO_UNAVAILABLE}
        if await self._device_repo.get_by_device_id(device_id) is None:
            return {
                "success": False,
                "error": f"Device not found in database: {device_id}",
            }
        result = await ensure_household_account_uuid(
            device_ip=device_ip,
            device_id=device_id,
            device_repo=self._device_repo,
            source_repo=self._source_repo,
        )
        return {
            "success": result.success,
            "uuid": result.uuid,
            "had_uuid": result.had_uuid,
            "message": result.message,
            "error": result.error,
        }

    @staticmethod
    async def _verify_sys_config(ssh: SoundTouchSSHClient, expected_uuid: str) -> dict:
        """Read back SystemConfigurationDB.xml and verify UUID, acctMode, isMultiDeviceAccount."""
        sys_config_path = f"{_PERSISTENCE_DIR}/SystemConfigurationDB.xml"
        result = await ssh.execute(f"cat {sys_config_path} 2>/dev/null")
        if not result.success or not result.output:
            logger.warning("Verification: SystemConfigurationDB.xml not readable")
            return {"passed": False, "error": "File not readable"}

        content = result.output.strip()
        checks = {}

        try:
            root = ET.fromstring(content)

            uuid_elem = root.find("AccountUUID")
            uuid_val = (
                uuid_elem.text.strip()
                if uuid_elem is not None and uuid_elem.text
                else ""
            )
            checks["uuid_match"] = uuid_val == expected_uuid
            if not checks["uuid_match"]:
                logger.warning(
                    "Verification: UUID mismatch — expected=%s, got=%s",
                    expected_uuid,
                    uuid_val,
                )

            acct_elem = root.find("acctMode")
            acct_val = (
                acct_elem.text.strip()
                if acct_elem is not None and acct_elem.text
                else ""
            )
            checks["acct_mode_global"] = acct_val == "global"

            multi_elem = root.find("isMultiDeviceAccount")
            multi_val = (
                multi_elem.text.strip()
                if multi_elem is not None and multi_elem.text
                else ""
            )
            # setMargeAccount pairing: the firmware itself writes false (verified, GAP-03)
            checks["single_device_account"] = multi_val == "false"

            checks["passed"] = all(checks.values())
        except Exception as e:
            logger.warning("Verification: XML parse failed: %s", e)
            return {"passed": False, "error": f"XML parse failed: {e}"}

        return checks

    async def verify_setup(
        self,
        device_ip: str,
        device_id: str,
        expected_oct_ip: str,
        expected_ntp_server: str | None = None,
        hosts_expected: bool = False,
    ) -> dict:
        """Comprehensive post-setup health check. Read-only, never modifies device.

        While the only failures are files the firmware writes after pairing, the checks run
        again (bounded); any other failure is reported at once.

        Returns:
            Dict with success, checks (list of check results),
            passed_count, failed_count, message
        """
        for attempt in range(1, _FLUSH_ATTEMPTS + 1):
            checks = await self._verify_pass(
                device_ip,
                device_id,
                expected_oct_ip,
                expected_ntp_server,
                hosts_expected,
            )
            failed_names = {c["name"] for c in checks if not c["passed"]}
            if (
                not failed_names
                or not failed_names <= _FIRMWARE_WRITTEN_CHECKS
                or attempt == _FLUSH_ATTEMPTS
            ):
                break
            logger.info(
                "Verify: waiting for the firmware to write %s (attempt %d)",
                sorted(failed_names),
                attempt,
            )
            await asyncio.sleep(_FLUSH_POLL_SECONDS)

        passed = sum(1 for c in checks if c["passed"])
        failed = len(checks) - passed

        return {
            "success": failed == 0,
            "checks": checks,
            "passed_count": passed,
            "failed_count": failed,
            "message": f"{passed}/{len(checks)} checks passed"
            + ("" if failed == 0 else f" ({failed} failed)"),
        }

    async def _verify_pass(
        self,
        device_ip: str,
        device_id: str,
        expected_oct_ip: str,
        expected_ntp_server: str | None,
        hosts_expected: bool = False,
    ) -> list[dict]:
        """One read-only pass over all verify checks.

        The hosts checks run only when the hosts redirect is expected or an OCT block
        exists; otherwise they are left out entirely.
        """
        checks: list[dict] = []

        def _add(name: str, passed: bool, message: str, details: dict | None = None):
            checks.append(
                {
                    "name": name,
                    "passed": passed,
                    "message": message,
                    "details": details or {},
                }
            )

        try:
            device_uuid = await self._check_uuid_present(device_ip, _add)
            await self._check_uuid_in_db(device_id, device_uuid, _add)

            async with ssh_operation(device_ip, "verify-setup") as ssh:
                await self._check_sources_complete(ssh, _add)
                await self._check_config_files_present(ssh, _add)
                self._check_config_files_identical(_add)
                await self._check_bmx_url(ssh, _add)
                hosts_content = await self._read_hosts(ssh)
                if (
                    hosts_expected
                    or SoundTouchHostsService.OCT_MARKER_START in hosts_content
                ):
                    has_oct_block = self._check_hosts_oct_block(hosts_content, _add)
                    self._check_hosts_domains(hosts_content, has_oct_block, _add)
                    self._check_hosts_ip(
                        hosts_content, has_oct_block, expected_oct_ip, _add
                    )
                sys_exists = await self._check_system_config_present(ssh, _add)
                await self._check_system_config_uuid(ssh, sys_exists, device_uuid, _add)
                if expected_ntp_server:
                    await self._check_ntp_server(ssh, expected_ntp_server, _add)

        except Exception as e:
            logger.exception(
                "Verify setup failed for %s: %s",
                clip_for_log(device_ip, 64),
                clip_for_log(str(e), 200),
            )
            _add("connection", False, f"Connection failed: {e}", {})

        return checks

    # ── verify_setup helpers ──────────────────────────────────────────────

    async def _check_uuid_present(self, device_ip, _add):
        """Check 1: UUID present on device."""
        device_uuid = await check_marge_account_uuid(device_ip)
        _add(
            "uuid_present",
            device_uuid is not None and len(device_uuid) > 0,
            (
                f"Device UUID: {device_uuid}"
                if device_uuid
                else "Device has no account UUID. Boot sync will not work."
            ),
            {"uuid": device_uuid or ""},
        )
        return device_uuid

    async def _check_uuid_in_db(self, device_id, device_uuid, _add):
        """Check 2: UUID registered in OCT database."""
        if self._device_repo and device_uuid:
            # The account may be shared, so check this device, not the account's first row.
            db_device = await self._device_repo.get_by_device_id(device_id)
            db_match = (
                db_device is not None and db_device.marge_account_uuid == device_uuid
            )
            _add(
                "uuid_in_db",
                db_match,
                (
                    f"UUID registered for {device_id}"
                    if db_match
                    else "UUID not registered in OCT database. Streaming endpoint cannot resolve this device."
                ),
                {"db_device_id": db_device.device_id if db_device else ""},
            )
        elif not device_uuid:
            _add("uuid_in_db", False, "Skipped: no UUID to check", {})
        else:
            _add("uuid_in_db", False, _ERR_DEVICE_REPO_UNAVAILABLE, {})

    async def _check_sources_complete(self, ssh, _add):
        """Check 3: Sources.xml has all required source types."""
        sources_path = f"{_PERSISTENCE_DIR}/Sources.xml"
        r = await ssh.execute(f"cat {sources_path} 2>/dev/null")
        if not (r.success and r.output):
            _add("sources_complete", False, "Sources.xml not found or empty", {})
            return
        found_types = set()
        for line in r.output.splitlines():
            if 'type="' in line:
                m = re.search(r'type="([^"]+)"', line)
                if m:
                    found_types.add(m.group(1))
        missing = REQUIRED_SOURCE_TYPES - found_types
        _add(
            "sources_complete",
            len(missing) == 0,
            (
                f"All {len(REQUIRED_SOURCE_TYPES)} required sources present"
                if not missing
                else f"Missing sources: {', '.join(sorted(missing))}. Preset playback may fail for these source types."
            ),
            {"found": sorted(found_types), "missing": sorted(missing)},
        )

    async def _check_config_files_present(self, ssh, _add):
        """Check 4: Override config file exists on device. Returns list of missing paths."""
        # Only the override file is required after setup
        r = await ssh.execute(f"test -f {OVERRIDE_PATH} && echo exists || echo missing")
        missing_configs = []
        if "missing" in (r.output or ""):
            missing_configs.append(OVERRIDE_PATH)

        # Check other /mnt/nv/ variants (informational)
        config_paths = SoundTouchConfigService.CONFIG_CANDIDATES
        for path in config_paths:
            if path == OVERRIDE_PATH:
                continue
            r2 = await ssh.execute(f"test -f {path} && echo exists || echo missing")
            if "missing" in (r2.output or ""):
                missing_configs.append(path)

        _add(
            "config_files_present",
            OVERRIDE_PATH not in missing_configs,
            (
                f"Override config present at {OVERRIDE_PATH}"
                if OVERRIDE_PATH not in missing_configs
                else f"Missing override config: {OVERRIDE_PATH}. Device may not find OCT redirect on reboot."
            ),
            {"missing": missing_configs},
        )
        return missing_configs

    def _check_config_files_identical(self, _add):
        """Check 5: kept for the frontend contract; there is nothing to compare.

        The firmware reads a single override (GAP-01), so OCT writes exactly one config file.
        """
        _add(
            "config_files_identical",
            True,
            "Only one config file present, no comparison needed",
            {},
        )

    async def _check_bmx_url(self, ssh, _add):
        """Check 6: BMX URL in config points to OCT, not Bose cloud."""
        # Try override first, fall back to base config
        r = await ssh.execute(f"cat {OVERRIDE_PATH} 2>/dev/null")
        if not (r.success and r.output):
            r = await ssh.execute(f"cat {BASE_CONFIG_PATH} 2>/dev/null")
        if not (r.success and r.output):
            _add("config_bmx_url", False, "Could not read config file", {})
            return
        bmx_match = re.search(r'bmxRegistryUrl["\s>]*([^<"]+)', r.output)
        if not bmx_match:
            _add("config_bmx_url", False, "bmxRegistryUrl not found in config", {})
            return
        bmx_url = bmx_match.group(1).strip()
        points_to_oct = "bmx.bose.com" not in bmx_url
        _add(
            "config_bmx_url",
            points_to_oct,
            (
                f"BMX URL: {bmx_url}"
                if points_to_oct
                else f"BMX URL still points to Bose cloud ({bmx_url}). Device will not contact OCT."
            ),
            {"bmx_url": bmx_url},
        )

    async def _read_hosts(self, ssh):
        """Read /etc/hosts content from device."""
        r = await ssh.execute("cat /etc/hosts 2>/dev/null")
        return r.output or "" if r.success else ""

    def _check_hosts_oct_block(self, hosts_content, _add):
        """Check 7: OCT block present in /etc/hosts."""
        has_oct_block = (
            SoundTouchHostsService.OCT_MARKER_START in hosts_content
            and SoundTouchHostsService.OCT_MARKER_END in hosts_content
        )
        _add(
            "hosts_oct_block",
            has_oct_block,
            (
                "OCT block present in /etc/hosts"
                if has_oct_block
                else "No OCT block in /etc/hosts. Domain redirects are missing."
            ),
            {},
        )
        return has_oct_block

    def _check_hosts_domains(self, hosts_content, has_oct_block, _add):
        """Check 8: All required domains present in hosts."""
        if not has_oct_block:
            _add("hosts_domains_complete", False, "Skipped: no OCT block", {})
            return
        all_required = (
            SoundTouchHostsService.VTUNER_HOSTS + SoundTouchHostsService.REQUIRED_HOSTS
        )
        missing_domains = [d for d in all_required if d not in hosts_content]
        _add(
            "hosts_domains_complete",
            len(missing_domains) == 0,
            (
                f"All {len(all_required)} required domains present"
                if not missing_domains
                else f"Missing host entries: {', '.join(missing_domains)}. Some Bose services will not be redirected."
            ),
            {"missing": missing_domains},
        )

    def _check_hosts_ip(self, hosts_content, has_oct_block, expected_oct_ip, _add):
        """Check 9: Host entries point to the correct OCT IP."""
        if not has_oct_block:
            _add("hosts_ip_correct", False, "Skipped: no OCT block", {})
            return
        all_hosts = (
            SoundTouchHostsService.VTUNER_HOSTS + SoundTouchHostsService.REQUIRED_HOSTS
        )
        wrong_ips = []
        for line in hosts_content.splitlines():
            stripped = line.strip()
            if not stripped or stripped.startswith("#"):
                continue
            if not any(d in stripped for d in all_hosts):
                continue
            parts = stripped.split()
            if len(parts) >= 2 and parts[0] != expected_oct_ip:
                wrong_ips.append(f"{parts[1]}={parts[0]}")
        _add(
            "hosts_ip_correct",
            len(wrong_ips) == 0,
            (
                f"All host entries point to {expected_oct_ip}"
                if not wrong_ips
                else f"Host entries point to wrong IP: {', '.join(wrong_ips)} (expected {expected_oct_ip}). Check for stale entries."
            ),
            {"wrong": wrong_ips},
        )

    async def _check_ntp_server(self, ssh, expected_ntp_server, _add):
        """Check: /etc/ntpservers.txt lists the chosen server first (Issue #469).

        Only invoked when expected_ntp_server is given — the NTP step is
        optional and skippable, so this check is skipped entirely (not
        failed) when the user never patched it.
        """
        r = await ssh.execute(f"cat {SoundTouchNtpService.NTP_PATH} 2>/dev/null")
        content = r.output or "" if r.success else ""
        first_line = content.splitlines()[0].strip() if content.strip() else ""
        matches = first_line == expected_ntp_server
        _add(
            "ntp_server_correct",
            matches,
            (
                f"NTP server set to {expected_ntp_server}"
                if matches
                else f"{SoundTouchNtpService.NTP_PATH} lists '{first_line or '(empty)'}' first, expected '{expected_ntp_server}'"
            ),
            {"ntp_server": first_line},
        )

    async def _check_system_config_present(self, ssh, _add):
        """Check 10: SystemConfigurationDB.xml exists on device."""
        sys_config_path = f"{_PERSISTENCE_DIR}/SystemConfigurationDB.xml"
        r = await ssh.execute(
            f"test -f {sys_config_path} && echo exists || echo missing"
        )
        sys_config_exists = "exists" in (r.output or "")
        _add(
            "system_config_present",
            sys_config_exists,
            (
                "SystemConfigurationDB.xml present"
                if sys_config_exists
                else "SystemConfigurationDB.xml missing. Device may not initialize properly."
            ),
            {},
        )
        return sys_config_exists

    async def _check_system_config_uuid(self, ssh, sys_exists, device_uuid, _add):
        """Check 11: UUID in SystemConfigurationDB.xml matches device."""
        if not sys_exists:
            _add("system_config_uuid_match", False, "Skipped: file missing", {})
            return
        if not device_uuid:
            _add("system_config_uuid_match", False, "Skipped: no device UUID", {})
            return
        verification = await self._verify_sys_config(ssh, device_uuid)
        uuid_file_match = verification.get("uuid_match", False)
        _add(
            "system_config_uuid_match",
            uuid_file_match,
            (
                "UUID in SystemConfigurationDB.xml matches device"
                if uuid_file_match
                else "UUID in SystemConfigurationDB.xml does not match device UUID"
            ),
            verification,
        )


@step8_router.post("/wizard/reboot-device", responses=SHARED_RESPONSES)
async def wizard_reboot_device(
    request: ConnectivityCheckRequest,
    wizard: WizardServiceDep,
    speaker_lock: SpeakerLockDep,
) -> Dict[str, Any]:
    """Reboot the speaker with the firmware's ``sys reboot`` after a sync (Wizard Step 8)."""
    logger.info("Sending reboot command to %s", request.ip)

    async with speaker_lock.shared(device_ip=request.ip) as hold:
        result = await wizard.reboot_device(request.ip)
        if result["success"]:
            hold.restarting()

    if not result["success"]:
        error_msg = result["error"]
        # Connection failures ? 503; unexpected errors ? 500
        if "SSH connection failed" in error_msg:
            status_code = http_status.HTTP_503_SERVICE_UNAVAILABLE
        else:
            status_code = http_status.HTTP_500_INTERNAL_SERVER_ERROR
        raise HTTPException(status_code=status_code, detail=error_msg)

    logger.info("Reboot command sent to %s", request.ip)
    return {
        "success": True,
        "message": "Neustart-Befehl gesendet. Das Ger�t startet in wenigen Sekunden neu.",
    }


@step8_router.post("/wizard/verify-redirect", response_model=VerifyRedirectResponse)
async def wizard_verify_redirect(
    request: VerifyRedirectRequest,
    wizard: WizardServiceDep,
):
    """Verify a domain is redirected to OCT on the device (Wizard Step 8)."""
    logger.info(
        "Verifying redirect of %s on %s (expected: %s)",
        request.domain,
        request.device_ip,
        request.expected_ip,
    )

    result = await wizard.verify_redirect(
        request.device_ip, request.domain, request.expected_ip
    )

    return VerifyRedirectResponse(
        success=result["matches_expected"],
        domain=result["domain"],
        resolved_ip=result["resolved_ip"],
        expected_ip=result["expected_ip"],
        matches_expected=result["matches_expected"],
        message=result["message"],
    )


async def _speaker_media_servers(device_ip: str) -> list[tuple[str, str]]:
    """The media servers ``(udn, name)`` the speaker has registered (STORED_MUSIC ``<udn>/0``)."""
    client = await asyncio.to_thread(
        get_device_client, f"http://{device_ip}:{SOUNDTOUCH_HTTP_PORT}"
    )
    try:
        sources = await client.get_source_list()
    finally:
        await client.close()
    return [
        (s.account[:-2], s.display_name)
        for s in sources
        if s.source == "STORED_MUSIC"
        and s.account.endswith("/0")
        and len(s.account) > 2
    ]


@step8_router.post(
    "/wizard/finalize",
    response_model=FinalizeResponse,
    responses={**SHARED_RESPONSES, 500: {"description": "Finalization failed"}},
)
async def wizard_finalize(
    request: FinalizeRequest,
    wizard: WizardServiceDep,
    speaker_lock: SpeakerLockDep,
    http_request: Request,
):
    """Prepare the speaker before the setup reboot (Issue #184).

    Takes the speaker's presets over first: after the reboot it fetches OCT's /full and
    replaces its presets with OCT's list, so a speaker moved from another server would lose
    the ones OCT never imported. Ensures Sources.xml exists (an existing one is never
    replaced) and names the household account; the speaker is paired with it after the
    reboot (POST /wizard/pair-account). A speaker without a language (0, it would wake into
    setup) gets the UI language; a set one is kept. Safe to call multiple times (idempotent).
    """
    # The whole step: OCT's own preset list and the speaker's language are changed here too
    async with speaker_lock.shared(
        device_id=request.device_id, device_ip=request.device_ip
    ):
        return await _finalize(request, wizard, http_request)


async def _finalize(
    request: FinalizeRequest, wizard: "WizardService", http_request: Request
) -> FinalizeResponse:
    """The finalize step while the speaker is held for it."""
    logger.info("Finalizing device %s (%s)", request.device_id, request.device_ip)
    presets = getattr(http_request.app.state, "preset_service", None)
    marge = getattr(http_request.app.state, "marge_service", None)
    servers: list[tuple[str, str]] = []
    if presets is not None:
        try:
            await presets.adopt_speaker_presets(request.device_id)
            servers = await _speaker_media_servers(request.device_ip)
        except Exception as exc:  # noqa: BLE001 - any failure must stop the reboot path
            logger.warning(
                "Finalize stopped: presets of %s unreadable (%s)",
                clip_for_log(request.device_id, 64),
                type(exc).__name__,
            )
            return FinalizeResponse(
                success=False,
                error="The speaker's presets could not be read; nothing was changed. "
                "Check that the speaker is reachable and try again.",
            )

    result = await wizard.finalize_device(request.device_ip, request.device_id)

    if not result["success"]:
        return FinalizeResponse(
            success=False,
            error=result.get("error", "Finalization failed"),
        )
    if marge is not None and servers and result.get("uuid"):
        await marge.adopt_media_servers(result["uuid"], servers)
    language = await ensure_sys_language(request.device_ip, request.language)

    return FinalizeResponse(
        success=True,
        uuid=result.get("uuid", ""),
        had_uuid=result.get("had_uuid", False),
        uuid_source=result.get("uuid_source", "unknown"),
        sources_written=result.get("sources_written", False),
        sources_created=result.get("sources_created", False),
        sources_backup_path=result.get("sources_backup_path", ""),
        system_config_written=result.get("system_config_written", False),
        message=result.get("message", ""),
        language_changed=language.changed,
        language_error=language.error,
    )


@step8_router.post(
    "/wizard/pair-account",
    response_model=PairAccountResponse,
    responses=SHARED_RESPONSES,
)
async def wizard_pair_account(
    request: FinalizeRequest,
    wizard: WizardServiceDep,
    speaker_lock: SpeakerLockDep,
):
    """Pair the speaker with OCT's household account after the setup reboot (GAP-03).

    Calls the speaker's own setMargeAccount; the speaker then registers at OCT
    and keeps its account state itself. Idempotent: a speaker that already uses
    the household account is left alone.
    """
    logger.info("Pairing account for %s (%s)", request.device_id, request.device_ip)
    async with speaker_lock.shared(
        device_id=request.device_id, device_ip=request.device_ip
    ):
        result = await wizard.pair_account(request.device_ip, request.device_id)
    return PairAccountResponse(**result)


@step8_router.post(
    "/wizard/verify-setup",
    response_model=VerifySetupResponse,
    responses={500: {"description": "Verification failed"}},
)
async def wizard_verify_setup(
    request: VerifySetupRequest,
    wizard: WizardServiceDep,
):
    """Comprehensive post-setup health check (Issue #184).

    Read-only validation: checks UUID, Sources.xml, config files,
    hosts entries, and SystemConfigurationDB.xml. Never modifies device.
    """
    logger.info(
        "Verifying setup for %s (%s, expected OCT IP: %s)",
        request.device_id,
        request.device_ip,
        request.expected_oct_ip,
    )

    result = await wizard.verify_setup(
        request.device_ip,
        request.device_id,
        request.expected_oct_ip,
        request.expected_ntp_server,
        request.hosts_expected,
    )

    return VerifySetupResponse(
        success=result["success"],
        checks=result.get("checks", []),
        passed_count=result.get("passed_count", 0),
        failed_count=result.get("failed_count", 0),
        message=result.get("message", ""),
    )
