"""Restore Wizard orchestration service.

Handles backup scanning and restore execution for undoing all OCT
modifications on a SoundTouch device.
"""

import ipaddress
import json
import logging
import re
import time
import xml.etree.ElementTree as StdET  # serialising only; parsing uses defusedxml
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Optional

import httpx
from defusedxml import ElementTree as ET

from opencloudtouch.core.error_codes import RESTORE_ALREADY_RUNNING
from opencloudtouch.core.exceptions import raise_coded
from opencloudtouch.oct_core.cli import sys_reboot
from opencloudtouch.setup.config_service import validate_override_config
from opencloudtouch.setup.hosts_service import require_localhost_entry
from opencloudtouch.setup.ntp_service import SoundTouchNtpService
from opencloudtouch.setup.persistence_service import (
    _atomic_copy_cmd,
    _write_file_atomic,
)
from opencloudtouch.setup.restore_models import (
    BackupFileInfo,
    BackupScanResult,
    BackupSet,
    RestoreResult,
    RestoreStep,
    RestoreStepName,
    StepStatus,
)
from opencloudtouch.setup.wizard_helpers import ssh_operation

logger = logging.getLogger(__name__)

# Path prefix each backup archive must contain. Archives are created by tar without a leading slash
# (see backup_service._BACKUP_COMMANDS): rootfs lists "opt/...", the nv and update volumes list
# "mnt/nv/..." and "mnt/update/...".
_EXPECTED_ARCHIVE_PREFIXES = {
    "rootfs": "opt/Bose/",
    "persistent": "mnt/nv/",
    "update": "mnt/update/",
    "config": "opt/Bose/",
}

# BusyBox-compatible awk: prints 1 as soon as an entry starts with the prefix (a leading "./" is ignored), else 0.
_ARCHIVE_PREFIX_SEARCH_AWK = (
    r"""awk '{ l = $0; sub(/^\.\//, "", l); if (index(l, "%s") == 1) { found = 1; exit } } """
    r"""END { print found + 0 }'"""
)
# Listing a 58 MB rootfs archive on the device can take a while when the prefix is absent or late.
_ARCHIVE_SCAN_TIMEOUT_SECONDS = 300.0

# Filename patterns:
# Modern: soundtouch-{device_id}-{YYYYMMDD}-{HHMMSS}-{volume}.tar; older backups carry only the date
# (soundtouch-{device_id}-{YYYYMMDD}-{volume}.tar) or are gzip (.tgz). backup_date is "YYYYMMDD[-HHMMSS]".
# Modern pre-restore: soundtouch-{device_id}-{date}[-{time}]-pre-restore-{volume}.tar|.tgz
# Legacy: soundtouch-{volume}.tar|.tgz
_MODERN_RE = re.compile(
    r"^soundtouch-([A-Za-z0-9]+)-(\d{8}(?:-\d{6})?)-(pre-restore-)?"
    r"(rootfs|nv|update|config)\.(?:tar|tgz)$"
)
_LEGACY_RE = re.compile(r"^soundtouch-(rootfs|nv|update|config)\.(?:tar|tgz)$")


def _tar_flags(archive_path: str, operation: str) -> str:
    """tar flags for ``operation`` ("x" extract, "t" list): gzip only for .tgz archives."""
    gzip = "z" if archive_path.endswith((".tgz", ".tar.gz")) else ""
    return f"{operation}{gzip}f"


# Backup members are extracted here first, then validated and written atomically (GAP-01)
_EXTRACT_DIR = (
    "/tmp/oct-restore"  # nosec B108 - on the speaker, where root is the only user
)
_STOCK_CONFIG = (
    "opt/Bose/etc/SoundTouchSdkPrivateCfg.xml"  # written in place by old OCT versions
)
_OVERRIDES = ("mnt/nv/OverrideSdkPrivateCfg.xml", "mnt/nv/SoundTouchSdkPrivateCfg.xml")
_PRESETS_MEMBER = "mnt/nv/BoseApp-Persistence/1/Presets.xml"
_SPEAKER_TIMEOUT = 10.0
_SPEAKER_HTTP_PORT = 8090

# Map filename volume suffix to VolumeType value
_VOLUME_MAP = {
    "rootfs": "rootfs",
    "nv": "persistent",
    "update": "update",
    "config": "config",
}


def _speaker_keys(device_id: str, device_ip: str) -> set[str]:
    """What identifies a speaker: its id in any spelling, and its address (an id may be wrong)."""
    keys = set()
    if plain_id := re.sub(r"[^0-9A-Za-z]", "", device_id).upper():
        keys.add(f"id:{plain_id}")
    try:
        address = ipaddress.ip_address(device_ip.strip())
        keys.add(f"ip:{getattr(address, 'ipv4_mapped', None) or address}")
    except ValueError:
        keys.add(f"ip:{device_ip.strip().lower()}")
    return keys


class RestoreService:
    """Orchestrates the Restore Wizard steps.

    Composes existing services (WizardService for backup_all, BackupService
    for filename parsing) and adds restore-specific logic.
    """

    def __init__(self, wizard_service=None, device_repo=None, audit_repo=None) -> None:
        self._wizard_service = wizard_service
        self._device_repo = device_repo
        self._audit_repo = audit_repo
        # Keys of the speakers being restored. In memory is enough: OCT is one process.
        self._restoring: set[str] = set()

    @contextmanager
    def _only_restore_of(self, device_id: str, device_ip: str) -> Iterator[None]:
        """Hold the speaker for one restore, or refuse with a coded 409.

        No ``await`` between the check and the entry, so requests cannot slip in between.
        """
        keys = _speaker_keys(device_id, device_ip)
        if keys & self._restoring:
            raise_coded(
                409,
                RESTORE_ALREADY_RUNNING,
                "A restore for this speaker is already running; nothing new was started",
            )
        self._restoring |= keys
        try:
            yield
        finally:
            self._restoring -= keys

    async def _record(self, device_id: str, event: str, **detail: object) -> None:
        """Record a restore state in the wizard audit log (a reloaded page reads it back).

        Best effort: a failing log must never break a restore that writes to a speaker.
        """
        if self._audit_repo is None:
            return
        try:
            await self._audit_repo.add_entry(
                device_id=device_id,
                category="restore_operation",
                event=event,
                detail=json.dumps(detail) if detail else None,
            )
        except Exception as exc:
            logger.warning("Restore audit entry %s not stored: %s", event, exc)

    @staticmethod
    def _parse_backup_filename(filename: str) -> Optional[BackupFileInfo]:
        """Parse a backup filename and extract metadata.

        Returns BackupFileInfo or None if filename doesn't match any pattern.
        """
        match = _MODERN_RE.match(filename)
        if match:
            device_id, date, pre_restore, volume = match.groups()
            return BackupFileInfo(
                filename=filename,
                volume_type=_VOLUME_MAP[volume],
                file_path="",
                device_id=device_id,
                backup_date=date,
                is_pre_restore=pre_restore is not None,
            )

        match = _LEGACY_RE.match(filename)
        if match:
            volume = match.group(1)
            return BackupFileInfo(
                filename=filename,
                volume_type=_VOLUME_MAP[volume],
                file_path="",
            )

        return None

    async def _find_usb_backups(self, device_ip: str) -> list[BackupFileInfo]:
        """SSH to device and list backup files on USB stick.

        Returns list of parsed BackupFileInfo (excludes pre-restore files).
        """
        async with ssh_operation(device_ip, "find-backups") as ssh:
            # Check USB mount
            result = await ssh.execute("ls -d /media/sda1 2>/dev/null")
            if result.exit_code != 0 or not result.output.strip():
                return []

            # List backup directory
            result = await ssh.execute(
                "ls /media/sda1/oct-backup/*.tar /media/sda1/oct-backup/*.tgz 2>/dev/null | xargs -n1 basename"
            )
            if result.exit_code != 0 or not result.output.strip():
                return []

            files = []
            for line in result.output.strip().split("\n"):
                filename = line.strip()
                if not filename:
                    continue
                info = self._parse_backup_filename(filename)
                if info and not info.is_pre_restore:
                    info.file_path = f"/media/sda1/oct-backup/{filename}"
                    files.append(info)

            return files

    @staticmethod
    def _group_into_sets(files: list[BackupFileInfo]) -> list:
        """Group backup files into BackupSets by device_id + backup_date (date, and time if named).

        If the same volume exists as plain .tar and as gzip .tgz (the format changed between two
        backups of the same day), only one file per volume is kept: the .tar is preferred.
        """
        groups: dict[tuple, dict[str, BackupFileInfo]] = {}
        for f in files:
            key = (f.device_id, f.backup_date)
            per_volume = groups.setdefault(key, {})
            known = per_volume.get(f.volume_type)
            if known is None or (
                f.filename.endswith(".tar") and not known.filename.endswith(".tar")
            ):
                per_volume[f.volume_type] = f

        sets = []
        for (device_id, date), per_volume in groups.items():
            group_files = list(per_volume.values())
            sets.append(
                BackupSet(
                    device_id=device_id,
                    backup_date=date,
                    files=group_files,
                    is_legacy=device_id is None,
                )
            )
        return sets

    @staticmethod
    def _select_backup_set(sets: list, target_device_id: str) -> Optional["BackupSet"]:
        """Select best matching backup set for target device.

        Priority: device_id match (newest date) → legacy fallback → None.
        """
        # Find sets matching target device_id
        matching = [s for s in sets if s.device_id == target_device_id]
        if matching:
            # Pick newest by date
            matching.sort(key=lambda s: s.backup_date or "", reverse=True)
            selected = matching[0]
            selected.is_match = True
            return selected

        # Fallback to legacy (no device_id)
        legacy = [s for s in sets if s.is_legacy]
        if legacy:
            return legacy[0]

        return None

    async def _empty_scan_result(self, device_ip: str) -> BackupScanResult:
        """Scan result without backup files: USB stick missing or just empty."""
        async with ssh_operation(device_ip, "check-usb") as ssh:
            result = await ssh.execute("ls -d /media/sda1 2>/dev/null")
            usb_mounted = result.exit_code == 0 and bool(result.output.strip())

        if not usb_mounted:
            return BackupScanResult(
                usb_mounted=False,
                error="USB stick not detected at /media/sda1. Please insert USB stick and try again.",
            )
        return BackupScanResult(
            usb_mounted=True,
            error="No backup files found in /media/sda1/oct-backup/.",
        )

    async def _validate_choosable_sets(
        self, device_ip: str, sets: list[BackupSet], selected: BackupSet
    ) -> None:
        """Validate the archives of the sets the user can choose for the selected device."""
        choosable = [selected]
        if not selected.is_legacy:
            choosable = [s for s in sets if s.device_id == selected.device_id]
        async with ssh_operation(device_ip, "validate-archives") as ssh:
            for backup_set in choosable:
                has_config_archive = any(
                    f.volume_type == "config" for f in backup_set.files
                )
                for file_info in backup_set.files:
                    # the restore reads the small config archive instead of the rootfs archive, so
                    # the 140 MB rootfs archive is not listed (about 30 s) when a config archive exists
                    if file_info.volume_type == "rootfs" and has_config_archive:
                        continue
                    await self._validate_archive(ssh, file_info)

    async def scan_backups(self, device_ip: str, device_id: str) -> BackupScanResult:
        """Scan USB stick for backup files and auto-select matching set."""
        files = await self._find_usb_backups(device_ip)

        if not files:
            return await self._empty_scan_result(device_ip)

        sets = self._group_into_sets(files)

        selected = self._select_backup_set(sets, device_id)

        # Validate only the archives the user can choose to restore: the sets of the selected device
        # (each check lists a whole archive on the slow device CPU), so other devices' sets are not read.
        if selected is not None:
            await self._validate_choosable_sets(device_ip, sets, selected)

        error = None
        if selected is None:
            error = (
                f"No matching backup found for device {device_id}. "
                "Please provide the correct backup or choose Clean Restore."
            )

        return BackupScanResult(
            usb_mounted=True,
            selected_set=selected,
            all_sets=sets,
            error=error,
        )

    async def execute_restore(
        self,
        device_ip: str,
        device_id: str,
        restore_type: str,
        backup_set: Optional[dict] = None,
        skip_snapshot: bool = False,
    ) -> RestoreResult:
        """Execute full restore sequence, at most once per speaker at a time.

        Sequence: pre-snapshot → config → presets → hosts → ntp → remote_services → reboot.

        Raises:
            CodedApiError: 409 ``restore_already_running`` while a restore of the speaker runs
        """
        with self._only_restore_of(device_id, device_ip):
            return await self._run_restore(
                device_ip, device_id, restore_type, backup_set, skip_snapshot
            )

    async def _run_restore(
        self,
        device_ip: str,
        device_id: str,
        restore_type: str,
        backup_set: dict | None,
        skip_snapshot: bool,
    ) -> RestoreResult:
        start = time.time()
        steps: list[RestoreStep] = []
        await self._record(device_id, "started", restore_type=restore_type)

        async with ssh_operation(device_ip, "restore", write=True) as ssh:
            # ssh_operation(write=True) made / and /mnt/nv writable and restores their previous mode
            # Pre-restore snapshot
            if not skip_snapshot:
                step = await self._pre_restore_snapshot(device_ip, device_id)
                steps.append(step)

            # Config
            step = await self._restore_config(ssh, restore_type, backup_set)
            steps.append(step)

            # Presets
            step = await self._restore_presets(ssh, restore_type, backup_set)
            steps.append(step)

            # Hosts
            step = await self._restore_hosts(ssh)
            steps.append(step)

            # NTP
            step = await self._restore_ntp(ssh)
            steps.append(step)

            # Remote services
            step = await self._remove_remote_services(ssh)
            steps.append(step)

        for done in steps:
            await self._record(
                device_id, f"{done.name.value}:{done.status.value}", error=done.error
            )
        all_ok = all(
            s.status in (StepStatus.COMPLETED, StepStatus.SKIPPED) for s in steps
        )
        rebooted = False
        if all_ok:
            # GAP-40: the files take effect only after a reboot; a failed restore is not
            # rebooted, so the speaker is not restarted into a half-restored state.
            async with ssh_operation(device_ip, "restore-reboot") as ssh:
                step = await self._reboot_device(ssh)
            steps.append(step)
            await self._record(
                device_id, f"{step.name.value}:{step.status.value}", error=step.error
            )
            rebooted = step.status == StepStatus.COMPLETED
            all_ok = rebooted
            if self._device_repo:
                await self._device_repo.update_setup_status(device_id, "restored")

        return RestoreResult(
            success=all_ok,
            restore_type=restore_type,
            steps=steps,
            device_rebooted=rebooted,
            total_duration_seconds=time.time() - start,
        )

    async def _pre_restore_snapshot(
        self, device_ip: str, device_id: str
    ) -> RestoreStep:
        """Create pre-restore safety snapshot via backup_all()."""
        step = RestoreStep(name=RestoreStepName.PRE_SNAPSHOT)
        start = time.time()
        try:
            if self._wizard_service:
                result = await self._wizard_service.backup_all(device_ip, device_id)
                if result.get("success"):
                    step.status = StepStatus.COMPLETED
                    step.set_message("snapshot_saved", "Pre-restore snapshot saved")
                else:
                    step.status = StepStatus.FAILED
                    step.message = result.get("message", "Snapshot failed")
                    step.error = step.message
            else:
                step.status = StepStatus.SKIPPED
                step.set_message("snapshot_unavailable", "No wizard service available")
        except Exception as e:
            step.status = StepStatus.FAILED
            step.error = str(e)
            step.set_message("snapshot_failed", f"Snapshot failed: {e}", error=e)
        step.duration_seconds = time.time() - start
        return step

    async def _restore_config(
        self, ssh, restore_type: str, backup_set: Optional[dict] = None
    ) -> RestoreStep:
        """Restore the override (and, for old OCT setups, the stock config) or remove it."""
        step = RestoreStep(name=RestoreStepName.CONFIG)
        start = time.time()

        try:
            if restore_type == "backup" and backup_set:
                await self._restore_config_from_backup(ssh, backup_set)
            else:
                # Clean restore: delete overrides only, never firmware config
                for override in _OVERRIDES:
                    await ssh.execute(f"rm -f /{override}")

            step.status = StepStatus.COMPLETED
            step.set_message("config_restored", "Config files restored")
        except Exception as e:
            step.status = StepStatus.FAILED
            step.error = str(e)
            step.set_message(
                "config_restore_failed", f"Config restore failed: {e}", error=e
            )

        step.duration_seconds = time.time() - start
        return step

    async def _extract_member(self, ssh, archive: str, member: str) -> Optional[str]:
        """Content of *member* from *archive*, extracted into a temp folder (None if absent)."""
        await ssh.execute(f"rm -rf {_EXTRACT_DIR} && mkdir -p {_EXTRACT_DIR}")
        result = await ssh.execute(
            f"tar {_tar_flags(archive, 'x')} {archive} -C {_EXTRACT_DIR} {member} 2>/dev/null"
        )
        if result.exit_code != 0:
            return None
        read = await ssh.execute(f"cat {_EXTRACT_DIR}/{member}")
        return read.output if read.exit_code == 0 else None

    async def _restore_validated_config(self, ssh, archive: str, member: str) -> bool:
        """Validate a backed-up config file and write it atomically; False if not in backup."""
        content = await self._extract_member(ssh, archive, member)
        if content is None:
            return False
        validate_override_config(
            content
        )  # raises: a bad file must never reach the speaker
        await _write_file_atomic(ssh, f"/{member}", content)
        return True

    async def _restore_config_from_backup(self, ssh, backup_set: dict) -> None:
        files = backup_set.get("files", [])
        has_config_archive = any(f.get("volume_type") == "config" for f in files)
        try:
            for file_ref in files:
                archive = file_ref.get("file_path", "")
                vol = file_ref.get("volume_type", "")
                # The small config archive is read in about a second; the rootfs archive (the
                # whole 140 MB tar) only for backups made before the config archive existed.
                if vol == "config" or (vol == "rootfs" and not has_config_archive):
                    await self._restore_validated_config(ssh, archive, _STOCK_CONFIG)
                elif vol == "persistent":
                    for override in _OVERRIDES:
                        if not await self._restore_validated_config(
                            ssh, archive, override
                        ):
                            # Not in the backup: OCT created it, so it goes
                            await ssh.execute(f"rm -f /{override}")
        finally:
            await ssh.execute(f"rm -rf {_EXTRACT_DIR}")

    async def _restore_presets(
        self, ssh, restore_type: str = "clean", backup_set: Optional[dict] = None
    ) -> RestoreStep:
        """Restore presets through the speaker's own API (removePreset / storePreset).

        Writing Presets.xml while BoseApp runs is undone on the firmware reboot, which
        persists BoseApp's in-memory list (GAP-40). The API is persisted by BoseApp itself.
        """
        step = RestoreStep(name=RestoreStepName.PRESETS)
        start = time.time()
        speaker = f"http://{ssh.host}:{_SPEAKER_HTTP_PORT}"  # NOSONAR - speakers serve HTTP only

        try:
            wanted: dict[str, StdET.Element] = {}
            if restore_type == "backup" and backup_set:
                wanted = await self._backed_up_presets(ssh, backup_set)
            async with httpx.AsyncClient(timeout=_SPEAKER_TIMEOUT) as client:
                current = await client.get(f"{speaker}/presets")
                current.raise_for_status()
                on_speaker = {
                    p.get("id", "")
                    for p in ET.fromstring(current.text).findall("preset")
                }
                for slot, item in sorted(wanted.items()):
                    body = f'<preset id="{slot}">{StdET.tostring(item, encoding="unicode")}</preset>'
                    response = await client.post(
                        f"{speaker}/storePreset",
                        content=body,
                        headers={"Content-Type": "application/xml"},
                    )
                    response.raise_for_status()
                for slot in sorted(on_speaker - set(wanted)):
                    response = await client.post(
                        f"{speaker}/removePreset",
                        content=f'<preset id="{slot}"/>',
                        headers={"Content-Type": "application/xml"},
                    )
                    response.raise_for_status()

            step.status = StepStatus.COMPLETED
            removed = len(on_speaker - set(wanted))
            step.set_message(
                "presets_restored",
                f"{len(wanted)} presets restored, {removed} removed",
                restored=len(wanted),
                removed=removed,
            )
        except Exception as e:
            step.status = StepStatus.FAILED
            step.error = str(e)
            step.set_message(
                "presets_restore_failed", f"Preset restore failed: {e}", error=e
            )

        step.duration_seconds = time.time() - start
        return step

    async def _backed_up_presets(
        self, ssh, backup_set: dict
    ) -> dict[str, StdET.Element]:
        """slot -> ContentItem from the backup's Presets.xml (empty if it has none)."""
        try:
            for file_ref in backup_set.get("files", []):
                if file_ref.get("volume_type") != "persistent":
                    continue
                content = await self._extract_member(
                    ssh, file_ref.get("file_path", ""), _PRESETS_MEMBER
                )
                if content:
                    root = ET.fromstring(content)
                    return {
                        p.get("id", ""): item
                        for p in root.findall("preset")
                        if (item := p.find("ContentItem")) is not None
                    }
            return {}
        finally:
            await ssh.execute(f"rm -rf {_EXTRACT_DIR}")

    async def _restore_hosts(self, ssh) -> RestoreStep:
        """Remove OCT block from /etc/hosts."""
        step = RestoreStep(name=RestoreStepName.HOSTS)
        start = time.time()

        try:
            result = await ssh.execute("cat /etc/hosts")
            if result.exit_code != 0:
                step.status = StepStatus.FAILED
                step.error = "Failed to read /etc/hosts"
                step.set_message("hosts_read_failed", "Failed to read /etc/hosts")
                step.duration_seconds = time.time() - start
                return step

            content = result.output
            if "# OCT-START" not in content:
                step.status = StepStatus.SKIPPED
                step.set_message(
                    "hosts_clean", "No OCT block found in /etc/hosts (already clean)"
                )
                step.duration_seconds = time.time() - start
                return step

            # Strip OCT block
            clean_lines = []
            in_block = False
            for line in content.splitlines():
                if "# OCT-START" in line:
                    in_block = True
                    continue
                if "# OCT-END" in line:
                    in_block = False
                    continue
                if not in_block:
                    clean_lines.append(line)

            new_content = "\n".join(clean_lines) + "\n"

            # Never a truncating write onto the live file, never without localhost (GAP-04)
            require_localhost_entry(new_content)
            await _write_file_atomic(ssh, "/etc/hosts", new_content)

            step.status = StepStatus.COMPLETED
            step.set_message("hosts_restored", "OCT block removed from /etc/hosts")
        except Exception as e:
            step.status = StepStatus.FAILED
            step.error = str(e)
            step.set_message(
                "hosts_restore_failed", f"Hosts restore failed: {e}", error=e
            )

        step.duration_seconds = time.time() - start
        return step

    async def _restore_ntp(self, ssh) -> RestoreStep:
        """Restore /etc/ntpservers.txt from its pre-patch backup, if any."""
        step = RestoreStep(name=RestoreStepName.NTP)
        start = time.time()
        backup_path = (
            f"{SoundTouchNtpService.BACKUP_DIR}/{SoundTouchNtpService.BACKUP_NAME}"
        )

        try:
            check = await ssh.execute(
                f"test -f {backup_path} && echo 'exists' || echo 'missing'"
            )
            if "missing" in (check.output or ""):
                step.status = StepStatus.SKIPPED
                step.set_message("ntp_no_backup", "No NTP backup found (already clean)")
                step.duration_seconds = time.time() - start
                return step

            result = await ssh.execute(
                _atomic_copy_cmd(backup_path, SoundTouchNtpService.NTP_PATH)
            )
            if result.exit_code != 0:
                step.status = StepStatus.FAILED
                step.error = "Failed to restore /etc/ntpservers.txt from backup"
                step.set_message("ntp_copy_failed", step.error)
                step.duration_seconds = time.time() - start
                return step

            step.status = StepStatus.COMPLETED
            step.set_message("ntp_restored", "NTP servers restored from backup")
        except Exception as e:
            step.status = StepStatus.FAILED
            step.error = str(e)
            step.set_message("ntp_restore_failed", f"NTP restore failed: {e}", error=e)

        step.duration_seconds = time.time() - start
        return step

    async def _remove_remote_services(self, ssh) -> RestoreStep:
        """Delete /mnt/nv/remote_services to disable permanent SSH."""
        step = RestoreStep(name=RestoreStepName.REMOTE_SERVICES)
        start = time.time()

        try:
            await ssh.execute("rm -f /mnt/nv/remote_services")
            step.status = StepStatus.COMPLETED
            step.set_message(
                "remote_services_deleted", "/mnt/nv/remote_services deleted"
            )
        except Exception as e:
            step.status = StepStatus.FAILED
            step.error = str(e)
            step.set_message(
                "remote_services_failed",
                f"Failed to remove remote_services: {e}",
                error=e,
            )

        step.duration_seconds = time.time() - start
        return step

    async def _validate_archive(self, ssh, file_info: BackupFileInfo) -> None:
        """Validate a backup archive by checking its contents via tar listing.

        Sets file_info.validation_status and validation_message in-place.

        The archive is first checked for being readable and non-empty (first entries only), then searched for
        the expected path. The search must cover the whole listing: the rootfs archive lists bin/, boot/ and
        etc/ long before opt/Bose/, so looking at the first entries only produced a false warning.
        """
        from opencloudtouch.setup.restore_models import ValidationStatus

        expected = _EXPECTED_ARCHIVE_PREFIXES.get(file_info.volume_type)
        if not expected:
            return

        result = await ssh.execute(
            f"tar {_tar_flags(file_info.file_path, 't')} {file_info.file_path} 2>/dev/null | head -5"
        )
        if result.exit_code != 0:
            file_info.validation_status = ValidationStatus.INVALID
            file_info.validation_message = "Archive is corrupt or unreadable"
            file_info.validation_code = "archive_corrupt"
            return

        if not result.output.strip():
            file_info.validation_status = ValidationStatus.INVALID
            file_info.validation_message = "Archive is empty"
            file_info.validation_code = "archive_empty"
            return

        # Stops at the first match (tar then ends on SIGPIPE), so matching archives are fast.
        found = await ssh.execute(
            f"tar {_tar_flags(file_info.file_path, 't')} {file_info.file_path} 2>/dev/null | "
            + _ARCHIVE_PREFIX_SEARCH_AWK % expected,
            timeout=_ARCHIVE_SCAN_TIMEOUT_SECONDS,
        )
        if not found.success:
            file_info.validation_status = ValidationStatus.WARNING
            file_info.validation_message = (
                "Archive contents could not be verified (scan failed or timed out)"
            )
            file_info.validation_code = "archive_unverified"
            return

        if found.output.strip() != "1":
            file_info.validation_status = ValidationStatus.WARNING
            file_info.validation_message = (
                f"Expected paths starting with {expected} not found in archive"
            )
            file_info.validation_code = "archive_path_missing"
            file_info.validation_params = {"expected": expected}

    async def _reboot_device(self, ssh) -> RestoreStep:
        """Flush to flash, then reboot through the firmware's ``sys reboot`` (GAP-03)."""
        step = RestoreStep(name=RestoreStepName.REBOOT)
        start = time.time()

        try:
            await ssh.execute("sync")
            await sys_reboot(ssh.host)

            step.status = StepStatus.COMPLETED
            step.set_message("reboot_sent", "Reboot command sent")
        except Exception as e:
            step.status = StepStatus.FAILED
            step.error = str(e)
            step.set_message("reboot_failed", f"Reboot failed: {e}", error=e)

        step.duration_seconds = time.time() - start
        return step
