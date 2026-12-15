"""Keep the user's volume when OCT starts playback on a speaker in standby (GAP-32).

A select from standby makes the firmware force its turn-on volume (``thresholdLow``, 10 on a
SoundTouch 10) before audio starts; that cannot be prevented from the controller side. A
well-behaved client sets the volume the speaker had in standby again right afterwards.
"""

from __future__ import annotations

import asyncio
import logging

from opencloudtouch.devices.client import DeviceClient

logger = logging.getLogger(__name__)

# Keys that start playback and so wake a speaker in standby
WAKE_KEYS = frozenset(f"PRESET_{n}" for n in range(1, 7))
_POLL_SECONDS = 0.25
_POLLS = (
    12  # the firmware applies its turn-on volume within about a second (bounded: 3 s)
)


async def standby_volume(client: DeviceClient) -> int | None:
    """The speaker's volume if it is in standby, else None (also when it cannot be read)."""
    try:
        if (await client.get_now_playing()).source != "STANDBY":
            return None
        return (await client.get_volume()).actual
    except Exception as exc:
        logger.debug("Volume before the start not read: %s", exc)
        return None


async def restore_volume(client: DeviceClient, level: int) -> None:
    """Set *level* again once the firmware moved the volume away from it; never raises."""
    try:
        for _ in range(_POLLS):
            if (await client.get_volume()).actual != level:
                await client.set_volume(level)
                logger.info("Volume set back to %d after a start from standby", level)
                return
            await asyncio.sleep(_POLL_SECONDS)
    except Exception as exc:
        logger.warning("Volume after a start from standby not restored: %s", exc)
