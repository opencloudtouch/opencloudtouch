"""Firmware CLI transport (BoseApp CLIServer, TCP 17000 on every interface)."""

import asyncio

CLI_PORT = 17000


async def sys_reboot(ip: str, port: int = CLI_PORT, timeout: float = 5.0) -> None:
    """Reboot through the firmware's own ``sys reboot`` (GAP-03), never a raw ``reboot``.

    Raises ``OSError`` or ``asyncio.TimeoutError`` when the CLI cannot be reached.
    """
    reader, writer = await asyncio.wait_for(
        asyncio.open_connection(ip, port), timeout=timeout
    )
    try:
        writer.write(b"sys reboot\r\n")
        await writer.drain()
        # Give the CLI a moment to read the line before the socket closes.
        try:
            await asyncio.wait_for(reader.read(256), timeout=1.0)
        except (asyncio.TimeoutError, OSError):
            pass
    finally:
        writer.close()
        try:
            await writer.wait_closed()
        except OSError:
            pass  # the speaker may drop the connection while going down
