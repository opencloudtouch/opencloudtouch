"""Tests for setup/wizard/step8_finalize_verify.py: finalize, firmware reboot and
account pairing (Issue #184, GAP-03)."""

from contextlib import nullcontext
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from opencloudtouch.setup.account_pairing_service import AccountPairingResult
from opencloudtouch.setup.persistence_service import SourcesXmlResult
from opencloudtouch.setup.ssh_client import CommandResult, SSHConnectionResult
from opencloudtouch.setup.wizard import WizardService

_STEP8 = "opencloudtouch.setup.wizard.step8_finalize_verify"


def _make_device_repo(household="1234567"):
    repo = AsyncMock()
    repo.get_by_device_id = AsyncMock(return_value=MagicMock(device_id="AABBCCDDEEFF"))
    repo.get_household_account_uuid = AsyncMock(return_value=household)
    repo.update_marge_account_uuid = AsyncMock()
    return repo


def _mock_ssh():
    ssh = AsyncMock()
    ssh.write_access = MagicMock(return_value=nullcontext())
    ssh.execute = AsyncMock(
        return_value=CommandResult(success=True, output="", exit_code=0)
    )
    return ssh


async def _finalize(service, reported="5448503", sources=None, ssh=None):
    """Run finalize_device with the speaker's /info and SSH mocked."""
    ssh = ssh or _mock_ssh()
    with (
        patch(
            f"{_STEP8}.ensure_sources_xml",
            new_callable=AsyncMock,
            return_value=sources or SourcesXmlResult(success=True, had_existing=True),
        ) as write_sources,
        patch(
            f"{_STEP8}.check_marge_account_uuid",
            new_callable=AsyncMock,
            return_value=reported,
        ),
        patch(
            f"{_STEP8}.ensure_household_account_uuid", new_callable=AsyncMock
        ) as pair,
        patch("opencloudtouch.setup.wizard_helpers.SoundTouchSSHClient") as ssh_cls,
    ):
        ssh_cls.return_value.__aenter__ = AsyncMock(return_value=ssh)
        ssh_cls.return_value.__aexit__ = AsyncMock(return_value=False)
        result = await service.finalize_device("192.168.1.100", "AABBCCDDEEFF")
    return result, write_sources, pair, ssh


class TestFinalizeDevice:
    """Finalize prepares the speaker; the account is paired only after the reboot."""

    @pytest.mark.asyncio
    async def test_names_household_account_without_pairing(self):
        repo = _make_device_repo(household="1234567")
        service = WizardService(device_repo=repo)

        result, write_sources, pair, ssh = await _finalize(service, reported="5448503")

        assert result["success"] is True
        assert result["uuid"] == "1234567"
        assert result["had_uuid"] is True
        assert result["uuid_source"] == "household"
        assert result["system_config_written"] is False
        write_sources.assert_awaited_once_with(ssh)
        # GAP-03: no pairing and no DB move before the OCT override is active.
        pair.assert_not_awaited()
        repo.update_marge_account_uuid.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_never_writes_system_configuration(self):
        service = WizardService(device_repo=_make_device_repo())

        _, _, _, ssh = await _finalize(service)

        commands = " ".join(str(c.args[0]) for c in ssh.execute.call_args_list)
        assert "SystemConfigurationDB" not in commands
        assert "base64" not in commands

    @pytest.mark.asyncio
    async def test_speaker_without_account_derives_household(self):
        repo = _make_device_repo(household=None)
        service = WizardService(device_repo=repo)

        result, _, _, _ = await _finalize(service, reported=None)

        assert result["success"] is True
        assert result["had_uuid"] is False
        assert len(result["uuid"]) == 7

    @pytest.mark.asyncio
    @pytest.mark.parametrize(
        ("sources", "created"),
        [
            (SourcesXmlResult(success=True, written_path="/mnt/Sources.xml"), True),
            (SourcesXmlResult(success=True, had_existing=True), False),
        ],
    )
    async def test_says_whether_the_sources_file_was_created(self, sources, created):
        service = WizardService(device_repo=_make_device_repo())

        result, _, _, _ = await _finalize(service, sources=sources)

        assert result["sources_written"] is True
        assert result["sources_created"] is created

    @pytest.mark.asyncio
    async def test_sources_failure_is_reported(self):
        service = WizardService(device_repo=_make_device_repo())

        result, _, _, _ = await _finalize(
            service, sources=SourcesXmlResult(success=False, error="disk")
        )

        assert result["success"] is True
        assert result["sources_written"] is False
        assert result["sources_created"] is False
        assert "FAILED" in result["message"]

    @pytest.mark.asyncio
    async def test_ssh_failure_returns_error(self):
        service = WizardService(device_repo=_make_device_repo())
        with (
            patch(
                f"{_STEP8}.check_marge_account_uuid",
                new_callable=AsyncMock,
                return_value=None,
            ),
            patch("opencloudtouch.setup.wizard_helpers.SoundTouchSSHClient") as ssh_cls,
        ):
            ssh_cls.return_value.__aenter__ = AsyncMock(
                side_effect=ConnectionError("SSH down")
            )
            ssh_cls.return_value.__aexit__ = AsyncMock(return_value=False)
            result = await service.finalize_device("192.168.1.100", "AABBCCDDEEFF")

        assert result["success"] is False
        assert "SSH connection" in result["error"]

    @pytest.mark.asyncio
    async def test_missing_row_fails_before_anything_is_written(self):
        repo = _make_device_repo()
        repo.get_by_device_id.return_value = None
        service = WizardService(device_repo=repo)

        with patch(f"{_STEP8}.ensure_sources_xml", new_callable=AsyncMock) as write:
            result = await service.finalize_device("192.168.1.100", "AABBCCDDEEFF")

        assert result["success"] is False
        assert "not found" in result["error"].lower()
        write.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_no_repo_returns_error(self):
        result = await WizardService(device_repo=None).finalize_device(
            "192.168.1.100", "AABBCCDDEEFF"
        )
        assert result["success"] is False
        assert "repository" in result["error"].lower()

    @pytest.mark.asyncio
    async def test_idempotent(self):
        service = WizardService(device_repo=_make_device_repo())

        r1, _, _, _ = await _finalize(service)
        r2, _, _, _ = await _finalize(service)

        assert r1 == r2


class TestPairAccount:
    """After the reboot the speaker is paired through setMargeAccount (GAP-03)."""

    @pytest.mark.asyncio
    async def test_delegates_to_household_pairing(self):
        repo = _make_device_repo()
        sources = object()
        service = WizardService(device_repo=repo, source_repo=sources)

        with patch(
            f"{_STEP8}.ensure_household_account_uuid",
            new_callable=AsyncMock,
            return_value=AccountPairingResult(
                success=True, had_uuid=True, uuid="1234567", message="paired"
            ),
        ) as pairing:
            result = await service.pair_account("192.168.1.100", "AABBCCDDEEFF")

        assert result == {
            "success": True,
            "uuid": "1234567",
            "had_uuid": True,
            "message": "paired",
            "error": None,
        }
        pairing.assert_awaited_once_with(
            device_ip="192.168.1.100",
            device_id="AABBCCDDEEFF",
            device_repo=repo,
            source_repo=sources,
        )

    @pytest.mark.asyncio
    async def test_pairing_error_is_returned(self):
        service = WizardService(device_repo=_make_device_repo())
        with patch(
            f"{_STEP8}.ensure_household_account_uuid",
            new_callable=AsyncMock,
            return_value=AccountPairingResult(
                success=False, had_uuid=False, error="setMargeAccount answered HTTP 500"
            ),
        ):
            result = await service.pair_account("192.168.1.100", "AABBCCDDEEFF")

        assert result["success"] is False
        assert result["error"] == "setMargeAccount answered HTTP 500"

    @pytest.mark.asyncio
    async def test_unknown_device_is_not_paired(self):
        repo = _make_device_repo()
        repo.get_by_device_id.return_value = None
        service = WizardService(device_repo=repo)
        with patch(
            f"{_STEP8}.ensure_household_account_uuid", new_callable=AsyncMock
        ) as pairing:
            result = await service.pair_account("192.168.1.100", "AABBCCDDEEFF")

        assert result["success"] is False
        pairing.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_no_repo_returns_error(self):
        result = await WizardService(device_repo=None).pair_account(
            "192.168.1.100", "AABBCCDDEEFF"
        )
        assert result["success"] is False


class TestRebootDevice:
    """GAP-03: sync, wait for BoseApp's flush, then the firmware's ``sys reboot``."""

    def _ssh(self, connected=True):
        ssh = AsyncMock()
        ssh.connect = AsyncMock(
            return_value=SSHConnectionResult(
                success=connected, error=None if connected else "refused"
            )
        )
        ssh.execute = AsyncMock(
            return_value=CommandResult(success=True, output="", exit_code=0)
        )
        return ssh

    @pytest.mark.asyncio
    async def test_syncs_then_uses_firmware_reboot(self):
        ssh = self._ssh()
        with (
            patch(f"{_STEP8}.SoundTouchSSHClient", return_value=ssh),
            patch(f"{_STEP8}._FLUSH_WAIT_SECONDS", 0),
            patch(f"{_STEP8}.sys_reboot", new_callable=AsyncMock) as reboot,
        ):
            result = await WizardService().reboot_device("192.168.1.100")

        assert result == {"success": True}
        assert [c.args[0] for c in ssh.execute.call_args_list] == ["sync"]
        reboot.assert_awaited_once_with("192.168.1.100")

    @pytest.mark.asyncio
    async def test_ssh_failure_does_not_reboot(self):
        with (
            patch(f"{_STEP8}.SoundTouchSSHClient", return_value=self._ssh(False)),
            patch(f"{_STEP8}.sys_reboot", new_callable=AsyncMock) as reboot,
        ):
            result = await WizardService().reboot_device("192.168.1.100")

        assert result["success"] is False
        assert "SSH connection failed" in result["error"]
        reboot.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_unreachable_cli_is_an_error(self):
        with (
            patch(f"{_STEP8}.SoundTouchSSHClient", return_value=self._ssh()),
            patch(f"{_STEP8}._FLUSH_WAIT_SECONDS", 0),
            patch(
                f"{_STEP8}.sys_reboot",
                new_callable=AsyncMock,
                side_effect=ConnectionRefusedError("CLI down"),
            ),
        ):
            result = await WizardService().reboot_device("192.168.1.100")

        assert result["success"] is False
        assert "Firmware reboot failed" in result["error"]
