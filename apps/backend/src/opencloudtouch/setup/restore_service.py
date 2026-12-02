"""Restore Wizard orchestration service.

Handles backup scanning and restore execution for undoing all OCT
modifications on a SoundTouch device.
"""

import logging
import re
import time
from pathlib import Path
from typing import Optional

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
# Modern: soundtouch-{device_id}-{date}-{volume}.tar (uncompressed) or .tgz (older, gzip)
# Modern pre-restore: soundtouch-{device_id}-{date}-pre-restore-{volume}.tar|.tgz
# Legacy: soundtouch-{volume}.tar|.tgz
_MODERN_RE = re.compile(
    r"^soundtouch-([A-Za-z0-9]+)-(\d{8})-(pre-restore-)?(rootfs|nv|update|config)\.(?:tar|tgz)$"
)
_LEGACY_RE = re.compile(r"^soundtouch-(rootfs|nv|update|config)\.(?:tar|tgz)$")


def _tar_flags(archive_path: str, operation: str) -> str:
    """tar flags for ``operation`` ("x" extract, "t" list): gzip only for .tgz archives."""
    gzip = "z" if archive_path.endswith((".tgz", ".tar.gz")) else ""
    return f"{operation}{gzip}f"


# Map filename volume suffix to VolumeType value
_VOLUME_MAP = {
    "rootfs": "rootfs",
    "nv": "persistent",
    "update": "update",
    "config": "config",
}


class RestoreService:
    """Orchestrates the Restore Wizard steps.

    Composes existing services (WizardService for backup_all, BackupService
    for filename parsing) and adds restore-specific logic.
    """

    def __init__(self, wizard_service=None, device_repo=None) -> None:
        self._wizard_service = wizard_service
        self._device_repo = device_repo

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
        """Group backup files into BackupSets by device_id + date.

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

    async def scan_backups(self, device_ip: str, device_id: str) -> BackupScanResult:
        """Scan USB stick for backup files and auto-select matching set."""
        files = await self._find_usb_backups(device_ip)

        if not files:
            # Determine if USB not mounted or just empty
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

        sets = self._group_into_sets(files)

        selected = self._select_backup_set(sets, device_id)

        # Validate only the archives that would be restored: each check lists a whole archive on
        # the slow device CPU (about 30 s for the 140 MB rootfs), so the other sets are not read.
        if selected is not None:
            has_config_archive = any(f.volume_type == "config" for f in selected.files)
            async with ssh_operation(device_ip, "validate-archives") as ssh:
                for file_info in selected.files:
                    # the restore reads the small config archive instead of the rootfs archive, so the
                    # 140 MB rootfs archive is not listed (about 30 s) when a config archive exists
                    if file_info.volume_type == "rootfs" and has_config_archive:
                        continue
                    await self._validate_archive(ssh, file_info)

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
        """Execute full restore sequence.

        Sequence: pre-snapshot → config → presets → hosts → ntp → remote_services → reboot.
        """
        start = time.time()
        steps: list[RestoreStep] = []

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

        # Update setup_status
        if self._device_repo:
            await self._device_repo.update_setup_status(device_id, "restored")

        all_ok = all(
            s.status in (StepStatus.COMPLETED, StepStatus.SKIPPED) for s in steps
        )

        return RestoreResult(
            success=all_ok,
            restore_type=restore_type,
            steps=steps,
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
        """Restore config XML files."""
        step = RestoreStep(name=RestoreStepName.CONFIG)
        start = time.time()

        # Override paths that OCT may have created
        override_paths = [
            "/mnt/nv/OverrideSdkPrivateCfg.xml",
            "/mnt/nv/SoundTouchSdkPrivateCfg.xml",
        ]

        try:
            if restore_type == "backup" and backup_set:
                await self._extract_config_from_backup(ssh, backup_set, override_paths)
            else:
                # Clean restore: delete overrides only, never firmware config
                for override in override_paths:
                    await ssh.execute(f"rm -f {override}")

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

    async def _extract_config_from_backup(
        self, ssh, backup_set: dict, override_paths: list[str]
    ) -> None:
        """Extract config files from backup archives on device."""
        files = backup_set.get("files", [])
        has_config_archive = any(f.get("volume_type") == "config" for f in files)
        for file_ref in files:
            file_path = file_ref.get("file_path", "")
            vol = file_ref.get("volume_type", "")
            # The small config archive is read in about a second; the rootfs archive (the whole 140 MB tar)
            # only for backups made before the config archive existed.
            if vol == "config" or (vol == "rootfs" and not has_config_archive):
                await ssh.execute(
                    f"tar {_tar_flags(file_path, 'x')} {file_path} -C / "
                    "opt/Bose/etc/SoundTouchSdkPrivateCfg.xml 2>/dev/null"
                )
            elif vol == "persistent":
                await self._extract_or_delete_overrides(ssh, file_path, override_paths)

    async def _extract_or_delete_overrides(
        self, ssh, archive_path: str, override_paths: list[str]
    ) -> None:
        """Try extracting overrides from archive; delete if not present."""
        for override in override_paths:
            result = await ssh.execute(
                f"tar {_tar_flags(archive_path, 'x')} {archive_path} -C / "
                f"{override.lstrip('/')} 2>/dev/null"
            )
            if result.exit_code != 0:
                # Not in archive → delete override (OCT created it)
                await ssh.execute(f"rm -f {override}")

    async def _restore_presets(
        self, ssh, restore_type: str = "clean", backup_set: Optional[dict] = None
    ) -> RestoreStep:
        """Restore presets to empty template or from backup."""
        step = RestoreStep(name=RestoreStepName.PRESETS)
        start = time.time()

        try:
            # Find Presets.xml on device
            result = await ssh.execute("find /mnt/nv -name Presets.xml 2>/dev/null")
            if result.exit_code != 0 or not result.output.strip():
                step.status = StepStatus.SKIPPED
                step.set_message(
                    "presets_clean", "No Presets.xml found on device (already clean)"
                )
                step.duration_seconds = time.time() - start
                return step

            preset_path = result.output.strip().split("\n")[0].strip()

            if restore_type == "backup" and backup_set:
                extracted = await self._extract_presets_from_backup(
                    ssh, backup_set, preset_path
                )
                if not extracted:
                    await self._write_empty_presets(ssh, preset_path)
            else:
                await self._write_empty_presets(ssh, preset_path)

            step.status = StepStatus.COMPLETED
            step.set_message(
                "presets_restored",
                f"Presets restored at {preset_path}",
                path=preset_path,
            )
        except Exception as e:
            step.status = StepStatus.FAILED
            step.error = str(e)
            step.set_message(
                "presets_restore_failed", f"Preset restore failed: {e}", error=e
            )

        step.duration_seconds = time.time() - start
        return step

    async def _extract_presets_from_backup(
        self, ssh, backup_set: dict, preset_path: str
    ) -> bool:
        """Try extracting Presets.xml from nv archive. Returns True on success."""
        for file_ref in backup_set.get("files", []):
            if file_ref.get("volume_type") != "persistent":
                continue
            file_path = file_ref.get("file_path", "")
            r = await ssh.execute(
                f"tar {_tar_flags(file_path, 'x')} {file_path} -C / "
                f"{preset_path.lstrip('/')} 2>/dev/null"
            )
            if r.exit_code == 0:
                return True
        return False

    async def _write_empty_presets(self, ssh, preset_path: str) -> None:
        """Replace BoseApp's Presets.xml with the empty template, atomically."""
        template_path = Path(__file__).parent / "data" / "empty_presets.xml"
        content = template_path.read_text(encoding="utf-8")
        await _write_file_atomic(ssh, preset_path, content)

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
        """Reboot the device via SSH."""
        step = RestoreStep(name=RestoreStepName.REBOOT)
        start = time.time()

        try:
            # Send reboot command (may disconnect SSH)
            try:
                await ssh.execute("reboot")
            except Exception:
                # SSH disconnect on reboot is expected
                pass

            step.status = StepStatus.COMPLETED
            step.set_message("reboot_sent", "Reboot command sent")
        except Exception as e:
            step.status = StepStatus.FAILED
            step.error = str(e)
            step.set_message("reboot_failed", f"Reboot failed: {e}", error=e)

        step.duration_seconds = time.time() - start
        return step
