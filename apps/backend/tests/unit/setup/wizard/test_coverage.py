"""Coverage tests for WizardService's finalize/verify logic (setup/wizard/step8_finalize_verify.py).

Covers: _verify_sys_config XML
parse error, verify_setup connection failure, and error branches of the
individual _check_* helper methods.
"""

from unittest.mock import AsyncMock, MagicMock, patch

from contextlib import nullcontext
import pytest

from opencloudtouch.setup.ssh_client import CommandResult
from opencloudtouch.setup.wizard import WizardService


def _make_device_repo(existing_uuid_owner=None):
    repo = AsyncMock()
    if existing_uuid_owner:
        device = MagicMock()
        device.device_id = existing_uuid_owner
        repo.get_by_account_uuid = AsyncMock(return_value=device)
    else:
        repo.get_by_account_uuid = AsyncMock(return_value=None)
    repo.update_marge_account_uuid = AsyncMock()
    return repo


def _mock_ssh():
    ssh = AsyncMock()
    ssh.write_access = MagicMock(return_value=nullcontext())
    ssh.execute = AsyncMock(
        return_value=CommandResult(success=True, output="", exit_code=0)
    )
    return ssh


# ── _apply_existing_config (removed in refactor) ────────────────────
# Method was removed from WizardService; tests deleted.


# ── ensure_account_pairing (removed in refactor, 2026-08-17) ─────────
# Method was removed from WizardService; tests deleted. See
# test_regression.py::TestLegacyWizardMethodsRemoved.


# ── _fetch_device_metadata hardware profile branch ───────────────────


# ── _fetch_device_metadata (removed in refactor) ────────────────────
# Method was removed from WizardService; tests deleted.


# ── finalize_device / pair_account / reboot_device ──────────────────
# Covered in test_step8_finalize_verify.py (GAP-03 flow).


# ── _verify_sys_config ───────────────────────────────────────────────


class TestVerifySysConfig:
    @pytest.mark.asyncio
    async def test_firmware_written_pairing_passes(self):
        """After setMargeAccount the firmware writes global/false (verified on a
        SoundTouch 10, fw 27.0.6); the details must agree with the passing check."""
        ssh = _mock_ssh()
        ssh.execute = AsyncMock(
            return_value=CommandResult(
                success=True,
                output=(
                    "<SystemConfiguration><AccountUUID>1234567</AccountUUID>"
                    "<acctMode>global</acctMode>"
                    "<isMultiDeviceAccount>false</isMultiDeviceAccount>"
                    "</SystemConfiguration>"
                ),
                exit_code=0,
            )
        )
        result = await WizardService._verify_sys_config(ssh, "1234567")
        assert result == {
            "uuid_match": True,
            "acct_mode_global": True,
            "single_device_account": True,
            "passed": True,
        }

    @pytest.mark.asyncio
    async def test_xml_parse_error(self):
        ssh = _mock_ssh()
        ssh.execute = AsyncMock(
            return_value=CommandResult(
                success=True, output="<broken>xml<<", exit_code=0
            )
        )
        result = await WizardService._verify_sys_config(ssh, "1234567")
        assert result["passed"] is False
        assert "parse" in result.get("error", "").lower() or not result["passed"]


# ── verify_setup connection failure ──────────────────────────────────


class TestVerifySetupConnectionFailure:
    @pytest.mark.asyncio
    async def test_connection_error_adds_check(self):
        repo = _make_device_repo()
        service = WizardService(device_repo=repo)

        with (
            patch(
                "opencloudtouch.setup.wizard.step8_finalize_verify.check_marge_account_uuid",
                new_callable=AsyncMock,
                side_effect=ConnectionError("Cannot connect"),
            ),
        ):
            result = await service.verify_setup("192.168.1.10", "DEV001", "10.0.0.1")

        assert result["success"] is False
        conn_check = [c for c in result["checks"] if c["name"] == "connection"]
        assert len(conn_check) == 1
        assert conn_check[0]["passed"] is False


# ── Check helper error branches ──────────────────────────────────────


def _make_add(checks: list):
    """Create an _add callback that appends check results to a list."""

    def _add(name, passed, msg, details=None):
        checks.append(
            {"name": name, "passed": passed, "message": msg, "details": details or {}}
        )

    return _add


class TestCheckHelperErrorBranches:
    @pytest.mark.asyncio
    async def test_uuid_in_db_no_repo(self):
        service = WizardService(device_repo=None)
        checks: list[dict] = []
        await service._check_uuid_in_db("DEV001", "1234567", _make_add(checks))
        assert checks[0]["name"] == "uuid_in_db"
        assert checks[0]["passed"] is False

    @pytest.mark.asyncio
    async def test_sources_complete_empty(self):
        service = WizardService()
        ssh = _mock_ssh()
        ssh.execute = AsyncMock(
            return_value=CommandResult(success=False, output="", exit_code=1)
        )
        checks: list[dict] = []
        await service._check_sources_complete(ssh, _make_add(checks))
        assert checks[0]["passed"] is False
        assert "not found" in checks[0]["message"]

    @pytest.mark.asyncio
    async def test_config_files_identical_skipped_when_all_missing(self):
        service = WizardService()
        ssh = _mock_ssh()
        checks: list[dict] = []
        # All CONFIG_CANDIDATES missing → only 0 present → True (no comparison needed)
        from opencloudtouch.setup.config_service import SoundTouchConfigService

        all_missing = list(SoundTouchConfigService.CONFIG_CANDIDATES)
        await service._check_config_files_identical(ssh, all_missing, _make_add(checks))
        assert checks[0]["passed"] is True
        assert "no comparison" in checks[0]["message"].lower()

    @pytest.mark.asyncio
    async def test_config_files_identical_needs_no_device_read(self):
        """GAP-01: one firmware config file, so the check never reads the device."""
        service = WizardService()
        ssh = _mock_ssh()
        ssh.execute = AsyncMock()
        checks: list[dict] = []
        await service._check_config_files_identical(ssh, [], _make_add(checks))
        assert checks[0]["passed"] is True
        ssh.execute.assert_not_called()

    @pytest.mark.asyncio
    async def test_bmx_url_not_readable(self):
        service = WizardService()
        ssh = _mock_ssh()
        ssh.execute = AsyncMock(
            return_value=CommandResult(success=False, output="", exit_code=1)
        )
        checks: list[dict] = []
        await service._check_bmx_url(ssh, _make_add(checks))
        assert checks[0]["passed"] is False

    @pytest.mark.asyncio
    async def test_bmx_url_not_found_in_config(self):
        service = WizardService()
        ssh = _mock_ssh()
        ssh.execute = AsyncMock(
            return_value=CommandResult(
                success=True,
                output="<config>no-bmx-here</config>",
                exit_code=0,
            )
        )
        checks: list[dict] = []
        await service._check_bmx_url(ssh, _make_add(checks))
        assert checks[0]["passed"] is False
        assert "not found" in checks[0]["message"]

    @pytest.mark.asyncio
    async def test_system_config_uuid_skipped_no_uuid(self):
        service = WizardService()
        ssh = _mock_ssh()
        checks: list[dict] = []
        await service._check_system_config_uuid(ssh, True, None, _make_add(checks))
        assert checks[0]["passed"] is False
        assert "Skipped" in checks[0]["message"]
