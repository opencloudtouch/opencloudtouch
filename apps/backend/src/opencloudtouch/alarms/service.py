"""Alarm kept by OCT (Milestone 13): the SoundTouch 10 has none (pkg-11 section 9).

At the alarm time OCT presses the preset key, which wakes a speaker in standby and plays the
slot. A wake forces the firmware's turn-on volume (GAP-32), so the volume the speaker had in
standby is set again afterwards: an alarm never sets a volume of its own. With "raise volume
slowly" a speaker in standby gets volume 1 before the key and again after the wake, then OCT
raises it to its own volume. A volume changed by hand stops the raise. With a duration OCT starts
the sleep timer (``SleepTimerService``) once the alarm plays: it is persisted, fades out and
survives an OCT restart, and it presses POWER only if the speaker still plays. An alarm rings in
the time zone it was set in (a container usually runs in UTC), one without a zone in the OCT
server's local time; an alarm that fell due while OCT was down is not caught up.

One alarm can play on several speakers (data model O2): they ring at the same time, each on its
own preset of the slot, and each gets its own result. A speaker that is offline or fails does not
stop the others.
"""

import asyncio
import logging
from collections.abc import Awaitable, Callable, Iterable
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from opencloudtouch.alarms.models import Alarm, AlarmDeviceResult, AlarmIn, Result
from opencloudtouch.alarms.repository import AlarmRepository
from opencloudtouch.devices.adapter import get_device_client
from opencloudtouch.devices.services.wake_volume import restore_volume, standby_volume
from opencloudtouch.discovery import SOUNDTOUCH_HTTP_PORT

logger = logging.getLogger(__name__)

STEP_SECONDS = 5
RAISE_SECONDS = 60  # from volume 1 to the speaker's own volume
MAX_WAIT_SECONDS = 60  # re-plan at least every minute (clock or time-zone change)
START_POLLS = 30  # the speaker leaves STANDBY within a few seconds of the key


def next_run(alarm: Alarm, after: datetime) -> datetime | None:
    """The first alarm time strictly after *after*, None for no weekday match.

    *after* and the result are the server's local time; time and weekdays are the alarm's zone.
    """
    zone = ZoneInfo(alarm.time_zone) if alarm.time_zone else None
    start = after.astimezone(zone) if zone else after
    hour, minute = (int(p) for p in alarm.time.split(":"))
    for day in range(8):
        # fold=0: a time that happens twice when summer time ends rings the first time only
        at = (start + timedelta(days=day)).replace(
            hour=hour, minute=minute, second=0, microsecond=0, fold=0
        )
        if at.timestamp() > after.timestamp() and (
            not alarm.days or at.weekday() in alarm.days
        ):
            return datetime.fromtimestamp(at.timestamp())
    return None


def overall_result(results: list[Result]) -> str:
    """One word for a run on several speakers: played, partial, no_playback or failed."""
    if all(r == "played" for r in results):
        return "played"
    if "played" in results:
        return "partial"
    return "no_playback" if "no_playback" in results else "failed"


class AlarmService:
    def __init__(
        self,
        repo: AlarmRepository,
        device_repo,
        client_factory: Callable = get_device_client,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
        now: Callable[[], datetime] = datetime.now,
        sleep_timers=None,
        start_pair_preset: Callable[[str, str], Awaitable[bool]] | None = None,
    ) -> None:
        self._repo = repo
        self._devices = device_repo
        self._client_factory = client_factory
        self._sleep = sleep
        self._now = now
        self._sleep_timers = sleep_timers
        self._start_pair_preset = start_pair_preset
        self._changed = asyncio.Event()
        # An alarm saved at 07:00:30 for 07:00 must not ring at once: it counts from its save
        self._armed_from: dict[int, datetime] = {}
        self._task: asyncio.Task | None = None
        self._running: set[asyncio.Task] = set()

    # --- CRUD ---------------------------------------------------------------------------

    def _with_next_run(self, alarm: Alarm) -> Alarm:
        """For the browser: only OCT knows the server's clock and time zone."""
        at = next_run(alarm, self._now())
        zone = ZoneInfo(alarm.time_zone) if alarm.time_zone else None
        return alarm.model_copy(
            update={"next_run_at": at.astimezone(zone) if at else None}
        )

    async def list(self) -> list[Alarm]:
        return [self._with_next_run(a) for a in await self._repo.all()]

    async def _check_devices(self, device_ids: Iterable[str]) -> None:
        """Raises LookupError with the first speaker OCT does not know (offline is fine)."""
        for device_id in device_ids:
            if await self._devices.get_by_device_id(device_id) is None:
                raise LookupError(device_id)

    def _saved(self, alarm_id: int) -> None:
        self._armed_from[alarm_id] = self._now()
        self._changed.set()

    async def create(self, data: AlarmIn) -> Alarm:
        await self._check_devices(data.device_ids)
        alarm = await self._repo.add(data)
        self._saved(alarm.id)
        logger.info(
            "Alarm %d for %s at %s %s",
            alarm.id,
            ", ".join(alarm.device_ids),
            alarm.time,
            alarm.days,
        )
        return self._with_next_run(alarm)

    async def update(self, alarm_id: int, data: AlarmIn) -> Alarm | None:
        await self._check_devices(data.device_ids)
        if not await self._repo.update(alarm_id, data):
            return None
        self._saved(alarm_id)
        alarm = await self._repo.get(alarm_id)
        return self._with_next_run(alarm) if alarm else None

    async def delete(self, alarm_id: int) -> bool:
        deleted = await self._repo.delete(alarm_id)
        self._changed.set()
        return deleted

    # --- schedule -----------------------------------------------------------------------

    def start(self) -> None:
        self._task = asyncio.create_task(self._loop())

    async def stop(self) -> None:
        tasks = [t for t in (self._task, *self._running) if t]
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

    async def _loop(self) -> None:
        last = self._now()
        while True:
            alarms = [a for a in await self._repo.all() if a.enabled]
            waits = [
                (at - self._now()).total_seconds()
                for a in alarms
                if (at := next_run(a, max(last, self._armed_from.get(a.id, last))))
            ]
            self._changed.clear()
            try:
                await asyncio.wait_for(
                    self._changed.wait(),
                    timeout=max(0.0, min([MAX_WAIT_SECONDS, *waits])),
                )
            except TimeoutError:
                pass
            now = self._now()
            await self.tick(last, now)
            last = now

    async def tick(self, last: datetime, now: datetime) -> None:
        """Starts every enabled alarm whose time lies in (last, now]."""
        for alarm in await self._repo.all():
            at = next_run(alarm, max(last, self._armed_from.get(alarm.id, last)))
            if alarm.enabled and at is not None and at <= now:
                task = asyncio.create_task(self.fire(alarm))
                self._running.add(task)
                task.add_done_callback(self._running.discard)
        if self._running:
            await asyncio.sleep(0)  # let the alarms start before the next wait

    # --- ringing ------------------------------------------------------------------------

    async def fire(self, alarm: Alarm) -> None:
        started = self._now().astimezone()  # with offset: the browser may be elsewhere
        # A one-time alarm switches itself off at once, so a slow run cannot ring it twice
        await self._repo.record_run(alarm.id, started, None, enabled=bool(alarm.days))
        played = await asyncio.gather(
            *(self._ring_logged(alarm, device_id) for device_id in alarm.device_ids)
        )
        results = [
            AlarmDeviceResult(device_id=device_id, result=result)
            for device_id, result in zip(alarm.device_ids, played, strict=True)
        ]
        overall = overall_result(list(played))
        await self._repo.record_run(
            alarm.id, started, overall, enabled=bool(alarm.days), results=results
        )
        logger.info("Alarm %d: %s", alarm.id, overall)

    async def _ring_logged(self, alarm: Alarm, device_id: str) -> Result:
        """Rings one speaker; never raises, so one speaker cannot stop the others."""
        try:
            result = await self._ring(alarm, device_id)
        except Exception as exc:  # noqa: BLE001 - a failing alarm must not crash OCT
            logger.warning("Alarm %d on %s failed: %s", alarm.id, device_id, exc)
            result = "failed"
        logger.info("Alarm %d on %s: %s", alarm.id, device_id, result)
        return result

    async def _ring(self, alarm: Alarm, device_id: str) -> Result:
        device = await self._devices.get_by_device_id(device_id)
        if device is None:
            return "failed"
        client = await asyncio.to_thread(
            self._client_factory,
            f"http://{device.ip}:{SOUNDTOUCH_HTTP_PORT}",  # NOSONAR - speakers serve HTTP only
        )
        try:
            own = await standby_volume(client)  # None: the speaker is on already
            if own is not None and alarm.raise_volume:
                await client.set_volume(1)  # kept in standby; the wake forces 10 later
            key = f"PRESET_{alarm.preset}"
            # A stereo pair whose other speaker is the master would play that one's preset
            if not (
                self._start_pair_preset
                and await self._start_pair_preset(device_id, key)
            ):
                await client.press_key(key)
            if own is not None:
                await restore_volume(client, 1 if alarm.raise_volume else own)
            source = "STANDBY"
            for _ in range(START_POLLS):
                source = (await client.get_now_playing()).source
                if source != "STANDBY":
                    break
                await self._sleep(0.5)
            if source in ("STANDBY", "INVALID_SOURCE"):
                return "no_playback"
            if own is not None and alarm.raise_volume:
                await self._raise_volume(client, alarm, own)
            await self._start_sleep_timer(alarm, device_id)
            return "played"
        finally:
            await client.close()

    async def _raise_volume(self, client, alarm: Alarm, target: int) -> None:
        if target <= 1:
            return
        steps = max(1, RAISE_SECONDS // STEP_SECONDS)
        level = 1
        for step in range(1, steps + 1):
            if (await client.get_volume()).actual != level:
                logger.info("Alarm %d: volume changed by hand, raise stopped", alarm.id)
                return
            level = 1 + round((target - 1) * step / steps)
            await client.set_volume(level)
            if step < steps:
                await self._sleep(STEP_SECONDS)

    async def _start_sleep_timer(self, alarm: Alarm, device_id: str) -> None:
        """Ends the alarm after its duration with the persisted sleep timer; never raises."""
        if alarm.duration is None or self._sleep_timers is None:
            return
        try:
            await self._sleep_timers.start(device_id, alarm.duration)
        except Exception as exc:  # noqa: BLE001 - only the alarm's end is lost
            logger.warning(
                "Alarm %d on %s: sleep timer for the duration not started: %s",
                alarm.id,
                device_id,
                exc,
            )
