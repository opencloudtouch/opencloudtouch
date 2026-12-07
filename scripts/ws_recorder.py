"""Record raw SoundTouch websocket messages to a JSONL file (read-only).

Usage:
    python scripts/ws_recorder.py --speaker ST10=192.0.2.10 --speaker ST20=192.0.2.11 \
        --duration 600 [--out .out/state-sync-recordings/run.jsonl]

Connects to ``ws://<ip>:8080`` with subprotocol ``gabbo`` and appends one JSON line per
websocket message, unparsed: ``{"ts": <ISO UTC receive time>, "speaker": LABEL, "raw": ...}``.
Connection changes are logged as ``{"ts", "speaker", "event": "connected"|"disconnected"}``;
a ``connected`` line after a drop carries ``down_since`` (the gap start). The recorder sends
nothing except websocket control frames (pings) and makes no HTTP request to a speaker.
Stop with Ctrl+C or ``--duration``. Turn a recording into fixtures with ``ws_fixtures.py``.
"""

from __future__ import annotations

import argparse
import asyncio
import json
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path

from websockets import Subprotocol
from websockets.asyncio.client import connect
from websockets.exceptions import ConnectionClosed, InvalidHandshake

DEFAULT_DIR = Path(__file__).resolve().parents[1] / ".out" / "state-sync-recordings"


def _now() -> str:
    return datetime.now(UTC).isoformat()


async def record_speaker(
    label: str, uri: str, write: Callable[[dict], None], retry: float
) -> None:
    """Record one speaker forever, reconnecting after ``retry`` seconds on any drop."""
    down_since: str | None = None
    while True:
        try:
            async with connect(
                uri,
                subprotocols=[Subprotocol("gabbo")],
                ping_interval=30,
                ping_timeout=10,
                open_timeout=10,
                proxy=None,
            ) as ws:
                write(
                    {"speaker": label, "event": "connected", "down_since": down_since}
                )
                down_since = None
                async for message in ws:
                    raw = (
                        message
                        if isinstance(message, str)
                        else message.decode("utf-8", "replace")
                    )
                    write({"speaker": label, "raw": raw})
            error = "closed by peer"
        except (ConnectionClosed, InvalidHandshake, OSError, TimeoutError) as exc:
            error = repr(exc)
        if down_since is None:
            down_since = _now()
            # one clock read: the reconnect line's down_since must equal this ts
            write(
                {
                    "ts": down_since,
                    "speaker": label,
                    "event": "disconnected",
                    "error": error,
                }
            )
        await asyncio.sleep(retry)


async def record(
    targets: dict[str, str], out: Path, duration: float | None, retry: float = 2.0
) -> None:
    """Record every ``label -> ws uri`` target into ``out`` (appending) until ``duration`` ends."""
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("a", encoding="utf-8") as fh:

        def write(entry: dict) -> None:
            fh.write(json.dumps({"ts": _now(), **entry}, ensure_ascii=False) + "\n")
            fh.flush()  # keep every line on disk even if the run is killed

        try:
            async with asyncio.timeout(duration):
                await asyncio.gather(
                    *(
                        record_speaker(lbl, uri, write, retry)
                        for lbl, uri in targets.items()
                    )
                )
        except TimeoutError:
            pass


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--speaker", action="append", required=True, metavar="LABEL=IP")
    parser.add_argument("--out", type=Path)
    parser.add_argument("--duration", type=float, help="seconds; default: until Ctrl+C")
    args = parser.parse_args(argv)
    targets = {}
    for spec in args.speaker:
        label, sep, ip = spec.partition("=")
        if not sep or not label or not ip:
            parser.error(f"--speaker expects LABEL=IP, got {spec!r}")
        targets[label] = f"ws://{ip}:8080"
    out = args.out or DEFAULT_DIR / f"{datetime.now(UTC):%Y%m%dT%H%M%SZ}.jsonl"
    print(f"Recording {', '.join(targets)} to {out}")
    try:
        asyncio.run(record(targets, out, args.duration))
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
