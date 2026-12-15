"""mDNS discovery of SoundTouch speakers (GAP-22).

The speakers announce `_soundtouch._tcp` and answer a query sent from an ephemeral port by
unicast to that port (legacy unicast, verified on 15 household speakers): OCT never binds UDP
5353, so it does not compete with avahi or Bonjour. TXT ``MAC`` is the deviceID (pkg-02). The
TXT ``MODEL`` is always "SoundTouch" and is not used (GAP-29): the product model comes from /info.
"""

import asyncio
import logging
import socket
import struct
import time

from opencloudtouch.oct_core.identity import DeviceIdentity

logger = logging.getLogger(__name__)

SERVICE = "_soundtouch._tcp.local"
MDNS_GROUP = ("224.0.0.251", 5353)  # NOSONAR - the mDNS multicast group
PTR, TXT, SRV, A = 12, 16, 33, 1


def _encode_name(name: str) -> bytes:
    return (
        b"".join(bytes([len(p)]) + p for p in (s.encode() for s in name.split(".")))
        + b"\0"
    )


def build_query() -> bytes:
    """One PTR question for the SoundTouch service."""
    return (
        struct.pack("!HHHHHH", 0, 0, 1, 0, 0, 0)
        + _encode_name(SERVICE)
        + struct.pack("!HH", PTR, 1)
    )


def _read_name(data: bytes, offset: int) -> tuple[list[str], int]:
    """Labels of the name at ``offset`` (with compression) and the offset after it."""
    labels: list[str] = []
    end = None
    for _ in range(128):  # bounds pointer loops
        length = data[offset]
        if length & 0xC0 == 0xC0:
            if end is None:
                end = offset + 2
            offset = ((length & 0x3F) << 8) | data[offset + 1]
            continue
        offset += 1
        if length == 0:
            return labels, end if end is not None else offset
        labels.append(data[offset : offset + length].decode("utf-8", "replace"))
        offset += length
    raise ValueError("name pointer loop")


def _records(data: bytes):
    """``(owner labels, type, rdata offset, rdata length)`` of every resource record."""
    _, _, questions, *counts = struct.unpack("!HHHHHH", data[:12])
    offset = 12
    for _ in range(questions):
        offset = _read_name(data, offset)[1] + 4
    for _ in range(sum(counts)):
        owner, offset = _read_name(data, offset)
        rtype, _, _, length = struct.unpack("!HHIH", data[offset : offset + 10])
        offset += 10
        if offset + length > len(data):
            raise ValueError("truncated record")
        yield owner, rtype, offset, length
        offset += length


def _txt_mac(data: bytes, at: int, length: int) -> str | None:
    """The ``MAC=`` entry of a TXT record's rdata, if it has one."""
    pos, end = at, at + length
    while pos < end:
        entry = data[pos + 1 : pos + 1 + data[pos]].decode("utf-8", "replace")
        pos += 1 + data[pos]
        if entry.upper().startswith("MAC="):
            return entry[4:]
    return None


def _collect(
    data: bytes,
    sender: str,
    instances: dict[str, tuple[str, str]],
    macs: dict[str, str],
    targets: dict[str, str],
    addresses: dict[str, str],
) -> None:
    """Sort the records of one answer into the PTR/TXT/SRV/A tables."""
    service = SERVICE.lower().split(".")
    for owner, rtype, at, length in _records(data):
        key = ".".join(owner).lower()
        if rtype == PTR and [s.lower() for s in owner] == service:
            labels = _read_name(data, at)[0]
            instances[".".join(labels).lower()] = (labels[0], sender)
        elif rtype == TXT:
            mac = _txt_mac(data, at, length)
            if mac is not None:
                macs[key] = mac
        elif rtype == SRV:
            targets[key] = ".".join(_read_name(data, at + 6)[0]).lower()
        elif rtype == A and length == 4:
            addresses[key] = socket.inet_ntoa(data[at : at + 4])


def speakers_from(packets: list[tuple[bytes, str]]) -> dict[str, dict[str, str]]:
    """deviceID -> {ip, device_id, name} from the answers; SRV/A may sit in any section."""
    instances: dict[str, tuple[str, str]] = {}  # key -> (name, sender)
    macs: dict[str, str] = {}
    targets: dict[str, str] = {}
    addresses: dict[str, str] = {}
    for data, sender in packets:
        try:
            _collect(data, sender, instances, macs, targets, addresses)
        except (ValueError, IndexError, struct.error):
            logger.debug("Ignoring a malformed mDNS answer from %s", sender)

    found: dict[str, dict[str, str]] = {}
    for key, (name, sender) in instances.items():
        try:
            device_id = DeviceIdentity.parse(macs.get(key, "")).device_id
        except ValueError:
            continue
        ip = addresses.get(targets.get(key, ""), sender)
        found[device_id] = {"ip": ip, "device_id": device_id, "name": name}
    return found


class MdnsDiscovery:
    SEND_AT = (0.0, 0.5, 1.0)  # repeated queries survive UDP loss

    def __init__(self, timeout: float = 3, interface: str | None = None):
        self.timeout = timeout
        self.interface = interface

    async def discover(self) -> dict[str, dict[str, str]]:
        try:
            packets = await asyncio.to_thread(self._query)
        except OSError as exc:
            logger.warning("mDNS discovery failed: %s", exc)
            return {}
        speakers = speakers_from(packets)
        logger.info("mDNS discovery found %d speaker(s)", len(speakers))
        return speakers

    def _query(self) -> list[tuple[bytes, str]]:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
        try:
            if self.interface:
                sock.setsockopt(
                    socket.IPPROTO_IP,
                    socket.IP_MULTICAST_IF,
                    socket.inet_aton(self.interface),
                )
            # No bind: the first sendto picks the ephemeral port the unicast answers come back to
            query, pending, packets = build_query(), list(self.SEND_AT), []
            start = time.monotonic()
            while (left := start + self.timeout - time.monotonic()) > 0:
                if pending and time.monotonic() - start >= pending[0]:
                    pending.pop(0)
                    sock.sendto(query, MDNS_GROUP)
                sock.settimeout(min(left, 0.1))
                try:
                    data, (sender, _) = sock.recvfrom(9000)
                except TimeoutError:
                    continue
                packets.append((data, sender))
            return packets
        finally:
            sock.close()
