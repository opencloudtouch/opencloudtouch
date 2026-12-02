"""Unit tests for RestoreService."""

import shutil
import subprocess
from collections.abc import Sequence
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from opencloudtouch.setup.restore_models import (
    BackupFileInfo,
    BackupSet,
    RestoreResult,
    RestoreStep,
    RestoreStepName,
    StepStatus,
    ValidationStatus,
)
from opencloudtouch.setup.restore_service import (
    _ARCHIVE_PREFIX_SEARCH_AWK,
    _EXPECTED_ARCHIVE_PREFIXES,
    RestoreService,
)


class TestRestoreModels:
    """Smoke tests to verify restore models are importable and constructible."""

    def test_backup_file_info_defaults(self):
        info = BackupFileInfo(
            filename="soundtouch-ABC123-20250512-rootfs.tgz",
            volume_type="rootfs",
            file_path="/media/sda1/oct-backup/soundtouch-ABC123-20250512-rootfs.tgz",
        )
        assert info.device_id is None
        assert info.is_pre_restore is False
        assert info.validation_status == ValidationStatus.VALID

    def test_backup_set_defaults(self):
        bs = BackupSet()
        assert bs.files == []
        assert bs.is_legacy is False
        assert bs.is_match is False

    def test_restore_step_defaults(self):
        step = RestoreStep(name=RestoreStepName.CONFIG)
        assert step.status == StepStatus.PENDING
        assert step.duration_seconds == 0.0

    def test_restore_result_defaults(self):
        result = RestoreResult()
        assert result.success is False
        assert result.restore_type == "clean"
        assert result.steps == []


class TestParseBackupFilename:
    """T010: Tests for _parse_backup_filename()."""

    def test_modern_filename_rootfs(self):
        info = RestoreService._parse_backup_filename(
            "soundtouch-ABC123DEF456-20250512-rootfs.tgz"
        )
        assert info.device_id == "ABC123DEF456"
        assert info.backup_date == "20250512"
        assert info.volume_type == "rootfs"
        assert info.is_pre_restore is False

    def test_modern_filename_nv(self):
        info = RestoreService._parse_backup_filename(
            "soundtouch-ABC123DEF456-20250512-nv.tgz"
        )
        assert info.device_id == "ABC123DEF456"
        assert info.backup_date == "20250512"
        assert info.volume_type == "persistent"

    def test_modern_filename_update(self):
        info = RestoreService._parse_backup_filename(
            "soundtouch-ABC123DEF456-20250512-update.tgz"
        )
        assert info.device_id == "ABC123DEF456"
        assert info.volume_type == "update"

    def test_legacy_filename_rootfs(self):
        info = RestoreService._parse_backup_filename("soundtouch-rootfs.tgz")
        assert info.device_id is None
        assert info.backup_date is None
        assert info.volume_type == "rootfs"

    def test_legacy_filename_nv(self):
        info = RestoreService._parse_backup_filename("soundtouch-nv.tgz")
        assert info.volume_type == "persistent"
        assert info.device_id is None

    def test_pre_restore_detected(self):
        info = RestoreService._parse_backup_filename(
            "soundtouch-ABC123DEF456-20250512-pre-restore-rootfs.tgz"
        )
        assert info.is_pre_restore is True
        assert info.volume_type == "rootfs"

    def test_unknown_filename_returns_none(self):
        info = RestoreService._parse_backup_filename("random-file.txt")
        assert info is None


class TestSelectBackupSet:
    """T016: Tests for _select_backup_set()."""

    def test_exact_device_id_match(self):
        from opencloudtouch.setup.restore_models import BackupFileInfo, BackupSet

        sets = [
            BackupSet(
                device_id="ABC123",
                backup_date="20250512",
                files=[
                    BackupFileInfo(
                        filename="soundtouch-ABC123-20250512-rootfs.tgz",
                        volume_type="rootfs",
                        file_path="/media/sda1/oct-backup/soundtouch-ABC123-20250512-rootfs.tgz",
                        device_id="ABC123",
                        backup_date="20250512",
                    )
                ],
            ),
            BackupSet(
                device_id="OTHER789",
                backup_date="20250101",
                files=[
                    BackupFileInfo(
                        filename="soundtouch-OTHER789-20250101-rootfs.tgz",
                        volume_type="rootfs",
                        file_path="/media/sda1/oct-backup/soundtouch-OTHER789-20250101-rootfs.tgz",
                        device_id="OTHER789",
                    )
                ],
            ),
        ]
        selected = RestoreService._select_backup_set(sets, "ABC123")
        assert selected is not None
        assert selected.device_id == "ABC123"
        assert selected.is_match is True

    def test_legacy_fallback(self):
        from opencloudtouch.setup.restore_models import BackupFileInfo, BackupSet

        sets = [
            BackupSet(
                device_id=None,
                is_legacy=True,
                files=[
                    BackupFileInfo(
                        filename="soundtouch-rootfs.tgz",
                        volume_type="rootfs",
                        file_path="/media/sda1/oct-backup/soundtouch-rootfs.tgz",
                    )
                ],
            ),
        ]
        selected = RestoreService._select_backup_set(sets, "ABC123")
        assert selected is not None
        assert selected.is_legacy is True

    def test_no_match_returns_none(self):
        from opencloudtouch.setup.restore_models import BackupFileInfo, BackupSet

        sets = [
            BackupSet(
                device_id="OTHER789",
                files=[
                    BackupFileInfo(
                        filename="soundtouch-OTHER789-20250101-rootfs.tgz",
                        volume_type="rootfs",
                        file_path="/media/sda1/oct-backup/soundtouch-OTHER789-20250101-rootfs.tgz",
                        device_id="OTHER789",
                    )
                ],
            ),
        ]
        selected = RestoreService._select_backup_set(sets, "ABC123")
        assert selected is None

    def test_newest_date_preferred(self):
        from opencloudtouch.setup.restore_models import BackupFileInfo, BackupSet

        sets = [
            BackupSet(
                device_id="ABC123",
                backup_date="20250101",
                files=[
                    BackupFileInfo(
                        filename="soundtouch-ABC123-20250101-rootfs.tgz",
                        volume_type="rootfs",
                        file_path="/media/sda1/oct-backup/soundtouch-ABC123-20250101-rootfs.tgz",
                        device_id="ABC123",
                        backup_date="20250101",
                    )
                ],
            ),
            BackupSet(
                device_id="ABC123",
                backup_date="20250512",
                files=[
                    BackupFileInfo(
                        filename="soundtouch-ABC123-20250512-rootfs.tgz",
                        volume_type="rootfs",
                        file_path="/media/sda1/oct-backup/soundtouch-ABC123-20250512-rootfs.tgz",
                        device_id="ABC123",
                        backup_date="20250512",
                    )
                ],
            ),
        ]
        selected = RestoreService._select_backup_set(sets, "ABC123")
        assert selected is not None
        assert selected.backup_date == "20250512"


class TestFindUsbBackups:
    """T012: Tests for _find_usb_backups() with mocked SSH."""

    @pytest.fixture
    def service(self):
        return RestoreService()

    @pytest.mark.asyncio
    async def test_usb_not_mounted(self, service):
        mock_ssh = AsyncMock()
        mock_ssh.execute.return_value = MagicMock(output="", stderr="", exit_code=1)
        mock_ctx = AsyncMock()
        mock_ctx.__aenter__.return_value = mock_ssh
        mock_ctx.__aexit__.return_value = False

        with patch(
            "opencloudtouch.setup.restore_service.ssh_operation",
            return_value=mock_ctx,
        ):
            result = await service._find_usb_backups("192.168.1.50")
            assert result == []

    @pytest.mark.asyncio
    async def test_lists_tgz_files(self, service):
        mock_ssh = AsyncMock()
        mock_ssh.execute.side_effect = [
            MagicMock(output="/media/sda1", stderr="", exit_code=0),
            MagicMock(
                output="soundtouch-ABC123-20250512-rootfs.tgz\nsoundtouch-ABC123-20250512-nv.tgz\n",
                stderr="",
                exit_code=0,
            ),
        ]
        mock_ctx = AsyncMock()
        mock_ctx.__aenter__.return_value = mock_ssh
        mock_ctx.__aexit__.return_value = False

        with patch(
            "opencloudtouch.setup.restore_service.ssh_operation",
            return_value=mock_ctx,
        ):
            files = await service._find_usb_backups("192.168.1.50")
            assert len(files) == 2
            assert files[0].volume_type == "rootfs"
            assert files[1].volume_type == "persistent"


class TestRestoreHosts:
    """T034: Tests for _restore_hosts()."""

    @pytest.fixture
    def service(self):
        return RestoreService()

    @pytest.mark.asyncio
    async def test_removes_oct_block(self, service):
        hosts_content = (
            "127.0.0.1 localhost\n"
            "# OCT-START\n"
            "192.168.1.100 bose.vtuner.com\n"
            "192.168.1.100 streaming.bose.com\n"
            "# OCT-END\n"
            "192.168.1.1 router\n"
        )
        mock_ssh = AsyncMock()
        mock_ssh.execute.side_effect = [
            # Read /etc/hosts
            MagicMock(output=hosts_content, exit_code=0),
            # Write back
            MagicMock(output="", exit_code=0),
        ]

        step = await service._restore_hosts(mock_ssh)
        assert step.status == StepStatus.COMPLETED
        # Verify the written content doesn't contain OCT block
        write_call = mock_ssh.execute.call_args_list[1]
        written_cmd = write_call[0][0]  # command string
        # GAP-04: never a truncating write onto the live file
        assert "> /etc/hosts.oct-new && sync && mv /etc/hosts.oct-new /etc/hosts" in (
            written_cmd
        )
        import base64 as b64mod

        b64_str = written_cmd.split("'")[1]
        decoded = b64mod.b64decode(b64_str).decode()
        assert "OCT-START" not in decoded
        assert "router" in decoded
        assert "localhost" in decoded

    @pytest.mark.asyncio
    async def test_skips_if_no_oct_block(self, service):
        hosts_content = "127.0.0.1 localhost\n192.168.1.1 router\n"
        mock_ssh = AsyncMock()
        mock_ssh.execute.return_value = MagicMock(output=hosts_content, exit_code=0)

        step = await service._restore_hosts(mock_ssh)
        assert step.status == StepStatus.SKIPPED


class TestRestoreNtp:
    """Issue #469: Tests for _restore_ntp()."""

    @pytest.fixture
    def service(self):
        return RestoreService()

    @pytest.mark.asyncio
    async def test_restores_from_backup_when_present(self, service):
        mock_ssh = AsyncMock()
        mock_ssh.execute.side_effect = [
            MagicMock(output="exists", exit_code=0),  # test -f backup
            MagicMock(output="", exit_code=0),  # cp backup -> /etc/ntpservers.txt
        ]

        step = await service._restore_ntp(mock_ssh)

        assert step.status == StepStatus.COMPLETED
        cp_call = mock_ssh.execute.call_args_list[1][0][0]
        # GAP-04: copy next to the target, then same-filesystem rename
        assert (
            "/etc/ntpservers.txt.oct-new && sync && "
            "mv /etc/ntpservers.txt.oct-new /etc/ntpservers.txt" in cp_call
        )

    @pytest.mark.asyncio
    async def test_skips_when_no_backup_exists(self, service):
        mock_ssh = AsyncMock()
        mock_ssh.execute.return_value = MagicMock(output="missing", exit_code=0)

        step = await service._restore_ntp(mock_ssh)

        assert step.status == StepStatus.SKIPPED
        mock_ssh.execute.assert_called_once()

    @pytest.mark.asyncio
    async def test_failed_copy_marks_step_failed(self, service):
        mock_ssh = AsyncMock()
        mock_ssh.execute.side_effect = [
            MagicMock(output="exists", exit_code=0),  # test -f backup
            MagicMock(output="", exit_code=1),  # cp fails
        ]

        step = await service._restore_ntp(mock_ssh)

        assert step.status == StepStatus.FAILED


class TestRemoveRemoteServices:
    """T036: Tests for _remove_remote_services()."""

    @pytest.fixture
    def service(self):
        return RestoreService()

    @pytest.mark.asyncio
    async def test_removes_file(self, service):
        mock_ssh = AsyncMock()
        mock_ssh.execute.return_value = MagicMock(output="", exit_code=0)

        step = await service._remove_remote_services(mock_ssh)
        assert step.status == StepStatus.COMPLETED
        mock_ssh.execute.assert_called_once()
        cmd = mock_ssh.execute.call_args[0][0]
        assert "rm -f" in cmd
        assert "remote_services" in cmd

    @pytest.mark.asyncio
    async def test_idempotent_no_error(self, service):
        mock_ssh = AsyncMock()
        # rm -f never errors even if file doesn't exist
        mock_ssh.execute.return_value = MagicMock(output="", exit_code=0)

        step = await service._remove_remote_services(mock_ssh)
        assert step.status == StepStatus.COMPLETED


class TestRestorePresets:
    """T032: Tests for _restore_presets()."""

    @pytest.fixture
    def service(self):
        return RestoreService()

    @pytest.mark.asyncio
    async def test_clean_mode_copies_template(self, service):
        mock_ssh = AsyncMock()
        mock_ssh.execute.side_effect = [
            # find Presets.xml
            MagicMock(
                output="/mnt/nv/BoseApp-Persistence/1/Presets.xml\n",
                exit_code=0,
            ),
            # write file (base64 pipe or scp)
            MagicMock(output="", exit_code=0),
        ]

        step = await service._restore_presets(mock_ssh, restore_type="clean")
        assert step.status == StepStatus.COMPLETED
        # Never a truncating write onto BoseApp's live persistence file
        write_cmd = mock_ssh.execute.call_args_list[1][0][0]
        path = "/mnt/nv/BoseApp-Persistence/1/Presets.xml"
        assert f"> {path}.oct-new && sync && mv {path}.oct-new {path}" in write_cmd

    @pytest.mark.asyncio
    async def test_skips_if_no_presets_found(self, service):
        mock_ssh = AsyncMock()
        mock_ssh.execute.return_value = MagicMock(output="", exit_code=1)

        step = await service._restore_presets(mock_ssh, restore_type="clean")
        assert step.status == StepStatus.SKIPPED


class TestValidateArchive:
    """T014: Tests for _validate_archive().

    _validate_archive() runs two SSH commands: (1) the first tar entries (readable / not empty) and
    (2) an awk search over the whole listing that prints 1 when an entry starts with the expected prefix.
    """

    @pytest.fixture
    def service(self):
        return RestoreService()

    @staticmethod
    def _info(volume_type: str, suffix: str) -> BackupFileInfo:
        return BackupFileInfo(
            filename=f"soundtouch-ABC-20250512-{suffix}.tgz",
            volume_type=volume_type,
            file_path=f"/media/sda1/oct-backup/soundtouch-ABC-20250512-{suffix}.tgz",
        )

    @staticmethod
    def _ssh(first_entries: str, search_output: str = "1\n", search_ok: bool = True):
        mock_ssh = AsyncMock()
        mock_ssh.execute.side_effect = [
            MagicMock(output=first_entries, exit_code=0, success=True),
            MagicMock(output=search_output, exit_code=0, success=search_ok),
        ]
        return mock_ssh

    @pytest.mark.asyncio
    async def test_valid_rootfs_archive(self, service):
        # The first entries are bin/ and etc/ (as in a real rootfs archive); opt/Bose/ comes much later.
        mock_ssh = self._ssh("bin/\nbin/busybox\netc/\n")
        info = self._info("rootfs", "rootfs")
        await service._validate_archive(mock_ssh, info)
        assert info.validation_status == ValidationStatus.VALID

    @pytest.mark.asyncio
    async def test_rootfs_search_covers_whole_listing(self, service):
        """Regression: only the first 20 entries were checked, so opt/Bose/ was never found in rootfs."""
        mock_ssh = self._ssh("bin/\n")
        await service._validate_archive(mock_ssh, self._info("rootfs", "rootfs"))

        search_cmd = mock_ssh.execute.await_args_list[1][0][0]
        assert "head -20" not in search_cmd
        assert "opt/Bose/" in search_cmd
        assert search_cmd.startswith(
            "tar tzf /media/sda1/oct-backup/soundtouch-ABC-20250512-rootfs.tgz"
        )
        assert "awk" in search_cmd

    @pytest.mark.asyncio
    async def test_valid_nv_archive(self, service):
        mock_ssh = self._ssh("mnt/nv/Presets.xml\nmnt/nv/SoundTouchSdkPrivateCfg.xml\n")
        info = self._info("persistent", "nv")
        await service._validate_archive(mock_ssh, info)
        assert info.validation_status == ValidationStatus.VALID
        assert "mnt/nv/" in mock_ssh.execute.await_args_list[1][0][0]

    @pytest.mark.asyncio
    async def test_update_archive_is_checked_for_mnt_update(self, service):
        """Regression: update archives hold mnt/update/..., not opt/Bose/ (always gave a false warning)."""
        mock_ssh = self._ssh("mnt/update/\nmnt/update/firmware.bin\n")
        info = self._info("update", "update")
        await service._validate_archive(mock_ssh, info)
        assert info.validation_status == ValidationStatus.VALID
        search_cmd = mock_ssh.execute.await_args_list[1][0][0]
        assert "mnt/update/" in search_cmd
        assert "opt/Bose/" not in search_cmd

    @pytest.mark.asyncio
    async def test_corrupt_archive(self, service):
        mock_ssh = AsyncMock()
        mock_ssh.execute.return_value = MagicMock(output="", exit_code=2)
        info = self._info("rootfs", "rootfs")
        await service._validate_archive(mock_ssh, info)
        assert info.validation_status == ValidationStatus.INVALID
        assert "corrupt" in info.validation_message
        assert info.validation_code == "archive_corrupt"

    @pytest.mark.asyncio
    async def test_empty_archive(self, service):
        mock_ssh = AsyncMock()
        mock_ssh.execute.return_value = MagicMock(output="", exit_code=0)
        info = self._info("rootfs", "rootfs")
        await service._validate_archive(mock_ssh, info)
        assert info.validation_status == ValidationStatus.INVALID
        assert "empty" in info.validation_message
        assert info.validation_code == "archive_empty"

    @pytest.mark.asyncio
    async def test_wrong_paths_gives_warning(self, service):
        mock_ssh = self._ssh(
            "usr/local/bin/something\nvar/log/test.log\n", search_output="0\n"
        )
        info = self._info("rootfs", "rootfs")
        await service._validate_archive(mock_ssh, info)
        assert info.validation_status == ValidationStatus.WARNING
        assert "opt/Bose/" in info.validation_message
        assert info.validation_code == "archive_path_missing"
        assert info.validation_params == {"expected": "opt/Bose/"}

    @pytest.mark.asyncio
    async def test_failed_scan_gives_unverified_warning_not_missing_path(self, service):
        """A scan that fails or times out must not claim the path is missing."""
        mock_ssh = self._ssh("bin/\n", search_output="", search_ok=False)
        info = self._info("rootfs", "rootfs")
        await service._validate_archive(mock_ssh, info)
        assert info.validation_status == ValidationStatus.WARNING
        assert "could not be verified" in info.validation_message
        assert "not found" not in info.validation_message
        assert info.validation_code == "archive_unverified"


@pytest.mark.skipif(shutil.which("awk") is None, reason="awk is not installed")
class TestArchivePrefixSearchAwk:
    """Runs the real awk program the service sends over SSH against realistic `tar tzf` listings."""

    @staticmethod
    def _scan(prefix: str, entries: Sequence[str]) -> str:
        proc = subprocess.run(
            _ARCHIVE_PREFIX_SEARCH_AWK % prefix,
            shell=True,
            input="".join(f"{e}\n" for e in entries),
            capture_output=True,
            text=True,
            timeout=10,
            check=True,
        )
        return proc.stdout.strip()

    ROOTFS = (
        "bin/",
        "bin/busybox",
        "etc/",
        "etc/passwd",
        "opt/",
        "opt/Bose/",
        "opt/Bose/etc/Sources.xml",
    )

    def test_expected_prefix_present_is_found(self):
        assert self._scan("opt/Bose/", self.ROOTFS) == "1"

    def test_prefix_found_late_in_listing(self):
        entries = [f"usr/lib/file{i}" for i in range(5000)] + ["opt/Bose/x"]
        assert self._scan("opt/Bose/", entries) == "1"

    def test_leading_dot_slash_is_ignored(self):
        assert (
            self._scan("mnt/nv/", ["./", "./mnt/", "./mnt/nv/BoseApp-Persistence/1"])
            == "1"
        )

    def test_unexpected_content_is_flagged(self):
        assert (
            self._scan("opt/Bose/", ["bin/", "etc/passwd", "var/log/messages"]) == "0"
        )

    def test_prefix_must_be_at_start_of_entry(self):
        assert self._scan("mnt/nv/", ["backup/mnt/nv/file", "xmnt/nv/file"]) == "0"

    def test_empty_listing_is_flagged(self):
        assert self._scan("mnt/update/", []) == "0"

    @pytest.mark.parametrize("volume", sorted(_EXPECTED_ARCHIVE_PREFIXES))
    def test_each_volume_prefix_matches_only_its_own_archive(self, volume):
        listings = {
            "config": ["opt/Bose/etc/SoundTouchSdkPrivateCfg.xml"],
            "rootfs": ["bin/", "opt/Bose/app"],
            "persistent": ["mnt/nv/", "mnt/nv/data"],
            "update": ["mnt/update/", "mnt/update/fw.bin"],
        }
        for name, entries in listings.items():
            same = name == volume or {name, volume} == {
                "rootfs",
                "config",
            }  # both live under opt/Bose/
            expected = "1" if same else "0"
            assert self._scan(_EXPECTED_ARCHIVE_PREFIXES[volume], entries) == expected


class TestPreRestoreSnapshot:
    """T028: Tests for _pre_restore_snapshot()."""

    @pytest.mark.asyncio
    async def test_snapshot_success(self):
        mock_wizard = AsyncMock()
        mock_wizard.backup_all.return_value = {"success": True}
        service = RestoreService(wizard_service=mock_wizard)

        step = await service._pre_restore_snapshot("192.168.1.100", "ABC123")
        assert step.status == StepStatus.COMPLETED
        assert step.name == RestoreStepName.PRE_SNAPSHOT

    @pytest.mark.asyncio
    async def test_snapshot_failure(self):
        mock_wizard = AsyncMock()
        mock_wizard.backup_all.return_value = {"success": False, "message": "USB full"}
        service = RestoreService(wizard_service=mock_wizard)

        step = await service._pre_restore_snapshot("192.168.1.100", "ABC123")
        assert step.status == StepStatus.FAILED
        assert "USB full" in step.message

    @pytest.mark.asyncio
    async def test_snapshot_exception(self):
        mock_wizard = AsyncMock()
        mock_wizard.backup_all.side_effect = RuntimeError("SSH failed")
        service = RestoreService(wizard_service=mock_wizard)

        step = await service._pre_restore_snapshot("192.168.1.100", "ABC123")
        assert step.status == StepStatus.FAILED
        assert "SSH failed" in step.error

    @pytest.mark.asyncio
    async def test_snapshot_skipped_without_wizard(self):
        service = RestoreService(wizard_service=None)

        step = await service._pre_restore_snapshot("192.168.1.100", "ABC123")
        assert step.status == StepStatus.SKIPPED


class TestRebootDevice:
    """T038: Tests for _reboot_device()."""

    @pytest.fixture
    def service(self):
        return RestoreService()

    @pytest.mark.asyncio
    async def test_reboot_syncs_then_uses_firmware_reboot(self, service):
        """GAP-03: sync, then the firmware's ``sys reboot``; never a raw ``reboot``."""
        mock_ssh = AsyncMock()
        mock_ssh.host = "192.168.1.100"
        mock_ssh.execute.return_value = MagicMock(output="", exit_code=0)

        with patch(
            "opencloudtouch.setup.restore_service.sys_reboot", new_callable=AsyncMock
        ) as reboot:
            step = await service._reboot_device(mock_ssh)

        assert step.status == StepStatus.COMPLETED
        assert step.name == RestoreStepName.REBOOT
        assert "Reboot command sent" in step.message
        mock_ssh.execute.assert_called_once_with("sync")
        reboot.assert_awaited_once_with("192.168.1.100")

    @pytest.mark.asyncio
    async def test_unreachable_cli_fails_the_step(self, service):
        mock_ssh = AsyncMock()
        mock_ssh.host = "192.168.1.100"
        mock_ssh.execute.return_value = MagicMock(output="", exit_code=0)

        with patch(
            "opencloudtouch.setup.restore_service.sys_reboot",
            new_callable=AsyncMock,
            side_effect=ConnectionRefusedError("CLI down"),
        ):
            step = await service._reboot_device(mock_ssh)

        assert step.status == StepStatus.FAILED


class TestExecuteRestoreOrchestration:
    """T040: Tests for execute_restore() full orchestration."""

    @pytest.mark.asyncio
    async def test_clean_restore_all_steps_pass(self):
        mock_wizard = AsyncMock()
        mock_wizard.backup_all.return_value = {"success": True}
        mock_repo = AsyncMock()
        service = RestoreService(wizard_service=mock_wizard, device_repo=mock_repo)

        mock_ssh = AsyncMock()
        mock_ssh.execute.return_value = MagicMock(output="", exit_code=0)
        mock_ctx = AsyncMock()
        mock_ctx.__aenter__.return_value = mock_ssh
        mock_ctx.__aexit__.return_value = False

        with patch(
            "opencloudtouch.setup.restore_service.ssh_operation",
            return_value=mock_ctx,
        ):
            result = await service.execute_restore("192.168.1.100", "ABC123", "clean")

        assert result.success is True
        assert result.restore_type == "clean"
        assert len(result.steps) >= 4
        mock_repo.update_setup_status.assert_called_once_with("ABC123", "restored")

    @pytest.mark.asyncio
    async def test_restore_with_skip_snapshot(self):
        service = RestoreService()

        mock_ssh = AsyncMock()
        mock_ssh.execute.return_value = MagicMock(output="", exit_code=0)
        mock_ctx = AsyncMock()
        mock_ctx.__aenter__.return_value = mock_ssh
        mock_ctx.__aexit__.return_value = False

        with patch(
            "opencloudtouch.setup.restore_service.ssh_operation",
            return_value=mock_ctx,
        ):
            result = await service.execute_restore(
                "192.168.1.100", "ABC123", "clean", skip_snapshot=True
            )

        # No pre-snapshot step when skipped
        step_names = [s.name for s in result.steps]
        assert RestoreStepName.PRE_SNAPSHOT not in step_names

    @pytest.mark.asyncio
    async def test_step_failure_tracked(self):
        service = RestoreService()

        mock_ssh = AsyncMock()
        # cat /etc/hosts fails → _restore_hosts will fail
        mock_ssh.execute.side_effect = [
            MagicMock(output="", exit_code=0),  # rm -f overrides (config step1)
            MagicMock(output="", exit_code=0),  # rm -f overrides (config step2)
            MagicMock(output="", exit_code=1),  # find Presets.xml → not found
            MagicMock(output="", exit_code=1),  # cat /etc/hosts → fail
            MagicMock(
                output="missing", exit_code=0
            ),  # test -f ntp backup → missing, skip
            MagicMock(output="", exit_code=0),  # rm -f remote_services
        ]
        mock_ctx = AsyncMock()
        mock_ctx.__aenter__.return_value = mock_ssh
        mock_ctx.__aexit__.return_value = False

        with patch(
            "opencloudtouch.setup.restore_service.ssh_operation",
            return_value=mock_ctx,
        ):
            result = await service.execute_restore(
                "192.168.1.100", "ABC123", "clean", skip_snapshot=True
            )

        # At least some steps should exist
        assert len(result.steps) >= 3
        # Hosts step should be failed
        hosts_step = next(
            (s for s in result.steps if s.name == RestoreStepName.HOSTS), None
        )
        assert hosts_step is not None
        assert hosts_step.status == StepStatus.FAILED


class TestScanBackupsOrchestration:
    """Additional coverage tests for scan_backups() orchestration."""

    @pytest.mark.asyncio
    async def test_scan_usb_not_mounted(self):
        service = RestoreService()

        mock_ssh = AsyncMock()
        # _find_usb_backups: USB not mounted
        mock_ssh.execute.return_value = MagicMock(output="", exit_code=1)
        mock_ctx = AsyncMock()
        mock_ctx.__aenter__.return_value = mock_ssh
        mock_ctx.__aexit__.return_value = False

        with patch(
            "opencloudtouch.setup.restore_service.ssh_operation",
            return_value=mock_ctx,
        ):
            result = await service.scan_backups("192.168.1.100", "ABC123")

        assert result.usb_mounted is False
        assert "not detected" in result.error

    @pytest.mark.asyncio
    async def test_scan_usb_mounted_but_empty(self):
        service = RestoreService()

        call_count = [0]

        def create_ctx(*args, **kwargs):
            mock_ssh = AsyncMock()
            if call_count[0] == 0:
                # _find_usb_backups: USB mounted, no files
                mock_ssh.execute.side_effect = [
                    MagicMock(output="/media/sda1", exit_code=0),
                    MagicMock(output="", exit_code=1),
                ]
            else:
                # check-usb: USB is mounted
                mock_ssh.execute.return_value = MagicMock(
                    output="/media/sda1", exit_code=0
                )
            call_count[0] += 1
            ctx = AsyncMock()
            ctx.__aenter__.return_value = mock_ssh
            ctx.__aexit__.return_value = False
            return ctx

        with patch(
            "opencloudtouch.setup.restore_service.ssh_operation",
            side_effect=create_ctx,
        ):
            result = await service.scan_backups("192.168.1.100", "ABC123")

        assert result.usb_mounted is True
        assert "No backup files" in result.error

    @pytest.mark.asyncio
    async def test_scan_with_validation_and_selection(self):
        service = RestoreService()

        call_count = [0]

        def create_ctx(*args, **kwargs):
            mock_ssh = AsyncMock()
            if call_count[0] == 0:
                # _find_usb_backups: files found
                mock_ssh.execute.side_effect = [
                    MagicMock(output="/media/sda1", exit_code=0),
                    MagicMock(
                        output="soundtouch-ABC123-20260101-rootfs.tgz\nsoundtouch-ABC123-20260101-nv.tgz\n",
                        exit_code=0,
                    ),
                ]
            else:
                # validate-archives: valid archives
                mock_ssh.execute.return_value = MagicMock(
                    output="opt/Bose/etc/config.xml\n", exit_code=0
                )
            call_count[0] += 1
            ctx = AsyncMock()
            ctx.__aenter__.return_value = mock_ssh
            ctx.__aexit__.return_value = False
            return ctx

        with patch(
            "opencloudtouch.setup.restore_service.ssh_operation",
            side_effect=create_ctx,
        ):
            result = await service.scan_backups("192.168.1.100", "ABC123")

        assert result.usb_mounted is True
        assert result.selected_set is not None
        assert result.selected_set.device_id == "ABC123"
        assert result.error is None

    @pytest.mark.asyncio
    async def test_scan_no_matching_device(self):
        service = RestoreService()

        call_count = [0]

        def create_ctx(*args, **kwargs):
            mock_ssh = AsyncMock()
            if call_count[0] == 0:
                mock_ssh.execute.side_effect = [
                    MagicMock(output="/media/sda1", exit_code=0),
                    MagicMock(
                        output="soundtouch-OTHER-20260101-rootfs.tgz\n",
                        exit_code=0,
                    ),
                ]
            else:
                mock_ssh.execute.return_value = MagicMock(
                    output="opt/Bose/etc/config.xml\n", exit_code=0
                )
            call_count[0] += 1
            ctx = AsyncMock()
            ctx.__aenter__.return_value = mock_ssh
            ctx.__aexit__.return_value = False
            return ctx

        with patch(
            "opencloudtouch.setup.restore_service.ssh_operation",
            side_effect=create_ctx,
        ):
            result = await service.scan_backups("192.168.1.100", "ABC123")

        assert result.selected_set is None
        assert "No matching backup" in result.error


class TestRestoreConfigBackupMode:
    """Coverage tests for _restore_config() in backup mode."""

    @pytest.fixture
    def service(self):
        return RestoreService()

    @pytest.mark.asyncio
    async def test_backup_mode_extracts_and_cleans(self, service):
        mock_ssh = AsyncMock()
        mock_ssh.execute.return_value = MagicMock(output="", exit_code=0)

        backup_set = {
            "files": [
                {
                    "file_path": "/media/sda1/oct-backup/rootfs.tgz",
                    "volume_type": "rootfs",
                },
                {
                    "file_path": "/media/sda1/oct-backup/nv.tgz",
                    "volume_type": "persistent",
                },
            ]
        }

        step = await service._restore_config(mock_ssh, "backup", backup_set)
        assert step.status == StepStatus.COMPLETED
        # Should have called tar for rootfs and persistent
        assert mock_ssh.execute.call_count >= 3

    @pytest.mark.asyncio
    async def test_backup_mode_deletes_override_on_extract_fail(self, service):
        mock_ssh = AsyncMock()
        # First call (rootfs tar) succeeds, then persistent tar fails, then rm succeeds
        mock_ssh.execute.side_effect = [
            MagicMock(output="", exit_code=0),  # rootfs tar
            MagicMock(output="", exit_code=1),  # nv tar extract fail (override 1)
            MagicMock(output="", exit_code=0),  # rm -f override 1
            MagicMock(output="", exit_code=1),  # nv tar extract fail (override 2)
            MagicMock(output="", exit_code=0),  # rm -f override 2
        ]

        backup_set = {
            "files": [
                {"file_path": "/media/sda1/rootfs.tgz", "volume_type": "rootfs"},
                {"file_path": "/media/sda1/nv.tgz", "volume_type": "persistent"},
            ]
        }

        step = await service._restore_config(mock_ssh, "backup", backup_set)
        assert step.status == StepStatus.COMPLETED

    @pytest.mark.asyncio
    async def test_config_exception_captured(self, service):
        mock_ssh = AsyncMock()
        mock_ssh.execute.side_effect = RuntimeError("SSH crashed")

        step = await service._restore_config(mock_ssh, "clean")
        assert step.status == StepStatus.FAILED
        assert "SSH crashed" in step.error


class TestRestorePresetsBackupMode:
    """Coverage tests for _restore_presets() in backup mode."""

    @pytest.fixture
    def service(self):
        return RestoreService()

    @pytest.mark.asyncio
    async def test_backup_mode_extract_success(self, service):
        mock_ssh = AsyncMock()
        mock_ssh.execute.side_effect = [
            # find Presets.xml
            MagicMock(output="/mnt/nv/BoseApp/Presets.xml\n", exit_code=0),
            # tar extract from nv archive succeeds
            MagicMock(output="", exit_code=0),
        ]

        backup_set = {
            "files": [
                {"file_path": "/media/sda1/nv.tgz", "volume_type": "persistent"},
            ]
        }

        step = await service._restore_presets(mock_ssh, "backup", backup_set)
        assert step.status == StepStatus.COMPLETED

    @pytest.mark.asyncio
    async def test_backup_mode_fallback_to_clean(self, service):
        mock_ssh = AsyncMock()
        mock_ssh.execute.side_effect = [
            # find Presets.xml
            MagicMock(output="/mnt/nv/BoseApp/Presets.xml\n", exit_code=0),
            # tar extract fails (no Presets.xml in archive)
            MagicMock(output="", exit_code=1),
            # write empty template (fallback)
            MagicMock(output="", exit_code=0),
        ]

        backup_set = {
            "files": [
                {"file_path": "/media/sda1/nv.tgz", "volume_type": "persistent"},
            ]
        }

        step = await service._restore_presets(mock_ssh, "backup", backup_set)
        assert step.status == StepStatus.COMPLETED

    @pytest.mark.asyncio
    async def test_presets_exception_captured(self, service):
        mock_ssh = AsyncMock()
        mock_ssh.execute.side_effect = RuntimeError("Connection lost")

        step = await service._restore_presets(mock_ssh, "clean")
        assert step.status == StepStatus.FAILED
        assert "Connection lost" in step.error


class TestStepMessageCodes:
    """Every step message carries a stable code (and parameters) so clients can translate it.

    The English `message` stays as fallback/log text; the codes are what the UI translates.
    """

    @pytest.fixture
    def service(self):
        return RestoreService()

    @pytest.mark.asyncio
    async def test_remote_services_deleted_has_code(self, service):
        step = await service._remove_remote_services(AsyncMock())
        assert step.message_code == "remote_services_deleted"
        assert step.message == "/mnt/nv/remote_services deleted"
        assert step.message_params == {}

    @pytest.mark.asyncio
    async def test_remote_services_failure_has_code_and_error_param(self, service):
        ssh = AsyncMock()
        ssh.execute.side_effect = RuntimeError("boom")
        step = await service._remove_remote_services(ssh)
        assert step.status == StepStatus.FAILED
        assert step.message_code == "remote_services_failed"
        assert step.message_params == {"error": "boom"}

    @pytest.mark.asyncio
    async def test_presets_restored_has_path_param(self, service):
        ssh = AsyncMock()
        ssh.execute.side_effect = [
            MagicMock(
                output="/mnt/nv/BoseApp-Persistence/1/Presets.xml\n", exit_code=0
            ),
            MagicMock(output="", exit_code=0),
        ]
        step = await service._restore_presets(ssh, restore_type="clean")
        assert step.message_code == "presets_restored"
        assert step.message_params == {
            "path": "/mnt/nv/BoseApp-Persistence/1/Presets.xml"
        }
        assert "/mnt/nv/BoseApp-Persistence/1/Presets.xml" in step.message

    @pytest.mark.asyncio
    async def test_presets_skipped_has_code(self, service):
        ssh = AsyncMock()
        ssh.execute.return_value = MagicMock(output="", exit_code=1)
        step = await service._restore_presets(ssh, restore_type="clean")
        assert step.message_code == "presets_clean"

    @pytest.mark.asyncio
    async def test_hosts_clean_has_code(self, service):
        ssh = AsyncMock()
        ssh.execute.return_value = MagicMock(
            output="127.0.0.1 localhost\n", exit_code=0
        )
        step = await service._restore_hosts(ssh)
        assert step.status == StepStatus.SKIPPED
        assert step.message_code == "hosts_clean"

    @pytest.mark.asyncio
    async def test_hosts_read_failure_has_code(self, service):
        ssh = AsyncMock()
        ssh.execute.return_value = MagicMock(output="", exit_code=1)
        step = await service._restore_hosts(ssh)
        assert step.status == StepStatus.FAILED
        assert step.message_code == "hosts_read_failed"

    @pytest.mark.asyncio
    async def test_reboot_sent_has_code(self, service):
        with patch(
            "opencloudtouch.setup.restore_service.sys_reboot", new_callable=AsyncMock
        ):
            step = await service._reboot_device(AsyncMock())
        assert step.message_code == "reboot_sent"


class TestTarAndTgzArchives:
    """New backups are plain .tar, older ones are .tgz: both must be found, validated and restored."""

    @pytest.mark.parametrize("ext", ["tar", "tgz"])
    def test_modern_names_with_both_extensions_are_parsed(self, ext):
        info = RestoreService._parse_backup_filename(
            f"soundtouch-ABC123DEF456-20250512-rootfs.{ext}"
        )
        assert info is not None
        assert info.device_id == "ABC123DEF456"
        assert info.volume_type == "rootfs"

    @pytest.mark.parametrize("ext", ["tar", "tgz"])
    def test_legacy_names_with_both_extensions_are_parsed(self, ext):
        info = RestoreService._parse_backup_filename(f"soundtouch-nv.{ext}")
        assert info is not None
        assert info.device_id is None

    def test_other_extensions_are_rejected(self):
        assert (
            RestoreService._parse_backup_filename(
                "soundtouch-ABC123-20250512-rootfs.zip"
            )
            is None
        )

    @pytest.mark.parametrize(
        "path, op, expected",
        [
            ("/m/x.tgz", "x", "xzf"),
            ("/m/x.tgz", "t", "tzf"),
            ("/m/x.tar", "x", "xf"),
            ("/m/x.tar", "t", "tf"),
            ("/m/x.tar.gz", "x", "xzf"),
        ],
    )
    def test_tar_flags_use_gzip_only_for_compressed_archives(self, path, op, expected):
        from opencloudtouch.setup.restore_service import _tar_flags

        assert _tar_flags(path, op) == expected

    async def test_listing_asks_for_tar_and_tgz(self):
        service = RestoreService()
        mock_ssh = AsyncMock()
        mock_ssh.execute.side_effect = [
            MagicMock(output="/media/sda1", exit_code=0),
            MagicMock(
                output="soundtouch-ABC123-20260101-rootfs.tar\nsoundtouch-ABC123-20260101-nv.tgz\n",
                exit_code=0,
            ),
        ]
        mock_ctx = AsyncMock()
        mock_ctx.__aenter__.return_value = mock_ssh
        mock_ctx.__aexit__.return_value = False

        with patch(
            "opencloudtouch.setup.restore_service.ssh_operation", return_value=mock_ctx
        ):
            files = await service._find_usb_backups("192.168.1.100")

        listing_cmd = mock_ssh.execute.await_args_list[1][0][0]
        assert "*.tar" in listing_cmd
        assert "*.tgz" in listing_cmd
        assert sorted(f.filename for f in files) == [
            "soundtouch-ABC123-20260101-nv.tgz",
            "soundtouch-ABC123-20260101-rootfs.tar",
        ]

    @pytest.mark.parametrize(
        "name, listing", [("a.tar", "tar tf "), ("a.tgz", "tar tzf ")]
    )
    async def test_validation_lists_with_the_right_flags(self, name, listing):
        from opencloudtouch.setup.restore_models import BackupFileInfo

        service = RestoreService()
        mock_ssh = AsyncMock()
        mock_ssh.execute.return_value = MagicMock(
            output="opt/Bose/\n", exit_code=0, success=True
        )
        info = BackupFileInfo(
            filename=name,
            volume_type="rootfs",
            file_path=f"/media/sda1/oct-backup/{name}",
        )

        await service._validate_archive(mock_ssh, info)

        commands = [c[0][0] for c in mock_ssh.execute.await_args_list]
        assert commands
        assert all(c.startswith(listing) for c in commands)

    @pytest.mark.parametrize(
        "name, extract", [("a.tar", "tar xf "), ("a.tgz", "tar xzf ")]
    )
    async def test_extraction_uses_the_right_flags(self, name, extract):
        service = RestoreService()
        mock_ssh = AsyncMock()
        mock_ssh.execute.return_value = MagicMock(output="", exit_code=0)
        backup_set = {
            "files": [
                {"file_path": f"/media/sda1/oct-backup/{name}", "volume_type": "rootfs"}
            ]
        }

        await service._extract_config_from_backup(mock_ssh, backup_set, [])

        assert mock_ssh.execute.await_args_list[0][0][0].startswith(extract)


def _file_info(name, volume):
    return BackupFileInfo(
        filename=name,
        volume_type=volume,
        file_path=f"/media/sda1/oct-backup/{name}",
        device_id="ABC123",
        backup_date="20261105",
    )


class TestConfigArchiveRestore:
    """The restore uses the small config archive when the backup has one, else the rootfs archive."""

    def test_config_names_are_parsed(self):
        info = RestoreService._parse_backup_filename(
            "soundtouch-ABC123-20261105-config.tar"
        )
        assert info is not None
        assert info.volume_type == "config"

    async def test_config_is_extracted_from_the_config_archive_not_the_rootfs(self):
        service = RestoreService()
        ssh = AsyncMock()
        ssh.execute.return_value = MagicMock(output="", exit_code=0)
        backup_set = {
            "files": [
                {"file_path": "/m/b-rootfs.tar", "volume_type": "rootfs"},
                {"file_path": "/m/b-config.tar", "volume_type": "config"},
                {"file_path": "/m/b-nv.tar", "volume_type": "persistent"},
            ]
        }

        await service._extract_config_from_backup(ssh, backup_set, [])

        commands = [c[0][0] for c in ssh.execute.await_args_list]
        assert any(
            "/m/b-config.tar" in c and "SoundTouchSdkPrivateCfg.xml" in c
            for c in commands
        )
        assert not any("/m/b-rootfs.tar" in c for c in commands)

    async def test_older_backups_without_config_archive_use_the_rootfs_archive(self):
        service = RestoreService()
        ssh = AsyncMock()
        ssh.execute.return_value = MagicMock(output="", exit_code=0)
        backup_set = {
            "files": [{"file_path": "/m/b-rootfs.tgz", "volume_type": "rootfs"}]
        }

        await service._extract_config_from_backup(ssh, backup_set, [])

        commands = [c[0][0] for c in ssh.execute.await_args_list]
        assert any(c.startswith("tar xzf /m/b-rootfs.tgz") for c in commands)

    async def test_scan_does_not_list_the_big_rootfs_archive_when_a_config_archive_exists(
        self,
    ):
        service = RestoreService()
        files = [
            _file_info("soundtouch-ABC123-20261105-rootfs.tar", "rootfs"),
            _file_info("soundtouch-ABC123-20261105-config.tar", "config"),
            _file_info("soundtouch-ABC123-20261105-nv.tar", "persistent"),
        ]
        validated = []

        async def fake_validate(ssh, info):
            validated.append(info.filename)

        ctx = AsyncMock()
        ctx.__aenter__.return_value = AsyncMock()
        ctx.__aexit__.return_value = False
        with (
            patch.object(service, "_find_usb_backups", AsyncMock(return_value=files)),
            patch.object(service, "_validate_archive", side_effect=fake_validate),
            patch(
                "opencloudtouch.setup.restore_service.ssh_operation", return_value=ctx
            ),
        ):
            result = await service.scan_backups("192.168.1.100", "ABC123")

        assert sorted(validated) == [
            "soundtouch-ABC123-20261105-config.tar",
            "soundtouch-ABC123-20261105-nv.tar",
        ]
        assert (
            len(result.selected_set.files) == 3
        )  # the rootfs file is still part of the set
