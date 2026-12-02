"""Persistence initialization service for SoundTouch devices.

Factory-reset devices lack the BoseApp-Persistence files that the
firmware requires for proper preset playback and source initialization.
Without these files the device never fully initialises its playback
state, causing INVALID_SOURCE on preset recall (GitHub Issue #167).

This service creates a missing Sources.xml (available music sources).
SystemConfigurationDB.xml is the firmware's own file: it is created by
setMargeAccount, never by OCT (GAP-03).

Discovery credit: @Zimbo88 (GitHub Issue #167 comment, 2026-05-12).
"""

import base64
import logging
from dataclasses import dataclass
from typing import Optional

from opencloudtouch.core.source_types import BASE_SOURCES
from opencloudtouch.setup.ssh_client import SoundTouchSSHClient

logger = logging.getLogger(__name__)

_PERSISTENCE_DIR = "/mnt/nv/BoseApp-Persistence/1"


def build_sources_xml() -> str:
    """Build Sources.xml content for Bose SoundTouch devices.

    Uses the centrally defined BASE_SOURCES from core.source_types.
    BLUETOOTH is deliberately excluded there.
    """
    lines = ['<?xml version="1.0" encoding="UTF-8" ?>', "<sources>"]
    for src in BASE_SOURCES:
        lines.extend(
            [
                f'    <source displayName="{src.display_name}" secret="" secretType="{src.auth_type}">',
                f'        <sourceKey type="{src.source_type}" account="{src.account}" />',
                "    </source>",
            ]
        )
    lines.append("</sources>")
    return "\n".join(lines) + "\n"


# Source types that firmware requires for preset playback.
# Subset of BASE_SOURCES — these are checked during setup verification.
REQUIRED_SOURCE_TYPES = {src.source_type for src in BASE_SOURCES}


@dataclass
class SourcesXmlResult:
    """Result of ensure_sources_xml. ``backup_path`` stays empty: nothing is ever replaced."""

    success: bool
    backup_path: str = ""
    written_path: str = ""
    had_existing: bool = False
    message: str = ""
    error: Optional[str] = None


async def ensure_sources_xml(ssh: SoundTouchSSHClient) -> SourcesXmlResult:
    """Create Sources.xml on a factory-new speaker only; never replace an existing one.

    GAP-02: the file holds the music-service secrets, which the Bose cloud can no longer
    restore. BoseApp owns it and rebuilds the source list from the Marge ``/full`` document,
    which OCT serves with all BASE_SOURCES, so an incomplete list is repaired by the speaker.
    """
    path = f"{_PERSISTENCE_DIR}/Sources.xml"
    had_existing = False

    try:
        await ssh.execute(f"mkdir -p {_PERSISTENCE_DIR}")
        had_existing = await _file_exists(ssh, path)
        if had_existing:
            logger.info("Sources.xml exists; left to the speaker (never overwritten)")
            return SourcesXmlResult(
                success=True,
                had_existing=True,
                message="Sources.xml kept; the speaker manages it",
            )

        await _write_file_atomic(ssh, path, build_sources_xml())
        logger.info("Created Sources.xml on a factory-new speaker")
        return SourcesXmlResult(
            success=True,
            written_path=path,
            message=f"Sources.xml created at {path}",
        )
    except Exception as e:
        logger.exception("Failed to create Sources.xml")
        return SourcesXmlResult(success=False, had_existing=had_existing, error=str(e))


async def _file_exists(ssh: SoundTouchSSHClient, path: str) -> bool:
    """Check if a file exists on the device."""
    result = await ssh.execute(f"test -f {path} && echo 'exists' || echo 'missing'")
    return "exists" in (result.output or "")


def _atomic_copy_cmd(src: str, path: str) -> str:
    """Shell command that copies ``src`` over ``path`` atomically (same rule as below)."""
    tmp = f"{path}.oct-new"
    return f"cp {src} {tmp} && sync && mv {tmp} {path} && sync"


async def _write_file_atomic(ssh: SoundTouchSSHClient, path: str, content: str) -> None:
    """Write content atomically: temp file next to the target, sync, same-filesystem rename.

    A /tmp (tmpfs) -> /mnt/nv (UBIFS) ``mv`` is copy + unlink and not atomic (GAP-01/02).
    """
    b64 = base64.b64encode(content.encode()).decode()
    tmp = f"{path}.oct-new"
    write_cmd = f"echo '{b64}' | base64 -d > {tmp} && sync && mv {tmp} {path} && sync"
    result = await ssh.execute(write_cmd)
    if not result.success:
        raise RuntimeError(f"Failed to write {path}: {result.error or result.output}")


