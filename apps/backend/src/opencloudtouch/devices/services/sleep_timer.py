"""Sleep timer kept by OCT: the SoundTouch 10 has none (pkg-11 section 9).

At expiry the speaker (and the members of its zone) fade out over the last minute, go into
standby and get their volume back. POWER is a toggle, so it is sent only to a speaker that
is not in standby already. With a store, running timers survive an OCT restart: ``restore``
re-arms them, and a timer that ended while OCT was down is dropped without a late standby.
"""

import asyncio
import logging
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime

from opencloudtouch.core.exceptions import DomainValidationError
from opencloudtouch.devices.adapter import get_device_client
from opencloudtouch.devices.client import DeviceClient
from opencloudtouch.discovery import SOUNDTOUCH_HTTP_PORT

logger = logging.getLogger(__name__)

MIN_MINUTES, MAX_MINUTES = 1, 240
FADE_SECONDS = 60
STEP_SECONDS = 5


@dataclass
class SleepTimer:
    device_id: str
    ends_at: datetime
    devices: list[str] = field(
        default_factory=list
    )  # the speaker, then its zone members
    fading: bool = False


class SleepTimerService:
    def __init__(
        self,
        device_repo,
        client_factory: Callable = get_device_client,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
        store=None,
    ) -> None:
        self._device_repo = device_repo
        self._store = store
        self._client_factory = client_factory
        self._sleep = sleep
        self._timers: dict[str, SleepTimer] = {}
        self._tasks: dict[str, asyncio.Task] = {}

    async def _client(self, ip: str):
        return await asyncio.to_thread(
            self._client_factory, f"http://{ip}:{SOUNDTOUCH_HTTP_PORT}"
        )

    async def _targets(self, device_id: str) -> list[tuple[str, str]]:
        """``(device_id, ip)`` of the speaker and, for a zone master, its members."""
        device = await self._device_repo.get_by_device_id(device_id)
        if device is None:
            raise LookupError(device_id)
        client = await self._client(device.ip)
        try:
            zone = await client.get_zone_status()
        finally:
            await client.close()
        if zone is not None and zone.master_id != device_id:
            raise DomainValidationError(
                "This speaker is part of a zone: set the timer on the zone master",
                field="device_id",
            )
        targets = [(device_id, device.ip)]
        if zone is not None:
            targets += [
                (m.device_id, m.ip_address)
                for m in zone.members
                if m.device_id != device_id
            ]
        return targets

    async def start(self, device_id: str, minutes: int) -> SleepTimer:
        if not MIN_MINUTES <= minutes <= MAX_MINUTES:
            raise DomainValidationError(
                f"Minutes must be {MIN_MINUTES}-{MAX_MINUTES}, got {minutes}",
                field="minutes",
            )
        targets = await self._targets(device_id)
        await self.cancel(device_id)
        timer = SleepTimer(
            device_id=device_id,
            ends_at=datetime.fromtimestamp(time.time() + minutes * 60, UTC),
            devices=[d for d, _ in targets],
        )
        if self._store is not None:
            await self._store.save(device_id, timer.ends_at, timer.devices)
        self._arm(timer, minutes * 60)
        logger.info(
            "Sleep timer for %s: %d min (%s)", device_id, minutes, timer.devices
        )
        return timer

    async def restore(self) -> None:
        """Re-arms the stored timers after an OCT restart; drops those that ended meanwhile."""
        if self._store is None:
            return
        for device_id, ends_at, devices in await self._store.all():
            left = (ends_at - datetime.now(UTC)).total_seconds()
            if left <= 0:
                logger.info(
                    "Sleep timer for %s ended while OCT was down: dropped", device_id
                )
                await self._store.delete(device_id)
                continue
            self._arm(
                SleepTimer(device_id=device_id, ends_at=ends_at, devices=devices), left
            )
            logger.info("Sleep timer for %s restored: %d s left", device_id, left)

    def _arm(self, timer: SleepTimer, seconds: float) -> None:
        self._timers[timer.device_id] = timer
        self._tasks[timer.device_id] = asyncio.create_task(self._run(timer, seconds))

    def get(self, device_id: str) -> SleepTimer | None:
        return self._timers.get(device_id)

    async def cancel(self, device_id: str) -> bool:
        if self._store is not None:
            await self._store.delete(device_id)
        return await self._stop_task(device_id)

    async def _stop_task(self, device_id: str) -> bool:
        task = self._tasks.pop(device_id, None)
        self._timers.pop(device_id, None)
        if task is None:
            return False
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        logger.info("Sleep timer for %s cancelled", device_id)
        return True

    async def stop(self) -> None:
        """OCT shuts down: the stored timers stay for ``restore``."""
        while self._tasks:  # _stop_task removes the entry, so this ends
            await self._stop_task(next(iter(self._tasks)))

    async def _run(self, timer: SleepTimer, seconds: float) -> None:
        try:
            await self._sleep(max(0, seconds - FADE_SECONDS))
            timer.fading = True
            # The zone as it is now: members may have joined or left since the start
            targets = await self._targets(timer.device_id)
            await self._fade_and_standby(targets)
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001 - a failing timer must not crash OCT
            logger.warning("Sleep timer for %s failed: %s", timer.device_id, exc)
        finally:
            if self._timers.get(timer.device_id) is timer:
                self._timers.pop(timer.device_id, None)
                self._tasks.pop(timer.device_id, None)
                if self._store is not None:
                    await self._store.delete(timer.device_id)

    @staticmethod
    async def _fade_step(
        clients: dict[str, DeviceClient],
        start: dict[str, int],
        fading: dict[str, int],
        steps_left: int,
        steps: int,
    ) -> None:
        """Set each fading speaker to the share of its start volume that is left."""
        for device_id, client in clients.items():
            if device_id not in fading:  # changed by hand earlier
                continue
            if (await client.get_volume()).actual != fading[device_id]:
                logger.info(
                    "Sleep timer: volume of %s changed by hand, fade stopped",
                    device_id,
                )
                del fading[device_id]
                continue
            level = round(start[device_id] * steps_left / steps)
            await client.set_volume(level)
            fading[device_id] = level

    async def _fade_and_standby(self, targets: list[tuple[str, str]]) -> None:
        clients = {device_id: await self._client(ip) for device_id, ip in targets}
        start: dict[str, int] = {}
        try:
            for device_id, client in clients.items():
                start[device_id] = (await client.get_volume()).actual
            fading = dict(start)  # device -> volume OCT last set
            steps = FADE_SECONDS // STEP_SECONDS
            for step in range(1, steps + 1):
                await self._fade_step(clients, start, fading, steps - step, steps)
                await self._sleep(STEP_SECONDS)
            for device_id, client in clients.items():  # zone master first
                if (await client.get_now_playing()).source != "STANDBY":
                    await client.press_key("POWER")
        finally:
            # Also on cancel: the next start from standby keeps this volume (GAP-32)
            for device_id, level in start.items():
                try:
                    await clients[device_id].set_volume(level)
                except Exception as exc:  # noqa: BLE001 - restore the others
                    logger.warning(
                        "Sleep timer: volume of %s not restored: %s", device_id, exc
                    )
            for client in clients.values():
                await client.close()
