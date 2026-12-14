"""The speaker finds its token headers case-sensitively: check the wire bytes."""

import asyncio
import socket
from unittest.mock import AsyncMock

import pytest
import uvicorn

from opencloudtouch.core.dependencies import get_marge_service
from opencloudtouch.main import app
from opencloudtouch.marge.service import MargeService


def _raw_get(port: int, path: str) -> bytes:
    with socket.create_connection(("127.0.0.1", port), timeout=5) as sock:
        sock.sendall(
            f"GET {path} HTTP/1.1\r\n".encode()
            + b"Host: x\r\nConnection: close\r\n\r\n"
        )
        data = b""
        while chunk := sock.recv(4096):
            data += chunk
    return data


@pytest.mark.parametrize(
    ("path", "header"),
    [
        ("/streaming/account/acc/full", b"Refresh: tok-1"),
        ("/streaming/device/AABB/streaming_token", b"Authorization: opencloudtouch"),
    ],
)
async def test_token_header_keeps_its_casing_on_the_wire(path, header):
    marge = AsyncMock(spec=MargeService)
    marge.resolve_caller = AsyncMock(return_value=("AABB", "tok-1"))
    marge.device_name = AsyncMock(return_value=None)
    marge.get_full_account = AsyncMock(return_value=([], []))
    marge.list_sources = AsyncMock(return_value=[])
    app.dependency_overrides[get_marge_service] = lambda: marge
    config = uvicorn.Config(app, host="127.0.0.1", port=0, http="h11")
    config.lifespan = "off"
    server = uvicorn.Server(config)
    task = asyncio.create_task(server.serve())
    try:
        while not server.started:
            await asyncio.sleep(0.01)
        port = server.servers[0].sockets[0].getsockname()[1]
        raw = await asyncio.to_thread(_raw_get, port, path)
    finally:
        server.should_exit = True
        await task
        app.dependency_overrides.pop(get_marge_service, None)

    assert b"\r\n" + header + b"\r\n" in raw
