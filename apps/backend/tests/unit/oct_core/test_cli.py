"""Firmware CLI reboot: sends ``sys reboot`` to a local stand-in CLIServer."""

import asyncio

import pytest

from opencloudtouch.oct_core.cli import sys_reboot


@pytest.mark.asyncio
async def test_sys_reboot_sends_the_firmware_command():
    received: list[bytes] = []

    async def handle(reader, writer):
        received.append(await reader.readline())
        writer.write(b"rebooting\r\n")
        await writer.drain()
        writer.close()

    server = await asyncio.start_server(handle, "127.0.0.1", 0)
    port = server.sockets[0].getsockname()[1]
    async with server:
        await sys_reboot("127.0.0.1", port=port)

    assert received == [b"sys reboot\r\n"]


@pytest.mark.asyncio
async def test_sys_reboot_raises_when_cli_unreachable():
    server = await asyncio.start_server(lambda r, w: None, "127.0.0.1", 0)
    port = server.sockets[0].getsockname()[1]
    server.close()
    await server.wait_closed()

    with pytest.raises(OSError):
        await sys_reboot("127.0.0.1", port=port, timeout=2.0)
