"""Hardware check: a browser that falls behind gets its event stream ended and resyncs.

Talks to a running test OCT only; the speaker is only read (each POST
/api/presets/{id}/sync GETs the speaker's presets and publishes one SSE `presets` event).
Never in CI. Environment: OCT_URL (e.g. http://127.0.0.1:7778), OCT_HW_DEVICE_ID.

A client with a tiny receive buffer stops reading while SYNCS events are produced. Expected:
its stream is ended by the server, the events it got have increasing ids without gaps, and a
new connection gets a snapshot whose last_event_id is larger than before.
Exit code 0 only when all of that holds.
"""

from __future__ import annotations

import json
import os
import socket
import sys
import time
import urllib.parse
import urllib.request

SYNCS = int(os.environ.get("OCT_HW_SYNCS", "400"))


def endpoint() -> tuple[str, int, str]:
    url = os.environ.get("OCT_URL", "")
    device = os.environ.get("OCT_HW_DEVICE_ID", "")
    if not url or not device:
        raise SystemExit("needs OCT_URL and OCT_HW_DEVICE_ID")
    parts = urllib.parse.urlsplit(url)
    return parts.hostname or "", parts.port or 80, device


def open_stream(host: str, port: int, rcvbuf: int | None = None) -> socket.socket:
    s = socket.socket()
    if rcvbuf:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, rcvbuf)
    s.connect((host, port))
    s.sendall(b"GET /api/events/device-stream HTTP/1.1\r\nHost: oct\r\n\r\n")
    return s


def read_until(s: socket.socket, marker: bytes, limit: float = 10.0) -> bytes:
    s.settimeout(limit)
    data = b""
    while marker not in data:
        chunk = s.recv(65536)
        if not chunk:
            break
        data += chunk
    return data


def snapshot_marker(data: bytes) -> dict:
    block = data.decode("utf-8", "replace").split("event: snapshot", 1)[1]
    return json.loads(block.split("data: ", 1)[1].split("\n", 1)[0])


def main() -> int:
    host, port, device = endpoint()
    slow = open_stream(host, port, rcvbuf=1024)
    before = snapshot_marker(read_until(slow, b"event: snapshot"))
    print("slow client snapshot:", before)

    started = time.time()
    for _ in range(SYNCS):  # the slow client reads nothing meanwhile
        request = urllib.request.Request(
            f"http://{host}:{port}/api/presets/{urllib.parse.quote(device)}/sync",
            method="POST",
        )
        # always http://<host>:<port> built above, never a file: or custom scheme
        urllib.request.urlopen(request, timeout=15).read()  # nosec B310
    print(f"{SYNCS} syncs in {time.time() - started:.1f}s")

    slow.settimeout(30)
    rest = b""
    try:
        while not rest.endswith(b"0\r\n\r\n"):
            chunk = slow.recv(65536)
            if not chunk:
                break
            rest += chunk
    except socket.timeout:
        print("drain timed out: the stream is still open")
    slow.close()
    ids = [
        int(line[4:])
        for line in rest.decode("utf-8", "replace").splitlines()
        if line.startswith("id: ")
    ]
    ended = rest.endswith(b"0\r\n\r\n")
    contiguous = ids == list(range(ids[0], ids[0] + len(ids))) if ids else False
    print(f"slow client got {len(ids)} events, ids contiguous: {contiguous}")
    print("stream ended:", ended)

    fresh = open_stream(host, port)
    after = snapshot_marker(read_until(fresh, b"event: snapshot"))
    fresh.close()
    resynced = after["last_event_id"] > before["last_event_id"]
    print("reconnect snapshot:", after)
    print("resync ok:", resynced)
    return 0 if ended and contiguous and resynced else 1


if __name__ == "__main__":
    sys.exit(main())
