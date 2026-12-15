"""Tests for persistence_service — factory-reset device initialization."""

from unittest.mock import AsyncMock

import pytest

from opencloudtouch.setup.persistence_service import (
    _PERSISTENCE_DIR,
    build_sources_xml,
    ensure_sources_xml,
)
from opencloudtouch.setup.ssh_client import CommandResult

# —— XML Generation ————————————————————————————————————


class TestSourcesXml:
    """Tests for the Sources.xml builder."""

    def test_contains_local_internet_radio(self):
        xml = build_sources_xml()
        assert 'type="LOCAL_INTERNET_RADIO"' in xml

    def test_contains_tunein(self):
        xml = build_sources_xml()
        assert 'type="TUNEIN"' in xml

    def test_contains_aux(self):
        xml = build_sources_xml()
        assert 'type="AUX"' in xml

    def test_contains_airplay(self):
        """AIRPLAY is in BASE_SOURCES."""
        xml = build_sources_xml()
        assert 'type="AIRPLAY"' in xml

    def test_has_xml_declaration(self):
        xml = build_sources_xml()
        assert xml.startswith('<?xml version="1.0"')

    def test_excludes_bluetooth(self):
        """BLUETOOTH is deliberately excluded from BASE_SOURCES."""
        xml = build_sources_xml()
        assert 'type="BLUETOOTH"' not in xml


# —— Helpers ———————————————————————————————————————————


def _mock_ssh(file_exists_map: dict[str, bool] | None = None) -> AsyncMock:
    """Create a mock SSH client with configurable file existence."""
    ssh = AsyncMock()
    exists = file_exists_map or {}

    async def fake_execute(cmd: str) -> CommandResult:
        # mkdir -p
        if cmd.startswith("mkdir"):
            return CommandResult(success=True, output="", exit_code=0)
        # file existence check
        if "test -f" in cmd:
            path = cmd.split("test -f ")[1].split(" &&")[0]
            found = exists.get(path, False)
            return CommandResult(
                success=True,
                output="exists" if found else "missing",
                exit_code=0,
            )
        # write (base64 pipe)
        if "base64 -d" in cmd:
            return CommandResult(success=True, output="", exit_code=0)
        # fallback
        return CommandResult(success=True, output="", exit_code=0)

    ssh.execute = AsyncMock(side_effect=fake_execute)
    return ssh


# —— ensure_sources_xml (GAP-02) ——————————————————————————


class TestEnsureSourcesXml:
    """GAP-02: an existing Sources.xml holds music-service secrets that the Bose cloud can
    no longer restore; BoseApp owns the file and rebuilds it from /full. OCT only creates
    it on a factory-new speaker and never replaces it."""

    @pytest.mark.asyncio
    async def test_creates_sources_on_a_factory_new_speaker(self):
        ssh = _mock_ssh({})
        result = await ensure_sources_xml(ssh)

        assert result.success is True
        assert result.had_existing is False
        assert result.backup_path == ""
        assert result.written_path == f"{_PERSISTENCE_DIR}/Sources.xml"
        cmds = [c.args[0] for c in ssh.execute.call_args_list]
        assert len([c for c in cmds if "base64 -d" in c]) == 1

    @pytest.mark.asyncio
    async def test_never_touches_an_existing_sources_xml(self):
        ssh = _mock_ssh({f"{_PERSISTENCE_DIR}/Sources.xml": True})
        result = await ensure_sources_xml(ssh)

        assert result.success is True
        assert result.had_existing is True
        assert result.written_path == ""
        assert result.backup_path == ""
        for cmd in (c.args[0] for c in ssh.execute.call_args_list):
            assert "base64" not in cmd, cmd
            assert "cp " not in cmd, cmd
            assert "mv " not in cmd, cmd

    @pytest.mark.asyncio
    async def test_write_stays_on_the_persistence_filesystem(self):
        """Same GAP-01 rule: tmpfs -> UBIFS mv is copy + unlink, not atomic."""
        ssh = _mock_ssh({})
        await ensure_sources_xml(ssh)

        path = f"{_PERSISTENCE_DIR}/Sources.xml"
        write = next(
            c.args[0] for c in ssh.execute.call_args_list if "base64" in c.args[0]
        )
        assert "/tmp/" not in write
        assert f"> {path}.oct-new && sync && mv {path}.oct-new {path}" in write

    @pytest.mark.asyncio
    async def test_returns_error_on_write_failure(self):
        ssh = _mock_ssh({})

        async def failing_execute(cmd: str) -> CommandResult:
            if "base64 -d" in cmd:
                return CommandResult(
                    success=False, output="", exit_code=1, error="disk full"
                )
            if cmd.startswith("mkdir"):
                return CommandResult(success=True, output="", exit_code=0)
            if "test -f" in cmd:
                return CommandResult(success=True, output="missing", exit_code=0)
            return CommandResult(success=True, output="", exit_code=0)

        ssh.execute = AsyncMock(side_effect=failing_execute)
        result = await ensure_sources_xml(ssh)

        assert result.success is False
        assert result.error is not None
