"""Wake timer kept by OCT: switches a speaker on once, in X hours or at a time of day.

Recurring wake-ups are alarms (``opencloudtouch.alarms``). At the time OCT presses POWER only
if the speaker is in standby (POWER is a toggle) and sets the standby volume again after the
firmware's turn-on volume (GAP-32). With a store, running timers survive an OCT restart:
``restore`` re-arms them, and a timer whose time passed while OCT was down is dropped without
a late wake.
"""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from opencloudtouch.core.exceptions import DomainValidationError
from opencloudtouch.devices.adapter import get_device_client
from opencloudtouch.devices.services.wake_volume import restore_volume, standby_volume
from opencloudtouch.discovery import SOUNDTOUCH_HTTP_PORT

logger = logging.getLogger(__name__)

MIN_SECONDS, MAX_SECONDS = 60, 86400


@dataclass
class WakeTimer:
    device_id: str
    wakes_at: datetime


class WakeTimerService:
    def __init__(
        self,
        device_repo,
        client_factory: Callable = get_device_client,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
        store=None,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
    ) -> None:
        self._device_repo = device_repo
        self._client_factory = client_factory
        self._sleep = sleep
        self._store = store
        self._now = now
        self._timers: dict[str, WakeTimer] = {}
        self._tasks: dict[str, asyncio.Task] = {}

    async def start(self, device_id: str, seconds: int) -> WakeTimer:
        if not MIN_SECONDS <= seconds <= MAX_SECONDS:
            raise DomainValidationError(
                f"Seconds must be {MIN_SECONDS}-{MAX_SECONDS}, got {seconds}",
                field="seconds",
            )
        if await self._device_repo.get_by_device_id(device_id) is None:
            raise LookupError(device_id)
        await self.cancel(device_id)
        timer = WakeTimer(device_id, self._now() + timedelta(seconds=seconds))
        if self._store is not None:
            await self._store.save(device_id, timer.wakes_at)
        self._arm(timer, seconds)
        logger.info("Wake timer for %s in %d s", device_id, seconds)
        return timer

    async def restore(self) -> None:
        """Re-arms the stored timers after an OCT restart; drops those that passed."""
        if self._store is None:
            return
        for device_id, wakes_at in await self._store.all():
            left = (wakes_at - self._now()).total_seconds()
            if left <= 0:
                logger.info(
                    "Wake timer for %s passed while OCT was down: dropped", device_id
                )
                await self._store.delete(device_id)
                continue
            self._arm(WakeTimer(device_id, wakes_at), left)

    def _arm(self, timer: WakeTimer, seconds: float) -> None:
        self._timers[timer.device_id] = timer
        self._tasks[timer.device_id] = asyncio.create_task(self._run(timer, seconds))

    def get(self, device_id: str) -> WakeTimer | None:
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
        return True

    async def stop(self) -> None:
        """OCT shuts down: the stored timers stay for ``restore``."""
        while self._tasks:  # _stop_task removes the entry, so this ends
            await self._stop_task(next(iter(self._tasks)))

    async def _run(self, timer: WakeTimer, seconds: float) -> None:
        try:
            await self._sleep(max(0, seconds))
            await self._wake(timer.device_id)
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001 - a failing timer must not crash OCT
            logger.warning("Wake timer for %s failed: %s", timer.device_id, exc)
        finally:
            if self._timers.get(timer.device_id) is timer:
                self._timers.pop(timer.device_id, None)
                self._tasks.pop(timer.device_id, None)
                if self._store is not None:
                    await self._store.delete(timer.device_id)

    async def _wake(self, device_id: str) -> None:
        device = await self._device_repo.get_by_device_id(device_id)
        if device is None:
            return
        client = await asyncio.to_thread(
            self._client_factory, f"http://{device.ip}:{SOUNDTOUCH_HTTP_PORT}"
        )
        try:
            level = await standby_volume(client)
            if level is None:
                logger.info("Wake timer for %s: already on, nothing to do", device_id)
                return
            await client.press_key("POWER")
            await restore_volume(client, level)
        finally:
            await client.close()
