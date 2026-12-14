"""Passive SSDP NOTIFY listener: learns new speakers and address changes (GAP-25).

Speakers announce themselves with ``NOTIFY ssdp:alive`` every 30 s (max-age 1800, never
``byebye``; pkg-02 C.2). The USN carries the deviceID (``BO5EBO5E-F00D-F00D-FEED-<id>``),
the LOCATION the current address. Only a new speaker or a changed address triggers a
probe, which goes through the normal ``/info`` sync, so a forged packet can at most make
OCT ask an address whether it is a speaker.
"""

import asyncio
import logging
import re
import socket
from collections.abc import Awaitable, Callable
from urllib.parse import urlparse

logger = logging.getLogger(__name__)

SSDP_GROUP = "239.255.255.250"  # NOSONAR - UPnP SSDP multicast group
SSDP_PORT = 1900
_USN = re.compile(r"uuid:BO5EBO5E-F00D-F00D-FEED-([0-9A-Fa-f]{12})")
_MAX_TRACKED = 256  # speakers remembered; far above a household's count


def parse_notify(data: bytes) -> tuple[str, str] | None:
    """``(deviceID, address)`` of a speaker's ``ssdp:alive``, else ``None``."""
    text = data.decode("utf-8", errors="ignore")
    if not text.startswith("NOTIFY "):
        return None
    headers = {}
    for line in text.split("\r\n")[1:]:
        name, sep, value = line.partition(":")
        if sep:
            headers[name.strip().lower()] = value.strip()
    if headers.get("nts", "").lower() != "ssdp:alive":
        return None
    usn = _USN.search(headers.get("usn", ""))
    host = urlparse(headers.get("location", "")).hostname
    if not usn or not host:
        return None
    return usn.group(1).upper(), host


class SsdpNotifyListener:
    """Receives NOTIFY packets on UDP 1900 and probes new or moved speakers."""

    def __init__(
        self,
        known_ip: Callable[[str], Awaitable[str | None]],
        probe: Callable[[str], Awaitable[object]],
        interface: str = "",
        port: int = SSDP_PORT,
        bind_host: str = "",
    ) -> None:
        self._known_ip = known_ip
        self._probe = probe
        self._interface = interface
        self._port = port
        self._bind_host = bind_host
        self._handled: dict[str, str] = {}  # deviceID -> address already probed
        self._task: asyncio.Task | None = None
        self._sock: socket.socket | None = None

    async def handle(self, data: bytes) -> None:
        parsed = parse_notify(data)
        if parsed is None:
            return
        device_id, ip = parsed
        if self._handled.get(device_id) == ip or await self._known_ip(device_id) == ip:
            return
        logger.info("SSDP announcement: speaker %s at %s, probing", device_id, ip)
        try:
            await self._probe(ip)
        except Exception as exc:  # noqa: BLE001 - one bad probe must not stop listening
            logger.warning("Probe of announced speaker %s failed: %s", ip, exc)
            return  # not remembered: the next announcement tries again
        if len(self._handled) >= _MAX_TRACKED:
            self._handled.pop(next(iter(self._handled)))
        self._handled[device_id] = ip

    def open_socket(self) -> socket.socket | None:
        """Bind UDP 1900 and join the SSDP group; ``None`` (logged) if that fails."""
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
        try:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            sock.bind((self._bind_host, self._port))
            if self._port == SSDP_PORT:
                mreq = socket.inet_aton(SSDP_GROUP) + socket.inet_aton(
                    self._interface or "0.0.0.0"  # nosec B104 - any LAN interface
                )
                sock.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, mreq)
            sock.setblocking(False)
        except OSError as exc:
            sock.close()
            logger.warning(
                "SSDP NOTIFY listener not started (%s); speakers are still found by "
                "search and by their stored address",
                exc,
            )
            return None
        return sock

    def start(self) -> None:
        self._sock = self.open_socket()
        if self._sock is not None:
            self._task = asyncio.create_task(self._run(self._sock))
            logger.info("SSDP NOTIFY listener started on UDP %d", self._port)

    async def _run(self, sock: socket.socket) -> None:
        loop = asyncio.get_running_loop()
        while True:
            data = await loop.sock_recv(sock, 8192)
            await self.handle(data)

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)
        if self._sock:
            self._sock.close()
