"""The parser accepts every websocket message recorded from real speakers (one per model and tag).

Fixtures: tests/fixtures/websocket/<model>/<root>[__<child>].xml, anonymised by scripts/ws_fixtures.py.
"""

from __future__ import annotations

import logging
from pathlib import Path

import pytest

from opencloudtouch.devices.websocket.parser import _TAG_MAP, EventType, parse_event

FIXTURES = Path(__file__).resolve().parents[3] / "fixtures" / "websocket"
FILES = sorted(FIXTURES.glob("*/*.xml"))


@pytest.mark.parametrize("path", FILES, ids=lambda p: f"{p.parent.name}/{p.stem}")
def test_recorded_message_parses(path: Path, caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level(logging.WARNING):
        event = parse_event(path.read_text(encoding="utf-8"))
    root, _, child = path.stem.partition("__")
    if root != "updates":
        assert event is None, f"non-update root {root} must be ignored"
        assert not caplog.records, "a recorded idle message must not warn"
        return
    assert event is not None
    assert event.device_id == f"{path.parent.name}-A"
    assert event.event_type == _TAG_MAP.get(child, EventType.UNKNOWN)


def test_every_recorded_model_has_fixtures() -> None:
    assert {p.name for p in FIXTURES.iterdir()} >= {
        "ST10",
        "ST20",
        "ST30",
        "ST300",
        "WAVE",
        "PORTABLE",
    }
