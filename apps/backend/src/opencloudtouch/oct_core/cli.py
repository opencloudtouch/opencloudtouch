"""Firmware CLI transport (BoseApp CLIServer, TCP 17000 on every interface)."""

import asyncio

CLI_PORT = 17000
_CONNECT_TIMEOUT = 5.0


async def sys_reboot(ip: str, port: int = CLI_PORT) -> None:
    """Reboot through the firmware's own ``sys reboot`` (GAP-03), never a raw ``reboot``.

    Raises ``OSError`` or ``asyncio.TimeoutError`` when the CLI cannot be reached.
    """
    async with asyncio.timeout(_CONNECT_TIMEOUT):
        reader, writer = await asyncio.open_connection(ip, port)
    try:
        writer.write(b"sys reboot\r\n")
        await writer.drain()
        # Give the CLI a moment to read the line before the socket closes.
        try:
            await asyncio.wait_for(reader.read(256), timeout=1.0)
        except OSError:  # includes TimeoutError
            pass
    finally:
        writer.close()
        try:
            await writer.wait_closed()
        except OSError:
            pass  # the speaker may drop the connection while going down
