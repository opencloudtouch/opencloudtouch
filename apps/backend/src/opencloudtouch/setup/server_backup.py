"""Speaker backup kept on the OCT server (Milestone 12, Recovery).

A backup is a tar of ``/mnt/nv``, ``/etc/hosts`` and ``/etc/ntpservers.txt`` read over SSH
(30-50 KB on a SoundTouch 10). It holds music-service credentials (``Sources.xml``), so it
stays in OCT's data directory: never logged, exported or offered for download.

A restore writes back only the files OCT's setup changes (override, hosts, NTP) and reboots
through the firmware; the firmware's own persistence is not written while BoseApp runs
(GAP-40). This is the procedure that brought the test speaker back byte-exact in every
hardware run of 2026-12-05..07.
"""

from __future__ import annotations

import base64
import hashlib
import io
import json
import logging
import re
import tarfile
import time
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime
from pathlib import Path

from opencloudtouch.core.speaker_lock import Hold, SpeakerLock
from opencloudtouch.setup.config_service import validate_override_config
from opencloudtouch.setup.persistence_service import _write_file_atomic
from opencloudtouch.setup.restore_models import (
    RestoreResult,
    RestoreStep,
    RestoreStepName,
    StepStatus,
)
from opencloudtouch.setup.wizard_helpers import ssh_operation

logger = logging.getLogger(__name__)

BACKUP_PATHS = "/mnt/nv /etc/hosts /etc/ntpservers.txt"
MAX_BYTES = 2 * 1024 * 1024
KEEP = 5
_ID = re.compile(r"^\d{8}T\d{6}Z$")
_OVERRIDES = (
    "mnt/nv/OverrideSdkPrivateCfg.xml",
    "mnt/nv/OverrideSdkPrivateCfg.xml.oct-backup",
)
# Written by OCT's setup; restored byte-exact, or removed when the backup did not have them
_SETUP_FILES = (*_OVERRIDES, "mnt/nv/hosts_backup", "mnt/nv/ntpservers_backup")
_SYSTEM_FILES = ("etc/hosts", "etc/ntpservers.txt")  # always there, never removed


def _read_backup_files(path: Path) -> dict[str, str]:
    """The setup and system files that the backup archive holds, by name."""
    files = {}
    with tarfile.open(path) as tar:
        for name in (*_SETUP_FILES, *_SYSTEM_FILES):
            try:
                member = tar.getmember(name)
            except KeyError:
                continue
            handle = tar.extractfile(member) if member.isfile() else None
            if handle is not None:
                files[name] = handle.read().decode("utf-8")
    return files


class BackupTooLargeError(Exception):
    """The speaker's backup exceeds the size limit: nothing is stored."""


@dataclass
class BackupInfo:
    id: str
    device_id: str
    created_at: str
    size: int
    sha256: str
    files: dict[str, str] = field(default_factory=dict)  # name -> md5


async def _firmware_reboot(ssh) -> RestoreStep:
    from opencloudtouch.setup.restore_service import RestoreService

    return await RestoreService()._reboot_device(ssh)


class ServerBackupService:
    def __init__(
        self,
        data_dir: Path | str,
        device_repo,
        ssh_factory=ssh_operation,
        write_atomic=_write_file_atomic,
        reboot=_firmware_reboot,
        speaker_lock: SpeakerLock | None = None,
    ) -> None:
        self._root = Path(data_dir) / "backups"
        self._device_repo = device_repo
        self._ssh = ssh_factory
        self._write = write_atomic
        self._reboot = reboot
        self._speaker_lock = speaker_lock or SpeakerLock(device_repo)
        self._now = lambda: datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")

    def _folder(self, device_id: str) -> Path:
        if not re.fullmatch(r"[0-9A-Fa-f]{12}", device_id):
            raise LookupError(device_id)
        return self._root / device_id.upper()

    def _path(self, device_id: str, backup_id: str) -> Path:
        if not _ID.fullmatch(backup_id):
            raise LookupError(backup_id)
        return self._folder(device_id) / f"{backup_id}.tar"

    async def _ip(self, device_id: str) -> str:
        device = await self._device_repo.get_by_device_id(device_id)
        if device is None:
            raise LookupError(device_id)
        return device.ip

    async def create(self, device_id: str) -> BackupInfo:
        """Back the speaker up, never in the middle of a restore: a half-restored state would
        be stored as a good backup and could push the oldest one out.

        Raises:
            CodedApiError: 409 ``restore_already_running`` while a restore of the speaker runs
        """
        async with self._speaker_lock.shared(device_id=device_id):
            return await self._create(device_id)

    async def _create(self, device_id: str) -> BackupInfo:
        ip = await self._ip(device_id)
        async with self._ssh(ip, "server-backup") as ssh:
            result = await ssh.execute(
                f"tar cf - {BACKUP_PATHS} 2>/dev/null | base64", timeout=120.0
            )
        data = base64.b64decode(result.output or "")
        if len(data) > MAX_BYTES:
            raise BackupTooLargeError(f"{len(data)} bytes")
        files = {}
        with tarfile.open(fileobj=io.BytesIO(data)) as tar:
            for member in tar.getmembers():
                handle = tar.extractfile(member) if member.isfile() else None
                if handle is not None:
                    files[member.name] = hashlib.md5(
                        handle.read(), usedforsecurity=False
                    ).hexdigest()
        info = BackupInfo(
            id=self._now(),
            device_id=device_id.upper(),
            created_at=datetime.now(UTC).isoformat(),
            size=len(data),
            sha256=hashlib.sha256(data).hexdigest(),
            files=files,
        )
        folder = self._folder(device_id)
        folder.mkdir(parents=True, exist_ok=True)
        tar_path = folder / f"{info.id}.tar"
        tar_path.write_bytes(data)
        tar_path.chmod(0o600)  # holds music-service credentials
        (folder / f"{info.id}.json").write_text(
            json.dumps(asdict(info)), encoding="utf-8"
        )
        for old in self.list(device_id)[KEEP:]:
            self.delete(device_id, old.id)
        logger.info(
            "Server backup %s of %s: %d bytes, %d files",
            info.id,
            device_id,
            info.size,
            len(files),
        )
        return info

    def list(self, device_id: str) -> list[BackupInfo]:
        folder = self._folder(device_id)
        if not folder.is_dir():
            return []
        infos = [
            BackupInfo(**json.loads(p.read_text(encoding="utf-8")))
            for p in folder.glob("*.json")
            if _ID.fullmatch(p.stem) and (folder / f"{p.stem}.tar").is_file()
        ]
        return sorted(infos, key=lambda b: b.id, reverse=True)

    def delete(self, device_id: str, backup_id: str) -> None:
        path = self._path(device_id, backup_id)
        if not path.is_file():
            raise LookupError(backup_id)
        path.unlink()
        path.with_suffix(".json").unlink(missing_ok=True)

    async def restore(self, device_id: str, backup_id: str) -> RestoreResult:
        """Write the backup back and restart; the speaker is changed by nothing else meanwhile.

        Raises:
            CodedApiError: 409 ``restore_already_running`` while a restore of the speaker runs,
                409 ``speaker_change_running`` while another change of the speaker runs
        """
        async with self._speaker_lock.exclusive(device_id=device_id) as hold:
            return await self._restore(hold, device_id, backup_id)

    async def _restore(
        self, hold: Hold, device_id: str, backup_id: str
    ) -> RestoreResult:
        start = time.time()
        path = self._path(device_id, backup_id)
        if not path.is_file():
            raise LookupError(backup_id)
        if hashlib.sha256(path.read_bytes()).hexdigest() != self._stored_sha(
            device_id, backup_id
        ):
            return RestoreResult(
                success=False,
                restore_type="server_backup",
                steps=[
                    RestoreStep(
                        name=RestoreStepName.CONFIG,
                        status=StepStatus.FAILED,
                        error="Backup file damaged",
                    )
                ],
            )
        files = _read_backup_files(path)
        step = RestoreStep(name=RestoreStepName.CONFIG)
        try:
            for name in _OVERRIDES:
                if name in files:
                    validate_override_config(
                        files[name]
                    )  # never write a boot-loop config
        except ValueError as exc:
            step.status, step.error = (
                StepStatus.FAILED,
                f"Override in the backup is unusable: {exc}",
            )
            return RestoreResult(
                success=False, restore_type="server_backup", steps=[step]
            )

        ip = await self._ip(device_id)
        async with self._ssh(ip, "server-backup-restore", write=True) as ssh:
            for name in (*_SETUP_FILES, *_SYSTEM_FILES):
                if name in files:
                    await self._write(ssh, f"/{name}", files[name])
                elif name not in _SYSTEM_FILES:
                    await ssh.execute(
                        f"rm -f /{name}"
                    )  # created by OCT's setup after the backup
        step.status = StepStatus.COMPLETED
        async with self._ssh(ip, "server-backup-reboot") as ssh:
            reboot = await self._reboot(ssh)
            rebooted = (
                getattr(reboot.status, "value", reboot.status)
                == StepStatus.COMPLETED.value
            )
            if rebooted:
                hold.restarting()
        logger.info(
            "Server backup %s restored to %s (rebooted=%s)",
            backup_id,
            device_id,
            rebooted,
        )
        return RestoreResult(
            success=rebooted,
            restore_type="server_backup",
            steps=[step, reboot],
            device_rebooted=rebooted,
            total_duration_seconds=time.time() - start,
        )

    def _stored_sha(self, device_id: str, backup_id: str) -> str:
        meta = self._path(device_id, backup_id).with_suffix(".json")
        return json.loads(meta.read_text(encoding="utf-8")).get("sha256", "")
