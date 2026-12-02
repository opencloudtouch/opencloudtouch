"""Tests for account_pairing_service — margeAccountUUID check & setMargeAccount pairing."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

import httpx
import respx

from opencloudtouch.setup.account_pairing_service import (
    _generate_account_uuid,
    check_marge_account_uuid,
    ensure_household_account_uuid,
    is_valid_account_uuid,
    pair_with_account,
)

# ── Fixtures ──────────────────────────────────────────────────────

_PAIRING = "opencloudtouch.setup.account_pairing_service"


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


# ── pair_with_account (setMargeAccount, GAP-03) ──────────────────

_SPEAKER = "http://192.168.1.100:8090"


def _info(uuid: str) -> str:
    return f'<info deviceID="AABBCCDDEEFF"><margeAccountUUID>{uuid}</margeAccountUUID></info>'


class TestPairWithAccount:
    """The speaker is paired through its own API, never through an SSH file write."""

    @pytest.mark.asyncio
    @respx.mock
    async def test_posts_set_marge_account_and_waits_for_info(self):
        pair = respx.post(f"{_SPEAKER}/setMargeAccount").mock(
            return_value=httpx.Response(200, text="<status>/setMargeAccount</status>")
        )
        respx.get(f"{_SPEAKER}/info").mock(
            side_effect=[
                httpx.Response(200, text=_info("9999999")),
                httpx.Response(200, text=_info("1234567")),
            ]
        )

        with patch(f"{_PAIRING}._PAIR_POLL_SECONDS", 0):
            assert await pair_with_account("192.168.1.100", "1234567") is None

        body = pair.calls.last.request.content.decode()
        assert "<PairDeviceWithAccount><accountId>1234567</accountId>" in body
        assert "<userAuthToken>opencloudtouch</userAuthToken>" in body

    @pytest.mark.asyncio
    @respx.mock
    async def test_rejected_request_is_an_error(self):
        respx.post(f"{_SPEAKER}/setMargeAccount").mock(
            return_value=httpx.Response(500, text="<errors/>")
        )
        error = await pair_with_account("192.168.1.100", "1234567")
        assert error == "setMargeAccount answered HTTP 500"

    @pytest.mark.asyncio
    @respx.mock
    async def test_unreachable_speaker_is_an_error(self):
        respx.post(f"{_SPEAKER}/setMargeAccount").mock(
            side_effect=httpx.ConnectError("offline")
        )
        error = await pair_with_account("192.168.1.100", "1234567")
        assert error.startswith("setMargeAccount failed")

    @pytest.mark.asyncio
    @respx.mock
    async def test_account_never_reported_times_out(self):
        respx.post(f"{_SPEAKER}/setMargeAccount").mock(
            return_value=httpx.Response(200)
        )
        respx.get(f"{_SPEAKER}/info").mock(
            return_value=httpx.Response(200, text=_info("9999999"))
        )
        with (
            patch(f"{_PAIRING}._PAIR_SETTLE_SECONDS", 0),
            patch(f"{_PAIRING}._PAIR_POLL_SECONDS", 0),
        ):
            error = await pair_with_account("192.168.1.100", "1234567")
        assert "did not report account 1234567" in error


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
    """Run the pairing; record what OCT's DB held at the moment the speaker is paired."""
    devices, sources = repos

    async def write(device_ip, uuid, device_port):
        stored = await devices.get_by_device_id(device_id)
        served = [s.server_id for s in await sources.list_for_account(uuid)]
        writes.append((uuid, stored.marge_account_uuid, stored.uuid_source, served))
        return None if write_ok else "boom"

    with (
        patch(
            f"{_PAIRING}.check_marge_account_uuid",
            new_callable=AsyncMock,
            return_value=reported,
        ),
        patch(
            f"{_PAIRING}.pair_with_account",
            new_callable=AsyncMock,
            side_effect=write,
        ),
    ):
        return await ensure_household_account_uuid(
            "192.168.1.10", device_id, devices, source_repo=sources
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
        # OCT's DB held device -> account before the speaker was paired.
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
        # Device row and its sources were moved before the speaker was paired.
        assert writes == [(household, household, "household", ["server-b"])]
        shared = await devices.get_all_by_account_uuid(household)
        assert {d.device_id for d in shared} == {_A, _B}

    @pytest.mark.asyncio
    async def test_speaker_already_in_household_is_not_paired_again(self, repos):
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
    async def test_failed_pairing_restores_previous_account(self, repos):
        devices, _ = repos
        await devices.update_marge_account_uuid(_A, "1234567", uuid_source="household")
        await devices.update_marge_account_uuid(_B, "7654321", uuid_source="existing")

        result = await _pair(repos, _B, "7654321", [], write_ok=False)

        assert result.success is False
        assert result.error == "boom"
        stored = await devices.get_by_device_id(_B)
        assert (stored.marge_account_uuid, stored.uuid_source) == (
            "7654321",
            "existing",
        )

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
            patch(f"{_PAIRING}.pair_with_account", new_callable=AsyncMock) as w,
        ):
            result = await ensure_household_account_uuid("192.168.1.10", _A, devices)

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
