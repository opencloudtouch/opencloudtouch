"""Passive SSDP NOTIFY listener (GAP-25).

Speakers send NOTIFY ssdp:alive every 30 s (max-age 1800, never byebye; pkg-02 C.2) with
USN uuid:BO5EBO5E-F00D-F00D-FEED-<deviceID> and a LOCATION on the speaker's address.
"""

from unittest.mock import AsyncMock

import pytest

from opencloudtouch.devices.discovery.notify_listener import (
    SsdpNotifyListener,
    parse_notify,
)


def _notify(device="689E194F7D2F", ip="192.168.1.79", nts="ssdp:alive") -> bytes:
    return (
        "NOTIFY * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nCACHE-CONTROL: max-age=1800\r\n"
        f"LOCATION: http://{ip}:8091/XD/BO5EBO5E-F00D-F00D-FEED-{device}.xml\r\n"
        f"NT: upnp:rootdevice\r\nNTS: {nts}\r\n"
        f"USN: uuid:BO5EBO5E-F00D-F00D-FEED-{device}::upnp:rootdevice\r\n\r\n"
    ).encode()


def test_parse_alive_gives_device_id_and_address():
    assert parse_notify(_notify()) == ("689E194F7D2F", "192.168.1.79")


@pytest.mark.parametrize(
    "data",
    [
        _notify(nts="ssdp:byebye"),
        b"M-SEARCH * HTTP/1.1\r\n\r\n",
        b"NOTIFY * HTTP/1.1\r\nNTS: ssdp:alive\r\nUSN: uuid:other-device\r\n"
        b"LOCATION: http://192.168.1.5:80/d.xml\r\n\r\n",
        b"\xff\xfe garbage",
    ],
)
def test_other_packets_are_ignored(data):
    assert parse_notify(data) is None


@pytest.mark.asyncio
async def test_new_or_moved_speaker_is_probed_once():
    known = {"689E194F7D2F": "192.168.1.79"}
    probe = AsyncMock()
    listener = SsdpNotifyListener(
        known_ip=AsyncMock(side_effect=known.get), probe=probe
    )

    await listener.handle(_notify(ip="192.168.1.79"))  # unchanged: nothing to do
    await listener.handle(_notify(ip="192.168.1.80"))  # moved
    await listener.handle(_notify(ip="192.168.1.80"))  # same announcement again
    await listener.handle(_notify(device="A0F6FD5B6834", ip="192.168.1.124"))  # new

    assert [c.args[0] for c in probe.await_args_list] == [
        "192.168.1.80",
        "192.168.1.124",
    ]


@pytest.mark.asyncio
async def test_a_failed_probe_is_retried_on_a_later_announcement():
    probe = AsyncMock(side_effect=[OSError("down"), None])
    listener = SsdpNotifyListener(known_ip=AsyncMock(return_value=None), probe=probe)

    await listener.handle(_notify())
    await listener.handle(_notify())

    assert probe.await_count == 2


def test_start_degrades_when_the_port_is_taken(caplog):
    import socket

    blocker = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    blocker.bind(("127.0.0.1", 0))
    port = blocker.getsockname()[1]
    try:
        listener = SsdpNotifyListener(
            known_ip=AsyncMock(), probe=AsyncMock(), port=port, bind_host="127.0.0.1"
        )
        with caplog.at_level("WARNING"):
            assert listener.open_socket() is None
        assert "NOTIFY listener" in caplog.text
    finally:
        blocker.close()
