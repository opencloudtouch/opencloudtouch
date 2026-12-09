"""SQL parameters (per-device Marge token) must not reach the log at DEBUG."""

import logging
import tempfile
from pathlib import Path
from types import SimpleNamespace

from opencloudtouch.core.logging import setup_logging
from opencloudtouch.db import Device, DeviceRepository


async def test_debug_logging_does_not_leak_marge_token(monkeypatch, capsys):
    cfg = SimpleNamespace(
        log_level="DEBUG", log_format="text", log_dir=None, log_file=None
    )
    monkeypatch.setattr("opencloudtouch.core.logging.get_config", lambda: cfg)
    root = logging.getLogger()
    saved = (root.level, list(root.handlers))
    with tempfile.NamedTemporaryFile(suffix=".db", delete=False) as f:
        db_path = f.name
    repo = DeviceRepository(db_path)
    try:
        setup_logging()
        await repo.initialize()
        await repo.upsert(
            Device(
                device_id="AA",
                ip="192.0.2.1",
                name="AA",
                model="SoundTouch 10",
                mac_address="AA",
                firmware_version="1.0.0",
            )
        )
        token = await repo.ensure_marge_token("AA")
        await repo.get_by_marge_token(token)
        assert token not in capsys.readouterr().out
    finally:
        await repo.close()
        Path(db_path).unlink()
        root.setLevel(saved[0])
        root.handlers[:] = saved[1]
