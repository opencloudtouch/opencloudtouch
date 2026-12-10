"""Per-device Marge token: storage in the devices table and caller resolution."""

import logging
import tempfile
from pathlib import Path
from unittest.mock import AsyncMock

import pytest

from opencloudtouch.db import Device, DeviceRepository
from opencloudtouch.marge.service import MargeService, token_tag


def _device(device_id: str, ip: str, account: str = "acc") -> Device:
    return Device(
        device_id=device_id,
        ip=ip,
        name=device_id,
        model="SoundTouch 10",
        mac_address=device_id,
        firmware_version="1.0.0",
        marge_account_uuid=account,
    )


@pytest.fixture
async def repo():
    with tempfile.NamedTemporaryFile(suffix=".db", delete=False) as f:
        db_path = f.name
    repository = DeviceRepository(db_path)
    await repository.initialize()
    yield repository
    await repository.close()
    Path(db_path).unlink()


@pytest.fixture
async def marge(repo):
    await repo.upsert(_device("AA", "192.0.2.1"))
    await repo.upsert(_device("BB", "192.0.2.2"))
    await repo.upsert(_device("CC", "192.0.2.3", account="other"))
    return MargeService(AsyncMock(), AsyncMock(), device_repo=repo)


class TestRepository:
    async def test_migration_adds_unique_token_column(self, repo):
        cur = await repo._db.execute(
            "SELECT version FROM schema_versions WHERE version = 106"
        )
        assert await cur.fetchone()
        await repo.upsert(_device("AA", "192.0.2.1"))
        await repo.upsert(_device("BB", "192.0.2.2"))
        with pytest.raises(Exception, match="UNIQUE"):
            await repo._db.execute("UPDATE devices SET marge_token='t'")

    async def test_ensure_token_creates_once(self, repo):
        await repo.upsert(_device("AA", "192.0.2.1"))
        first = await repo.ensure_marge_token("AA")
        assert len(first) >= 32
        assert await repo.ensure_marge_token("AA") == first
        found = await repo.get_by_marge_token(first)
        assert found
        assert found.device_id == "AA"

    async def test_unknown_token_finds_nothing(self, repo):
        assert await repo.get_by_marge_token("nope") is None


class TestResolveCaller:
    async def test_valid_token_wins_over_ip_and_is_not_resent(self, marge, repo):
        token = await repo.ensure_marge_token("BB")
        got = await marge.resolve_caller("acc", "192.0.2.2", token)
        assert got == ("BB", None)

    @pytest.mark.parametrize("auth", [None, "", "null", "unknown-token"])
    async def test_fallback_to_ip_issues_token(self, marge, repo, auth):
        device_id, refresh = await marge.resolve_caller("acc", "192.0.2.1", auth)
        assert device_id == "AA"
        assert refresh == await repo.ensure_marge_token("AA")

    async def test_known_token_only_counts_inside_the_account(self, marge, repo):
        foreign = await repo.ensure_marge_token("CC")
        device_id, refresh = await marge.resolve_caller("acc", "192.0.2.1", foreign)
        assert device_id == "AA"
        assert refresh == await repo.ensure_marge_token("AA")

    async def test_no_match_returns_nothing(self, marge):
        assert await marge.resolve_caller("acc", "192.0.2.99", "null") == (None, None)
        assert await marge.resolve_caller("acc", None, None) == (None, None)

    async def test_token_is_not_logged_in_full(self, marge, repo, caplog):
        caplog.set_level(logging.DEBUG)
        token = await repo.ensure_marge_token("BB")
        await marge.resolve_caller("acc", "192.0.2.2", token)
        await marge.resolve_caller("acc", "192.0.2.1", "null")
        refresh = await repo.ensure_marge_token("AA")
        ours = " ".join(
            r.getMessage()
            for r in caplog.records
            if r.name.startswith("opencloudtouch")
        )
        assert "Handing token" in ours
        assert token not in ours
        assert refresh not in ours

    async def test_each_resolution_logs_its_path(self, marge, repo, caplog):
        caplog.set_level(logging.INFO, logger="opencloudtouch.marge.service")
        token = await repo.ensure_marge_token("BB")
        await marge.resolve_caller("acc", "192.0.2.2", token)
        await marge.resolve_caller("acc", "192.0.2.1", "null")
        await marge.resolve_caller("acc", "192.0.2.99", "null")
        lines = [
            r.getMessage() for r in caplog.records if "resolved by" in r.getMessage()
        ]
        aa = await repo.ensure_marge_token("AA")
        tt, ta = token_tag(token), token_tag(aa)
        assert lines == [
            f"[MARGE] Caller of account acc resolved by token: device BB, token {tt}",
            f"[MARGE] Caller of account acc resolved by ip: device AA, token {ta}",
            "[MARGE] Caller of account acc resolved by none: answering 503",
        ]
        assert token not in " ".join(lines)
        assert aa not in " ".join(lines)


class TestCallerIpUpdate:
    async def test_token_from_new_ip_stores_it_and_logs(self, marge, repo, caplog):
        caplog.set_level(logging.INFO, logger="opencloudtouch.marge.service")
        token = await repo.ensure_marge_token("BB")
        assert await marge.resolve_caller("acc", "192.0.2.77", token) == ("BB", None)
        assert (await repo.get_by_device_id("BB")).ip == "192.0.2.77"
        lines = [
            r.getMessage() for r in caplog.records if "IP updated" in r.getMessage()
        ]
        assert len(lines) == 1
        assert "resolved by token" in lines[0]
        assert "BB" in lines[0]
        assert token not in lines[0]

    async def test_same_ip_writes_nothing(self, marge, repo):
        token = await repo.ensure_marge_token("BB")
        repo.update_ip = AsyncMock()
        await marge.resolve_caller("acc", "192.0.2.2", token)
        repo.update_ip.assert_not_called()

    @pytest.mark.parametrize("client_ip,auth", [("192.0.2.1", "null"), (None, "tok")])
    async def test_ip_path_or_no_client_ip_writes_nothing(
        self, marge, repo, client_ip, auth
    ):
        if auth == "tok":
            auth = await repo.ensure_marge_token("BB")
        repo.update_ip = AsyncMock()
        await marge.resolve_caller("acc", client_ip, auth)
        repo.update_ip.assert_not_called()
