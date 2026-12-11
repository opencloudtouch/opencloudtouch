"""Hardware-test helper for the ONE test speaker (never used by OCT itself, never in CI).

The speaker address comes only from OCT_HW_SPEAKER_IP; there is no default, so it cannot reach
another speaker by accident. Commands (run from apps/backend):

  python scripts/hw_speaker.py backup <dir>    tar of /mnt/nv, /etc/hosts, /etc/ntpservers.txt
                                              plus md5-before.txt (read-only on the speaker)
  python scripts/hw_speaker.py run "<cmd>"     run one shell command over SSH, print its output
  python scripts/hw_speaker.py restore <dir>   write the OCT-related files back byte-exact from
                                              <dir>/testgeraet-backup.tar (atomic, rootfs ro again)
  python scripts/hw_speaker.py restore-reboot  OCT's restore reboot step (sync + sys reboot)

Secrets are never printed by this script; callers mask what they print themselves.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import os
import pathlib
import sys
import tarfile

# Import OCT from this checkout, never from another installed copy
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from opencloudtouch.setup.ssh_client import SoundTouchSSHClient  # noqa: E402

BACKUP_PATHS = "/mnt/nv /etc/hosts /etc/ntpservers.txt"
# Files OCT's setup writes; restored byte-exact (persistence written by the firmware stays)
RESTORE_FILES = (
    "mnt/nv/OverrideSdkPrivateCfg.xml",
    "mnt/nv/OverrideSdkPrivateCfg.xml.oct-backup",
    "mnt/nv/hosts_backup",
    "etc/hosts",
    "etc/ntpservers.txt",
)
# Created by OCT's setup steps; removed when the backup did not have them
CREATED_BY_SETUP = ("mnt/nv/ntpservers_backup",)
# Always present on a speaker, so never removed
_SYSTEM_FILES = ("etc/hosts", "etc/ntpservers.txt")


def speaker_ip() -> str:
    ip = os.environ.get("OCT_HW_SPEAKER_IP", "").strip()
    if not ip:
        raise SystemExit("OCT_HW_SPEAKER_IP is not set: refusing to guess a speaker")
    return ip


async def run(ssh: SoundTouchSSHClient, command: str, timeout: float = 120.0) -> str:
    result = await ssh.execute(command, timeout=timeout)
    if not result.success:
        raise SystemExit(f"FAILED: {command[:60]}: {result.error} {result.output}")
    return result.output or ""


async def backup(ssh: SoundTouchSSHClient, out: pathlib.Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    data = base64.b64decode(
        await run(ssh, f"tar cf - {BACKUP_PATHS} 2>/dev/null | base64", 300.0)
    )
    (out / "testgeraet-backup.tar").write_bytes(data)
    sums = await run(
        ssh,
        "md5sum /etc/hosts /etc/ntpservers.txt /mnt/nv/OverrideSdkPrivateCfg.xml "
        "/mnt/nv/BoseApp-Persistence/1/*.xml 2>/dev/null; true",  # a reset speaker lacks some
    )
    (out / "md5-before.txt").write_text(sums)
    print(len(data), "bytes", hashlib.sha256(data).hexdigest())


def backup_files(tar_path: pathlib.Path) -> dict[str, bytes]:
    """The restorable files from the backup, read in memory (nothing extracted to disk)."""
    files: dict[str, bytes] = {}
    with tarfile.open(tar_path) as tar:
        for name in RESTORE_FILES:
            try:
                member = tar.getmember(name)
            except KeyError:
                continue
            if member.isfile():
                handle = tar.extractfile(member)
                if handle is not None:
                    files[name] = handle.read()
    return files


def files_to_remove(in_backup: set[str]) -> list[str]:
    """OCT files the backup did not hold: the setup created them, so the restore deletes them
    (a speaker backed up after a reset has no override; keeping one would leave it on OCT).
    """
    candidates = [n for n in RESTORE_FILES + CREATED_BY_SETUP if n not in _SYSTEM_FILES]
    return [n for n in candidates if n not in in_backup]


async def restore(ssh: SoundTouchSSHClient, src: pathlib.Path) -> None:
    files = backup_files(src / "testgeraet-backup.tar")
    if not files:
        raise SystemExit("backup holds none of the OCT files: nothing restored")
    await run(ssh, "mount -o remount,rw /")
    try:
        for name, content in files.items():
            target = "/" + name
            payload = base64.b64encode(content).decode()
            # temp next to the target, sync, same-filesystem rename: never a half file
            await run(
                ssh,
                f"echo '{payload}' | base64 -d > {target}.oct-restore && sync "
                f"&& mv {target}.oct-restore {target}",
            )
    finally:
        await run(ssh, "sync; mount -o remount,ro /")
    with tarfile.open(src / "testgeraet-backup.tar") as tar:
        names = set(tar.getnames())
    for name in files_to_remove(names):
        await run(ssh, f"rm -f /{name}; sync")
    print(await run(ssh, "md5sum " + " ".join("/" + n for n in files)))
    print(
        await run(
            ssh,
            "mount | grep ubi0:rootfs; ls /mnt/nv /etc | grep -e oct-restore -e oct-new "
            "|| echo clean",
        )
    )


async def restore_reboot(ssh: SoundTouchSSHClient) -> None:
    from opencloudtouch.setup.restore_service import RestoreService

    print("uptime before:", (await run(ssh, "uptime")).strip())
    step = await RestoreService()._reboot_device(ssh)
    print("step:", step.status, step.error)


async def main(argv: list[str]) -> None:
    if len(argv) < 2 or argv[1] not in ("backup", "run", "restore", "restore-reboot"):
        raise SystemExit(__doc__)
    command = argv[1]
    if command in ("backup", "run", "restore") and len(argv) < 3:
        raise SystemExit(__doc__)
    async with SoundTouchSSHClient(speaker_ip()) as ssh:
        if command == "backup":
            await backup(ssh, pathlib.Path(argv[2]))
        elif command == "run":
            print(await run(ssh, argv[2]))
        elif command == "restore":
            await restore(ssh, pathlib.Path(argv[2]))
        else:
            await restore_reboot(ssh)


if __name__ == "__main__":
    asyncio.run(main(sys.argv))
