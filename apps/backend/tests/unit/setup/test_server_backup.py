"""Speaker backup kept on the OCT server (Milestone 12).

Evidence: the same file set and restore (OCT's setup files, then a firmware reboot) brought
the test speaker back byte-exact in every hardware run of 2026-12-05..07.
"""

import base64
import io
import tarfile
from contextlib import asynccontextmanager
from types import SimpleNamespace

import pytest

from opencloudtouch.setup.server_backup import BackupTooLargeError, ServerBackupService

_OVERRIDE = (
    "<SoundTouchSdkPrivateCfg><margeServerUrl>http://10.0.0.9:7778</margeServerUrl>"
    "<swUpdateUrl>http://10.0.0.9:7778/updates/soundtouch</swUpdateUrl>"
    "<bmxRegistryUrl>http://10.0.0.9:7778/bmx/registry/v1/services</bmxRegistryUrl>"
    "<statsServerUrl>http://10.0.0.9:7778</statsServerUrl>"
    "<usePandoraProductionServer>true</usePandoraProductionServer>"
    "<isZeroconfEnabled>true</isZeroconfEnabled>"
    "<saveMargeCustomerReport>false</saveMargeCustomerReport></SoundTouchSdkPrivateCfg>"
)


def _tar(files: dict[str, str]) -> bytes:
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w") as tar:
        for name, text in files.items():
            data = text.encode()
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
    return buffer.getvalue()


class FakeSsh:
    def __init__(self, archive: bytes):
        self.archive, self.commands, self.writes = archive, [], {}

    async def execute(self, command, timeout=None):
        self.commands.append(command)
        if command.startswith("tar cf - "):
            return SimpleNamespace(
                success=True,
                exit_code=0,
                output=base64.b64encode(self.archive).decode(),
                error="",
            )
        return SimpleNamespace(success=True, exit_code=0, output="", error="")


def _service(tmp_path, ssh, reboot_ok=True):
    @asynccontextmanager
    async def ssh_factory(ip, name, *, write=False):
        ssh.write_mode = write
        yield ssh

    class Repo:
        async def get_by_device_id(self, device_id):
            return SimpleNamespace(device_id=device_id, ip="10.0.0.79")

    written = {}

    async def write_atomic(_ssh, path, content):
        written[path] = content

    async def reboot(_ssh):
        return SimpleNamespace(
            name=SimpleNamespace(value="reboot"),
            status=SimpleNamespace(value="completed" if reboot_ok else "failed"),
            ok=reboot_ok,
            error=None,
        )

    service = ServerBackupService(
        tmp_path,
        Repo(),
        ssh_factory=ssh_factory,
        write_atomic=write_atomic,
        reboot=reboot,
    )
    return service, written


@pytest.mark.asyncio
async def test_backup_is_stored_with_checksums(tmp_path):
    archive = _tar(
        {
            "mnt/nv/OverrideSdkPrivateCfg.xml": _OVERRIDE,
            "etc/hosts": "127.0.0.1 localhost\n",
        }
    )
    service, _ = _service(tmp_path, FakeSsh(archive))

    info = await service.create("689E194F7D2F")

    assert info.size == len(archive)
    assert len(info.sha256) == 64
    assert set(info.files) == {"mnt/nv/OverrideSdkPrivateCfg.xml", "etc/hosts"}
    assert [b.id for b in service.list("689E194F7D2F")] == [info.id]
    stored = tmp_path / "backups" / "689E194F7D2F" / f"{info.id}.tar"
    assert stored.read_bytes() == archive


@pytest.mark.asyncio
async def test_only_the_last_five_are_kept(tmp_path):
    service, _ = _service(
        tmp_path, FakeSsh(_tar({"etc/hosts": "127.0.0.1 localhost\n"}))
    )
    ids = []
    for i in range(7):
        service._now = lambda i=i: f"2026120{i}T120000Z"
        ids.append((await service.create("689E194F7D2F")).id)
    assert [b.id for b in service.list("689E194F7D2F")] == list(reversed(ids[2:]))


@pytest.mark.asyncio
async def test_an_oversized_backup_is_refused_and_not_stored(tmp_path):
    service, _ = _service(tmp_path, FakeSsh(b"x" * (2 * 1024 * 1024 + 1)))
    with pytest.raises(BackupTooLargeError):
        await service.create("689E194F7D2F")
    assert service.list("689E194F7D2F") == []


@pytest.mark.parametrize("bad", ["../x", "20261207T120000Z/../../a", "x" * 3])
def test_backup_ids_cannot_escape_the_folder(tmp_path, bad):
    service, _ = _service(tmp_path, FakeSsh(b""))
    with pytest.raises(LookupError):
        service.delete("689E194F7D2F", bad)


@pytest.mark.asyncio
async def test_restore_writes_oct_setup_files_and_reboots(tmp_path):
    archive = _tar(
        {
            "mnt/nv/OverrideSdkPrivateCfg.xml": _OVERRIDE,
            "etc/hosts": "127.0.0.1 localhost\n",
            "etc/ntpservers.txt": "pool.ntp.org\n",
            "mnt/nv/BoseApp-Persistence/1/Presets.xml": "<presets/>",
        }
    )
    ssh = FakeSsh(archive)
    service, written = _service(tmp_path, ssh)
    info = await service.create("689E194F7D2F")

    result = await service.restore("689E194F7D2F", info.id)

    assert result.success
    assert result.device_rebooted
    assert written == {
        "/mnt/nv/OverrideSdkPrivateCfg.xml": _OVERRIDE,
        "/etc/hosts": "127.0.0.1 localhost\n",
        "/etc/ntpservers.txt": "pool.ntp.org\n",
    }  # firmware persistence (Presets.xml) is not written back (GAP-40)
    # files OCT's setup creates that the backup did not hold are removed
    assert any("rm -f /mnt/nv/hosts_backup" in c for c in ssh.commands)


@pytest.mark.asyncio
async def test_a_backup_without_override_removes_the_override(tmp_path):
    ssh = FakeSsh(_tar({"etc/hosts": "127.0.0.1 localhost\n"}))
    service, written = _service(tmp_path, ssh)
    info = await service.create("689E194F7D2F")

    await service.restore("689E194F7D2F", info.id)

    assert any("rm -f /mnt/nv/OverrideSdkPrivateCfg.xml" in c for c in ssh.commands)
    assert "/etc/hosts" in written


@pytest.mark.asyncio
async def test_an_invalid_override_is_never_written(tmp_path):
    bad = _tar(
        {
            "mnt/nv/OverrideSdkPrivateCfg.xml": "<SoundTouchSdkPrivateCfg><margeServerUrl></margeServerUrl></SoundTouchSdkPrivateCfg>"
        }
    )
    service, written = _service(tmp_path, FakeSsh(bad))
    info = await service.create("689E194F7D2F")

    result = await service.restore("689E194F7D2F", info.id)

    assert not result.success
    assert not result.device_rebooted
    assert written == {}
