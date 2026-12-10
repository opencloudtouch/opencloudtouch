"""scripts/hw_speaker.py: what a restore takes from a backup (no speaker involved)."""

import importlib.util
import io
import pathlib
import tarfile

import pytest

_SCRIPT = pathlib.Path(__file__).resolve().parents[2] / "scripts" / "hw_speaker.py"
_spec = importlib.util.spec_from_file_location("hw_speaker", _SCRIPT)
hw_speaker = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(hw_speaker)


def _tar(path: pathlib.Path, files: dict[str, bytes], links: dict[str, str]) -> None:
    with tarfile.open(path, "w") as tar:
        for name, data in files.items():
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
        for name, target in links.items():
            info = tarfile.TarInfo(name)
            info.type = tarfile.SYMTYPE
            info.linkname = target
            tar.addfile(info)


def test_restore_takes_only_the_oct_files_as_regular_files(tmp_path):
    backup = tmp_path / "b.tar"
    _tar(
        backup,
        {
            "etc/hosts": b"127.0.0.1 localhost\n",
            "mnt/nv/OverrideSdkPrivateCfg.xml": b"<SoundTouchSdkPrivateCfg/>",
            "mnt/nv/BoseApp-Persistence/1/Sources.xml": b"<secret/>",
        },
        {"etc/ntpservers.txt": "/etc/passwd"},  # a link is never followed or written
    )

    files = hw_speaker.backup_files(backup)

    assert files == {
        "etc/hosts": b"127.0.0.1 localhost\n",
        "mnt/nv/OverrideSdkPrivateCfg.xml": b"<SoundTouchSdkPrivateCfg/>",
    }
    assert not (tmp_path / "etc").exists()  # nothing extracted to disk


def test_no_speaker_address_means_no_connection(monkeypatch):
    monkeypatch.delenv("OCT_HW_SPEAKER_IP", raising=False)
    with pytest.raises(SystemExit, match="OCT_HW_SPEAKER_IP"):
        hw_speaker.speaker_ip()


def test_restore_removes_oct_files_the_backup_did_not_have():
    """A speaker backed up after a reset has no override: the restore must delete the one the
    wizard created, or the speaker keeps pointing at the test OCT."""
    in_backup = {"etc/hosts", "etc/ntpservers.txt", "mnt/nv/hosts_backup"}

    assert hw_speaker.files_to_remove(in_backup) == [
        "mnt/nv/OverrideSdkPrivateCfg.xml",
        "mnt/nv/OverrideSdkPrivateCfg.xml.oct-backup",
        "mnt/nv/ntpservers_backup",
    ]
    assert hw_speaker.files_to_remove(
        set()
    ) and "etc/hosts" not in hw_speaker.files_to_remove(set())
