import asyncio
import json
import sys
from pathlib import Path

from websockets.asyncio.server import serve

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ws_fixtures import tags, write_fixtures
from ws_recorder import record

# Placeholder data only: documentation IPs, made-up ids and names.
DEV_A = "A1B2C3D4E5F6"
DEV_B = "0A0B0C0D0E0F"
NOW_PLAYING = (
    f'<updates deviceID="{DEV_A}"><nowPlayingUpdated deviceID="{DEV_A}">'
    f'<nowPlaying deviceID="{DEV_A}" source="TUNEIN" sourceAccount="user@example.com">'
    '<ContentItem source="TUNEIN" location="http://198.51.100.7:8000/s?id=1&amp;token=secret" '
    'sourceAccount="acct"><itemName>Jazz Radio</itemName></ContentItem>'
    "</nowPlaying></nowPlayingUpdated></updates>"
)
ZONE = (
    f'<updates deviceID="{DEV_A}"><zoneUpdated><zone master="{DEV_A}">'
    f'<member ipaddress="198.51.100.7">{DEV_A}</member>'
    f'<member ipaddress="198.51.100.8">{DEV_B}</member></zone></zoneUpdated></updates>'
)
NAME = f'<updates deviceID="{DEV_A}"><nameUpdated name="Kitchen"><name>Kitchen</name></nameUpdated></updates>'
INFO = (
    f'<info deviceID="{DEV_A}"><name>Kitchen</name><margeAccountUUID>1234567</margeAccountUUID>'
    "<serialNumber>XYZ987</serialNumber><macAddress>A1:B2:C3:D4:E5:F6</macAddress></info>"
)
SOURCES = (
    '<updates deviceID="A1B2C3D4E5F6"><sourcesUpdated><sourceItem source="STORED_MUSIC" '
    'sourceAccount="uuid-1/0">My Home NAS</sourceItem></sourcesUpdated></updates>'
)


def test_recorder_writes_raw_messages_and_logs_reconnect_gap(tmp_path):
    received_from_client = []
    connections = []

    async def handler(ws):
        connections.append(ws.subprotocol)
        await ws.send("<broken")  # invalid XML must be stored verbatim
        await ws.send(NOW_PLAYING)
        try:
            received_from_client.append(await asyncio.wait_for(ws.recv(), 0.2))
        except TimeoutError:
            pass
        if len(connections) == 1:
            return  # drop the first connection to force a reconnect
        await ws.wait_closed()

    async def run():
        async with serve(handler, "127.0.0.1", 0, subprotocols=["gabbo"]) as server:
            port = server.sockets[0].getsockname()[1]
            await record(
                {"ST10": f"ws://127.0.0.1:{port}"},
                tmp_path / "rec.jsonl",
                duration=1.0,
                retry=0.05,
            )

    asyncio.run(run())

    lines = [
        json.loads(line)
        for line in (tmp_path / "rec.jsonl").read_text(encoding="utf-8").splitlines()
    ]
    assert [entry.get("raw") or entry["event"] for entry in lines] == [
        "connected",
        "<broken",
        NOW_PLAYING,
        "disconnected",
        "connected",
        "<broken",
        NOW_PLAYING,
    ]
    assert all(entry["speaker"] == "ST10" and entry["ts"] for entry in lines)
    assert lines[0]["down_since"] is None
    assert lines[4]["down_since"] == lines[3]["ts"]
    assert connections == ["gabbo", "gabbo"]
    assert received_from_client == []


def test_tags_reads_root_and_first_child():
    assert tags('<?xml version="1.0"?><updates a="1"><volumeUpdated/></updates>') == (
        "updates",
        "volumeUpdated",
    )
    assert tags("<SoundTouchSdkInfo/>") == ("SoundTouchSdkInfo", None)
    assert tags("not xml") is None


def _recording(tmp_path, entries):
    path = tmp_path / "rec.jsonl"
    path.write_text("\n".join(json.dumps(e) for e in entries) + "\n", encoding="utf-8")
    return path


def test_fixtures_anonymise_ids_ips_accounts_and_names(tmp_path):
    rec = _recording(
        tmp_path,
        [{"ts": "t", "speaker": "kitchen", "event": "connected", "down_since": None}]
        + [
            {"ts": "t", "speaker": "kitchen", "raw": raw}
            for raw in (NOW_PLAYING, ZONE, NAME, INFO, SOURCES)
        ]
        + [{"ts": "t", "speaker": "unmapped", "raw": NOW_PLAYING}],
    )
    out = tmp_path / "fixtures"
    paths = write_fixtures(rec, {"kitchen": "ST10"}, out)

    assert sorted(p.relative_to(out).as_posix() for p in paths) == [
        "ST10/info__name.xml",
        "ST10/updates__nameUpdated.xml",
        "ST10/updates__nowPlayingUpdated.xml",
        "ST10/updates__sourcesUpdated.xml",
        "ST10/updates__zoneUpdated.xml",
    ]
    text = "".join(p.read_text(encoding="utf-8") for p in paths)
    for secret in (DEV_A, DEV_B, "A1:B2", "198.51.100", "user@example.com", "acct", "token=secret",
                   "Kitchen", "1234567", "XYZ987", "uuid-1", "My Home NAS"):  # fmt: skip
        assert secret not in text
    zone = (out / "ST10/updates__zoneUpdated.xml").read_text(encoding="utf-8")
    assert zone == (
        '<updates deviceID="ST10-A"><zoneUpdated><zone master="ST10-A">'
        '<member ipaddress="192.0.2.1">ST10-A</member>'
        '<member ipaddress="192.0.2.2">DEVICE-A</member></zone></zoneUpdated></updates>\n'
    )
    now_playing = (out / "ST10/updates__nowPlayingUpdated.xml").read_text(
        encoding="utf-8"
    )
    assert 'sourceAccount=""' in now_playing
    assert "http://192.0.2.1:8000/s?id=REDACTED&amp;token=REDACTED" in now_playing
    assert "<itemName>Jazz Radio</itemName>" in now_playing
    name = (out / "ST10/updates__nameUpdated.xml").read_text(encoding="utf-8")
    assert '<nameUpdated name="Speaker"><name>Speaker</name>' in name
    info = (out / "ST10/info__name.xml").read_text(encoding="utf-8")
    assert "<macAddress>ST10-A</macAddress>" in info
    assert "<margeAccountUUID></margeAccountUUID>" in info


def test_fixtures_are_idempotent(tmp_path):
    rec = _recording(
        tmp_path,
        [{"ts": "t", "speaker": "s", "raw": raw} for raw in (ZONE, NOW_PLAYING)],
    )
    out = tmp_path / "fixtures"
    first = {p: p.read_bytes() for p in write_fixtures(rec, {"s": "ST20"}, out)}
    second = {p: p.read_bytes() for p in write_fixtures(rec, {"s": "ST20"}, out)}
    assert first == second
