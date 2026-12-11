"""mDNS discovery (GAP-22): `_soundtouch._tcp` PTR/SRV/TXT/A from one query, TXT MAC = deviceID."""

import struct

import pytest

from opencloudtouch.devices.discovery.mdns import (
    MdnsDiscovery,
    build_query,
    speakers_from,
)

SERVICE = "_soundtouch._tcp.local"


def _name(name: str) -> bytes:
    return (
        b"".join(bytes([len(p)]) + p for p in (s.encode() for s in name.split(".")))
        + b"\0"
    )


def _rr(name: bytes, rtype: int, rdata: bytes) -> bytes:
    return name + struct.pack("!HHIH", rtype, 0x8001, 120, len(rdata)) + rdata


def _packet(answers: list[bytes], additional: list[bytes] = ()) -> bytes:
    header = struct.pack("!HHHHHH", 0, 0x8400, 0, len(answers), 0, len(additional))
    return header + b"".join(answers) + b"".join(additional)


def _txt(*pairs: str) -> bytes:
    return b"".join(bytes([len(p.encode())]) + p.encode() for p in pairs)


def _speaker(label: str, mac: str, host: str, ip: str) -> bytes:
    instance = _name(f"{label}.{SERVICE}")
    ptr = _rr(_name(SERVICE), 12, instance)
    srv = _rr(instance, 33, struct.pack("!HHH", 0, 0, 8090) + _name(host))
    txt = _rr(
        instance, 16, _txt("DESCRIPTION=SoundTouch", f"MAC={mac}", "MODEL=SoundTouch")
    )
    a = _rr(_name(host), 1, bytes(int(x) for x in ip.split(".")))
    return _packet([ptr], [srv, txt, a])


def test_the_query_asks_for_the_soundtouch_service_pointer():
    query = build_query()
    assert query[4:6] == b"\x00\x01"  # one question
    assert _name(SERVICE) + struct.pack("!HH", 12, 1) in query


def test_a_speaker_answer_gives_its_device_id_name_and_address():
    packet = _speaker(
        "Testgerät", "689E194F7D2F", "Bose-SM2-689e194f7d2f.local", "192.168.178.79"
    )
    found = speakers_from([(packet, "192.168.178.79")])
    assert found == {
        "689E194F7D2F": {
            "ip": "192.168.178.79",
            "device_id": "689E194F7D2F",
            "name": "Testgerät",
        }
    }


def test_records_in_the_answer_section_and_compressed_names_count_too():
    # Everything in the answers; the SRV target and the A owner point back into the packet
    instance = _name(f"Küche.{SERVICE}")
    header_len = 12
    ptr = _rr(_name(SERVICE), 12, instance)
    instance_at = header_len + len(_name(SERVICE)) + 10  # rdata of the PTR
    pointer = struct.pack("!H", 0xC000 | instance_at)
    host = _name("kueche.local")
    srv = _rr(pointer, 33, struct.pack("!HHH", 0, 0, 8090) + host)
    txt = _rr(pointer, 16, _txt("MAC=a0:f6:fd:5b:68:34"))
    a = _rr(host, 1, bytes([192, 168, 178, 124]))
    found = speakers_from([(_packet([ptr, srv, txt, a]), "192.168.178.124")])
    assert found["A0F6FD5B6834"]["name"] == "Küche"
    assert found["A0F6FD5B6834"]["ip"] == "192.168.178.124"


def test_without_an_a_record_the_sender_address_is_used():
    instance = _name(f"Bad.{SERVICE}")
    packet = _packet(
        [_rr(_name(SERVICE), 12, instance), _rr(instance, 16, _txt("MAC=112233445566"))]
    )
    assert speakers_from([(packet, "10.0.0.7")])["112233445566"]["ip"] == "10.0.0.7"


@pytest.mark.parametrize("mac", ["", "not-a-device", "MAC"])
def test_an_answer_without_a_valid_device_id_is_skipped(mac):
    packet = _speaker("Fremd", mac, "x.local", "10.0.0.9")
    assert speakers_from([(packet, "10.0.0.9")]) == {}


def test_broken_packets_are_ignored():
    good = _speaker("Testgerät", "689E194F7D2F", "h.local", "192.168.178.79")
    loop = _packet(
        [
            _name(SERVICE)[:0]
            + b"\xc0\x0c"
            + struct.pack("!HHIH", 12, 1, 1, 2)
            + b"\xc0\x0c"
        ]
    )
    found = speakers_from(
        [(b"\x00\x01", "10.0.0.1"), (loop, "10.0.0.2"), (good, "192.168.178.79")]
    )
    assert list(found) == ["689E194F7D2F"]


@pytest.mark.asyncio
async def test_discover_returns_the_speakers_of_the_received_answers(monkeypatch):
    packet = _speaker("Testgerät", "689E194F7D2F", "h.local", "192.168.178.79")
    discovery = MdnsDiscovery(timeout=1)
    monkeypatch.setattr(discovery, "_query", lambda: [(packet, "192.168.178.79")])
    assert list(await discovery.discover()) == ["689E194F7D2F"]


@pytest.mark.asyncio
async def test_a_socket_error_gives_no_speakers(monkeypatch):
    discovery = MdnsDiscovery(timeout=1)

    def fail():
        raise OSError("no network")

    monkeypatch.setattr(discovery, "_query", fail)
    assert await discovery.discover() == {}
