"""Tests for account_pairing_service — margeAccountUUID check & SSH pairing."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from opencloudtouch.setup.account_pairing_service import (
    AccountPairingResult,
    _generate_account_uuid,
    _update_uuid_in_xml,
    check_marge_account_uuid,
    ensure_account_uuid,
    ensure_household_account_uuid,
    is_valid_account_uuid,
    set_account_uuid_via_ssh,
)
from opencloudtouch.setup.ssh_client import CommandResult

# ── Fixtures ──────────────────────────────────────────────────────


_INFO_WITH_UUID = """<?xml version="1.0" encoding="UTF-8" ?>
<info deviceID="689E194F7D2F">
  <name>SoundTouch 20</name>
  <type>SoundTouch 20</type>
  <margeAccountUUID>5448503</margeAccountUUID>
  <components/>
  <margeURL>http://content.api.bose.io:7777</margeURL>
</info>"""

_INFO_WITHOUT_UUID = """<?xml version="1.0" encoding="UTF-8" ?>
<info deviceID="A0F6FD7D683D">
  <name>SoundTouch 20</name>
  <type>SoundTouch 20</type>
  <margeAccountUUID/>
  <components/>
  <margeURL>http://content.api.bose.io:7777</margeURL>
</info>"""

_INFO_NO_TAG = """<?xml version="1.0" encoding="UTF-8" ?>
<info deviceID="AABBCCDDEEFF">
  <name>SoundTouch 10</name>
  <type>SoundTouch 10</type>
  <components/>
</info>"""

_INFO_INVALID_UUID = """<?xml version="1.0" encoding="UTF-8" ?>
<info deviceID="AABBCCDDEEFF">
  <name>SoundTouch 10</name>
  <type>SoundTouch 10</type>
  <margeAccountUUID>abc</margeAccountUUID>
  <components/>
</info>"""

_EXISTING_SYS_CONFIG = """<?xml version="1.0" encoding="UTF-8" ?>
<SystemConfiguration>
    <Password />
    <DeviceName>Kitchen</DeviceName>
    <AccountUUID>9999999</AccountUUID>
    <acctMode>local</acctMode>
    <isMultiDeviceAccount>false</isMultiDeviceAccount>
</SystemConfiguration>"""


# ── check_marge_account_uuid ─────────────────────────────────────


class TestCheckMargeAccountUUID:
    """Tests for reading margeAccountUUID from device /info."""

    @pytest.mark.asyncio
    async def test_returns_uuid_when_present(self):
        mock_resp = MagicMock()
        mock_resp.text = _INFO_WITH_UUID
        mock_resp.raise_for_status = MagicMock()

        with patch(
            "opencloudtouch.setup.account_pairing_service.httpx.AsyncClient"
        ) as mock_cls:
            mock_client = AsyncMock()
            mock_client.get = AsyncMock(return_value=mock_resp)
            mock_client.__aenter__ = AsyncMock(return_value=mock_client)
            mock_client.__aexit__ = AsyncMock(return_value=False)
            mock_cls.return_value = mock_client

            result = await check_marge_account_uuid("192.168.1.100")
            assert result == "5448503"

    @pytest.mark.asyncio
    async def test_returns_none_when_empty(self):
        mock_resp = MagicMock()
        mock_resp.text = _INFO_WITHOUT_UUID
        mock_resp.raise_for_status = MagicMock()

        with patch(
            "opencloudtouch.setup.account_pairing_service.httpx.AsyncClient"
        ) as mock_cls:
            mock_client = AsyncMock()
            mock_client.get = AsyncMock(return_value=mock_resp)
            mock_client.__aenter__ = AsyncMock(return_value=mock_client)
            mock_client.__aexit__ = AsyncMock(return_value=False)
            mock_cls.return_value = mock_client

            result = await check_marge_account_uuid("192.168.1.100")
            assert result is None

    @pytest.mark.asyncio
    async def test_returns_none_when_tag_missing(self):
        mock_resp = MagicMock()
        mock_resp.text = _INFO_NO_TAG
        mock_resp.raise_for_status = MagicMock()

        with patch(
            "opencloudtouch.setup.account_pairing_service.httpx.AsyncClient"
        ) as mock_cls:
            mock_client = AsyncMock()
            mock_client.get = AsyncMock(return_value=mock_resp)
            mock_client.__aenter__ = AsyncMock(return_value=mock_client)
            mock_client.__aexit__ = AsyncMock(return_value=False)
            mock_cls.return_value = mock_client

            result = await check_marge_account_uuid("192.168.1.100")
            assert result is None

    @pytest.mark.asyncio
    async def test_returns_none_on_http_error(self):
        import httpx as _httpx

        with patch(
            "opencloudtouch.setup.account_pairing_service.httpx.AsyncClient"
        ) as mock_cls:
            mock_client = AsyncMock()
            mock_client.get = AsyncMock(side_effect=_httpx.ConnectError("refused"))
            mock_client.__aenter__ = AsyncMock(return_value=mock_client)
            mock_client.__aexit__ = AsyncMock(return_value=False)
            mock_cls.return_value = mock_client

            result = await check_marge_account_uuid("192.168.1.100")
            assert result is None

    @pytest.mark.asyncio
    async def test_returns_none_on_invalid_xml(self):
        mock_resp = MagicMock()
        mock_resp.text = "NOT VALID XML {{{"
        mock_resp.raise_for_status = MagicMock()

        with patch(
            "opencloudtouch.setup.account_pairing_service.httpx.AsyncClient"
        ) as mock_cls:
            mock_client = AsyncMock()
            mock_client.get = AsyncMock(return_value=mock_resp)
            mock_client.__aenter__ = AsyncMock(return_value=mock_client)
            mock_client.__aexit__ = AsyncMock(return_value=False)
            mock_cls.return_value = mock_client

            result = await check_marge_account_uuid("192.168.1.100")
            assert result is None


# ── _update_uuid_in_xml ──────────────────────────────────────────


class TestUpdateUuidInXml:
    """Tests for in-place XML update of AccountUUID."""

    def test_updates_existing_uuid(self):
        result = _update_uuid_in_xml(_EXISTING_SYS_CONFIG, "1234567")
        assert "1234567" in result
        assert "9999999" not in result
        assert "local" in result
        assert ">true<" in result

    def test_adds_missing_elements(self):
        xml = "<SystemConfiguration><DeviceName>Test</DeviceName></SystemConfiguration>"
        result = _update_uuid_in_xml(xml, "7654321")
        assert "7654321" in result
        assert "local" in result
        assert ">true<" in result


# ── set_account_uuid_via_ssh ─────────────────────────────────────


class TestSetAccountUuidViaSSH:
    """Tests for setting UUID via SSH file write."""

    @pytest.mark.asyncio
    async def test_success_file_exists(self):
        ssh = AsyncMock()
        ssh.execute = AsyncMock(
            side_effect=[
                CommandResult(success=True, output="", exit_code=0),  # mkdir
                CommandResult(
                    success=True, output=_EXISTING_SYS_CONFIG, exit_code=0
                ),  # cat (read existing)
                CommandResult(
                    success=True,
                    output="<AccountUUID>1234567</AccountUUID>",
                    exit_code=0,
                ),  # verify cat
            ]
        )

        with (
            patch(
                "opencloudtouch.setup.account_pairing_service._file_exists",
                new_callable=AsyncMock,
                return_value=True,
            ),
            patch(
                "opencloudtouch.setup.account_pairing_service._write_file_atomic",
                new_callable=AsyncMock,
            ),
        ):
            result = await set_account_uuid_via_ssh(ssh, "1234567")
            assert result.success is True
            assert result.uuid == "1234567"

    @pytest.mark.asyncio
    async def test_success_file_missing_creates_new(self):
        ssh = AsyncMock()
        ssh.execute = AsyncMock(
            side_effect=[
                CommandResult(success=True, output="", exit_code=0),  # mkdir
                CommandResult(
                    success=True,
                    output="<AccountUUID>1234567</AccountUUID>",
                    exit_code=0,
                ),  # verify cat
            ]
        )

        with (
            patch(
                "opencloudtouch.setup.account_pairing_service._file_exists",
                new_callable=AsyncMock,
                return_value=False,
            ),
            patch(
                "opencloudtouch.setup.account_pairing_service._write_file_atomic",
                new_callable=AsyncMock,
            ),
        ):
            result = await set_account_uuid_via_ssh(ssh, "1234567")
            assert result.success is True
            assert result.uuid == "1234567"
            assert "SSH" in result.message

    @pytest.mark.asyncio
    async def test_verification_fails(self):
        ssh = AsyncMock()
        ssh.execute = AsyncMock(
            side_effect=[
                CommandResult(success=True, output="", exit_code=0),  # mkdir
                CommandResult(
                    success=True, output="<AccountUUID>WRONG</AccountUUID>", exit_code=0
                ),  # verify
            ]
        )

        with (
            patch(
                "opencloudtouch.setup.account_pairing_service._file_exists",
                new_callable=AsyncMock,
                return_value=False,
            ),
            patch(
                "opencloudtouch.setup.account_pairing_service._write_file_atomic",
                new_callable=AsyncMock,
            ),
        ):
            result = await set_account_uuid_via_ssh(ssh, "1234567")
            assert result.success is False
            assert "Verification failed" in result.error

    @pytest.mark.asyncio
    async def test_ssh_exception(self):
        ssh = AsyncMock()
        ssh.execute = AsyncMock(side_effect=RuntimeError("SSH broken"))

        result = await set_account_uuid_via_ssh(ssh, "1234567")
        assert result.success is False
        assert "SSH write failed" in result.error


# ── ensure_account_uuid ──────────────────────────────────────────


class TestEnsureAccountUuid:
    """Tests for the orchestration function — only sets UUID when missing."""

    @pytest.mark.asyncio
    async def test_skips_when_uuid_already_present(self):
        with (
            patch(
                "opencloudtouch.setup.account_pairing_service.check_marge_account_uuid",
                new_callable=AsyncMock,
                return_value="5448503",
            ),
            patch(
                "opencloudtouch.setup.account_pairing_service.set_account_uuid_via_ssh",
                new_callable=AsyncMock,
            ) as mock_set,
        ):
            result = await ensure_account_uuid(
                "192.168.1.100",
                device_id="AABBCCDDEEFF",
            )

            assert result.success is True
            assert result.had_uuid is True
            assert result.uuid == "5448503"
            mock_set.assert_not_called()

    @pytest.mark.asyncio
    async def test_sets_uuid_when_missing_with_provided_ssh(self):
        ssh = AsyncMock()

        with (
            patch(
                "opencloudtouch.setup.account_pairing_service.check_marge_account_uuid",
                new_callable=AsyncMock,
                return_value=None,
            ),
            patch(
                "opencloudtouch.setup.account_pairing_service.set_account_uuid_via_ssh",
                new_callable=AsyncMock,
            ) as mock_set,
        ):
            from opencloudtouch.setup.account_pairing_service import (
                AccountPairingResult,
            )

            mock_set.return_value = AccountPairingResult(
                success=True, had_uuid=False, uuid="9876543", message="Set via SSH"
            )

            result = await ensure_account_uuid(
                "192.168.1.100",
                ssh=ssh,
                device_id="AABBCCDDEEFF",
            )

            assert result.success is True
            assert result.uuid == "9876543"
            mock_set.assert_called_once()
            assert mock_set.call_args[0][0] is ssh

    @pytest.mark.asyncio
    async def test_sets_uuid_when_missing_creates_ssh(self):
        with (
            patch(
                "opencloudtouch.setup.account_pairing_service.check_marge_account_uuid",
                new_callable=AsyncMock,
                return_value=None,
            ),
            patch(
                "opencloudtouch.setup.account_pairing_service.set_account_uuid_via_ssh",
                new_callable=AsyncMock,
            ) as mock_set,
            patch(
                "opencloudtouch.setup.account_pairing_service.SoundTouchSSHClient",
            ) as mock_ssh_cls,
        ):
            from opencloudtouch.setup.account_pairing_service import (
                AccountPairingResult,
            )

            mock_ssh = AsyncMock()
            mock_ssh_cls.return_value.__aenter__ = AsyncMock(return_value=mock_ssh)
            mock_ssh_cls.return_value.__aexit__ = AsyncMock(return_value=False)

            mock_set.return_value = AccountPairingResult(
                success=True, had_uuid=False, uuid="9876543", message="Set via SSH"
            )

            result = await ensure_account_uuid(
                "192.168.1.100",
                device_id="AABBCCDDEEFF",
            )

            assert result.success is True
            mock_set.assert_called_once()

    @pytest.mark.asyncio
    async def test_returns_error_when_ssh_fails(self):
        ssh = AsyncMock()

        with (
            patch(
                "opencloudtouch.setup.account_pairing_service.check_marge_account_uuid",
                new_callable=AsyncMock,
                return_value=None,
            ),
            patch(
                "opencloudtouch.setup.account_pairing_service.set_account_uuid_via_ssh",
                new_callable=AsyncMock,
            ) as mock_set,
        ):
            from opencloudtouch.setup.account_pairing_service import (
                AccountPairingResult,
            )

            mock_set.return_value = AccountPairingResult(
                success=False, had_uuid=False, error="SSH write failed"
            )

            result = await ensure_account_uuid(
                "192.168.1.100",
                ssh=ssh,
                device_id="AABBCCDDEEFF",
            )

            assert result.success is False

    @pytest.mark.asyncio
    async def test_idempotent_multiple_calls(self):
        with (
            patch(
                "opencloudtouch.setup.account_pairing_service.check_marge_account_uuid",
                new_callable=AsyncMock,
                return_value="5448503",
            ),
            patch(
                "opencloudtouch.setup.account_pairing_service.set_account_uuid_via_ssh",
                new_callable=AsyncMock,
            ) as mock_set,
        ):
            r1 = await ensure_account_uuid("192.168.1.100", device_id="AABBCCDDEEFF")
            r2 = await ensure_account_uuid("192.168.1.100", device_id="AABBCCDDEEFF")

            assert r1.success is True
            assert r2.success is True
            assert r1.had_uuid is True
            assert r2.had_uuid is True
            mock_set.assert_not_called()


# ── UUID generation ──────────────────────────────────────────────


class TestGenerateAccountUuid:
    def test_is_7_digits(self):
        for _ in range(20):
            uuid = _generate_account_uuid("AABBCCDDEEFF")
            assert len(uuid) == 7
            assert uuid.isdigit()

    def test_is_string(self):
        assert isinstance(_generate_account_uuid("AABBCCDDEEFF"), str)


# ── ensure_household_account_uuid ────────────────────────────────

_A = "AABBCCDDEEFF"
_B = "112233445566"
_PAIRING = "opencloudtouch.setup.account_pairing_service"


@pytest.fixture
async def repos(tmp_path):
    """Real device and source repositories on one temporary database."""
    from opencloudtouch.db import Device, DeviceRepository
    from opencloudtouch.marge.source_repository import MargeSourceRepository

    db_path = str(tmp_path / "oct.db")
    devices = DeviceRepository(db_path)
    sources = MargeSourceRepository(db_path)
    await devices.initialize()
    await sources.initialize()
    for i, mac in enumerate((_A, _B)):
        await devices.upsert(
            Device(
                device_id=mac,
                ip=f"192.168.1.{10 + i}",
                name=f"Speaker {i}",
                model="SoundTouch 10",
                mac_address=mac,
                firmware_version="27.0.6",
            )
        )
    yield devices, sources
    await sources.close()
    await devices.close()


async def _pair(repos, device_id, reported, writes, write_ok=True):
    """Run the pairing; record what OCT's DB held at the moment of each speaker write."""
    devices, sources = repos

    async def write(ssh, uuid, device_name):
        stored = await devices.get_by_device_id(device_id)
        served = [s.server_id for s in await sources.list_for_account(uuid)]
        writes.append((uuid, stored.marge_account_uuid, stored.uuid_source, served))
        if not write_ok:
            return AccountPairingResult(success=False, had_uuid=False, error="boom")
        return AccountPairingResult(success=True, had_uuid=False, uuid=uuid)

    with (
        patch(
            f"{_PAIRING}.check_marge_account_uuid",
            new_callable=AsyncMock,
            return_value=reported,
        ),
        patch(
            f"{_PAIRING}.set_account_uuid_via_ssh",
            new_callable=AsyncMock,
            side_effect=write,
        ),
    ):
        return await ensure_household_account_uuid(
            "192.168.1.10", device_id, devices, source_repo=sources, ssh=AsyncMock()
        )


class TestEnsureHouseholdAccountUuid:
    """All speakers the wizard finalizes share one household Marge account."""

    @pytest.mark.asyncio
    async def test_first_speaker_creates_household_account(self, repos):
        writes = []
        result = await _pair(repos, _A, None, writes)

        household = _generate_account_uuid(_A)
        assert result.success is True
        assert result.uuid == household
        assert result.uuid_source == "household"
        # OCT's DB held device -> account before the speaker was written.
        assert writes == [(household, household, "household", [])]

    @pytest.mark.asyncio
    async def test_second_speaker_joins_household_account(self, repos):
        devices, sources = repos
        await _pair(repos, _A, None, [])
        household = _generate_account_uuid(_A)
        await sources.upsert("7654321", "uuid:server-b", "Server B")

        writes = []
        result = await _pair(repos, _B, "7654321", writes)

        assert result.success is True
        assert result.uuid == household
        assert result.had_uuid is True
        # Device row and its sources were moved before the speaker write (and reboot).
        assert writes == [(household, household, "household", ["server-b"])]
        shared = await devices.get_all_by_account_uuid(household)
        assert {d.device_id for d in shared} == {_A, _B}

    @pytest.mark.asyncio
    async def test_speaker_already_in_household_needs_no_ssh_write(self, repos):
        await _pair(repos, _A, None, [])
        household = _generate_account_uuid(_A)

        writes = []
        result = await _pair(repos, _A, household, writes)

        assert result.success is True
        assert result.uuid == household
        assert result.had_uuid is True
        assert writes == []

    @pytest.mark.asyncio
    async def test_account_from_older_wizard_becomes_household(self, repos):
        devices, _ = repos
        await devices.update_marge_account_uuid(_A, "1234567", uuid_source="derived")

        writes = []
        result = await _pair(repos, _B, "7654321", writes)

        assert result.uuid == "1234567"
        assert [w[0] for w in writes] == ["1234567"]

    @pytest.mark.asyncio
    async def test_failed_speaker_write_restores_previous_account(self, repos):
        devices, _ = repos
        await devices.update_marge_account_uuid(_A, "1234567", uuid_source="household")
        await devices.update_marge_account_uuid(_B, "7654321", uuid_source="existing")

        result = await _pair(repos, _B, "7654321", [], write_ok=False)

        assert result.success is False
        stored = await devices.get_by_device_id(_B)
        assert (stored.marge_account_uuid, stored.uuid_source) == (
            "7654321",
            "existing",
        )

    @pytest.mark.asyncio
    async def test_ssh_write_error_becomes_failed_result_and_restores_account(
        self, repos
    ):
        devices, _ = repos
        await devices.update_marge_account_uuid(_A, "1234567", uuid_source="household")
        await devices.update_marge_account_uuid(_B, "7654321", uuid_source="existing")

        with (
            patch(
                f"{_PAIRING}.check_marge_account_uuid",
                new_callable=AsyncMock,
                return_value="7654321",
            ),
            patch(
                f"{_PAIRING}.set_account_uuid_via_ssh",
                new_callable=AsyncMock,
                side_effect=OSError("connection lost"),
            ),
        ):
            result = await ensure_household_account_uuid(
                "192.168.1.11", _B, devices, ssh=AsyncMock()
            )

        assert result.success is False
        assert result.had_uuid is True
        assert "SSH write failed: connection lost" in result.error
        stored = await devices.get_by_device_id(_B)
        assert stored.marge_account_uuid == "7654321"

    @pytest.mark.asyncio
    async def test_without_ssh_client_opens_a_write_session(self, repos):
        from contextlib import asynccontextmanager

        devices, _ = repos
        opened = []

        @asynccontextmanager
        async def fake_session(ip, purpose, write=False):
            opened.append((ip, purpose, write))
            yield "client"

        with (
            patch(
                f"{_PAIRING}.check_marge_account_uuid",
                new_callable=AsyncMock,
                return_value=None,
            ),
            patch(f"{_PAIRING}.ssh_operation", fake_session),
            patch(
                f"{_PAIRING}.set_account_uuid_via_ssh",
                new_callable=AsyncMock,
                side_effect=lambda client, uuid, name: AccountPairingResult(
                    success=True, had_uuid=False, uuid=uuid
                ),
            ),
        ):
            result = await ensure_household_account_uuid("192.168.1.10", _A, devices)

        assert result.success is True
        assert opened == [("192.168.1.10", "account-uuid", True)]

    @pytest.mark.asyncio
    async def test_info_failure_changes_nothing(self, repos):
        import httpx

        devices, _ = repos
        with (
            patch(
                f"{_PAIRING}.check_marge_account_uuid",
                new_callable=AsyncMock,
                side_effect=httpx.ConnectError("offline"),
            ),
            patch(f"{_PAIRING}.set_account_uuid_via_ssh", new_callable=AsyncMock) as w,
        ):
            result = await ensure_household_account_uuid(
                "192.168.1.10", _A, devices, ssh=AsyncMock()
            )

        assert result.success is False
        assert "Cannot verify" in result.error
        w.assert_not_awaited()
        assert (await devices.get_by_device_id(_A)).marge_account_uuid is None


# ── is_valid_account_uuid ────────────────────────────────────────


class TestIsValidAccountUUID:
    """Tests for UUID format validation."""

    @pytest.mark.parametrize(
        "uuid",
        ["1234567", "5448503", "9999999", "1000000", "12345678"],
    )
    def test_valid_uuids(self, uuid):
        assert is_valid_account_uuid(uuid) is True

    @pytest.mark.parametrize(
        "uuid",
        ["", "abc", "123", "123456", "abcdefg", "123456a", "12 3456", " 1234567"],
    )
    def test_invalid_uuids(self, uuid):
        assert is_valid_account_uuid(uuid) is False


# ── check_marge_account_uuid with invalid UUID ───────────────────


class TestCheckMargeAccountUUIDInvalid:
    """check_marge_account_uuid returns None for invalid UUID formats."""

    @pytest.mark.asyncio
    async def test_returns_none_for_non_digit_uuid(self):
        mock_resp = MagicMock()
        mock_resp.text = _INFO_INVALID_UUID
        mock_resp.raise_for_status = MagicMock()

        with patch(
            "opencloudtouch.setup.account_pairing_service.httpx.AsyncClient"
        ) as mock_cls:
            mock_client = AsyncMock()
            mock_client.get = AsyncMock(return_value=mock_resp)
            mock_client.__aenter__ = AsyncMock(return_value=mock_client)
            mock_client.__aexit__ = AsyncMock(return_value=False)
            mock_cls.return_value = mock_client

            result = await check_marge_account_uuid("192.168.1.100")
            assert result is None
