"""Regression tests for the stable derivation of the first household account UUID."""

from unittest.mock import AsyncMock, patch

import pytest

from opencloudtouch.setup.account_pairing_service import (
    AccountPairingResult,
    _generate_account_uuid,
    ensure_household_account_uuid,
    is_valid_account_uuid,
)


def test_uuid_is_stable_between_servers_and_mac_formats():
    expected = _generate_account_uuid("AABBCCDDEEFF")
    assert expected == _generate_account_uuid("aa:bb:cc:dd:ee:ff")
    assert expected == _generate_account_uuid("aa-bb-cc-dd-ee-ff")
    assert is_valid_account_uuid(expected)
    assert len(expected) == 7


@pytest.mark.asyncio
async def test_two_independent_servers_choose_identical_uuid():
    values = []

    async def write_uuid(ssh, uuid, device_name):
        return AccountPairingResult(success=True, had_uuid=False, uuid=uuid)

    for _ in range(2):
        repo = AsyncMock()
        repo.get_household_account_uuid.return_value = None
        with (
            patch(
                "opencloudtouch.setup.account_pairing_service.check_marge_account_uuid",
                new_callable=AsyncMock,
                return_value=None,
            ),
            patch(
                "opencloudtouch.setup.account_pairing_service.set_account_uuid_via_ssh",
                new_callable=AsyncMock,
                side_effect=write_uuid,
            ),
        ):
            result = await ensure_household_account_uuid(
                "192.168.1.100", "AABBCCDDEEFF", repo, ssh=AsyncMock()
            )
            assert result.success
            values.append(result.uuid)

    assert values == [_generate_account_uuid("AABBCCDDEEFF")] * 2


@pytest.mark.asyncio
async def test_info_connection_failure_never_writes_uuid():
    import httpx

    from opencloudtouch.setup.account_pairing_service import ensure_account_uuid

    with (
        patch(
            "opencloudtouch.setup.account_pairing_service.httpx.AsyncClient"
        ) as client_cls,
        patch(
            "opencloudtouch.setup.account_pairing_service.set_account_uuid_via_ssh",
            new_callable=AsyncMock,
        ) as setter,
    ):
        client = AsyncMock()
        client.get.side_effect = httpx.ConnectError("offline")
        client_cls.return_value.__aenter__ = AsyncMock(return_value=client)
        client_cls.return_value.__aexit__ = AsyncMock(return_value=False)
        result = await ensure_account_uuid(
            "192.168.1.100", device_id="AABBCCDDEEFF", ssh=AsyncMock()
        )
    assert result.success is False
    assert "Cannot verify" in result.error
    setter.assert_not_called()


@pytest.mark.asyncio
@pytest.mark.parametrize("invalid_mac", ["", "AABBCC", "AABBCCDDEEFG", "not-a-mac"])
async def test_invalid_mac_does_not_trigger_ssh_write(invalid_mac):
    """Reject invalid device IDs instead of assigning a made-up UUID."""
    repo = AsyncMock()
    repo.get_household_account_uuid.return_value = None

    with (
        patch(
            "opencloudtouch.setup.account_pairing_service.check_marge_account_uuid",
            new_callable=AsyncMock,
            return_value=None,
        ),
        patch(
            "opencloudtouch.setup.account_pairing_service.set_account_uuid_via_ssh",
            new_callable=AsyncMock,
        ) as writer,
    ):
        result = await ensure_household_account_uuid(
            "192.168.1.100", invalid_mac, repo, ssh=AsyncMock()
        )

    assert result.success is False
    assert "MAC address" in result.error
    writer.assert_not_awaited()
