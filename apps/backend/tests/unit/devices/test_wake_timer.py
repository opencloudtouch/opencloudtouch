"""Wake timer kept by OCT: switches a speaker on once, at a time the user picked.

POWER on a speaker in standby wakes it (pkg-11, verified 2026-12-01); the wake forces the
firmware's turn-on volume about a second later (GAP-32), so the standby volume is set again.
"""

import asyncio
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest

from opencloudtouch.core.exceptions import DomainValidationError
from opencloudtouch.devices.services.wake_timer import WakeTimerService
from opencloudtouch.devices.wake_timer_repository import WakeTimerRepository


class FakeSpeaker:
    def __init__(self, source="STANDBY", volume=17):
        self.source, self.volume, self.keys, self.volumes = source, volume, [], []

    async def get_now_playing(self):
        return SimpleNamespace(source=self.source)

    async def get_volume(self):
        return SimpleNamespace(actual=self.volume)

    async def set_volume(self, level):
        self.volume = level
        self.volumes.append(level)

    async def press_key(self, key, state="both"):
        self.keys.append(key)
        if key == "POWER":
            self.source = "PLAYING"
            self.volume = 10  # the firmware's turn-on volume (GAP-32)

    async def close(self):
        pass


async def _instant(_seconds):
    await asyncio.sleep(0)


@pytest.fixture
async def make(tmp_path):
    created = []

    async def factory(speaker=None, store=True, sleep=_instant, now=None):
        speaker = speaker or FakeSpeaker()
        repo = None
        if store:
            repo = WakeTimerRepository(tmp_path / "oct.db")
            await repo.initialize()

        class Devices:
            async def get_by_device_id(self, device_id):
                return (
                    SimpleNamespace(device_id="A", ip="10.0.0.1")
                    if device_id == "A"
                    else None
                )

        kwargs = {"now": now} if now else {}
        svc = WakeTimerService(
            Devices(),
            client_factory=lambda url: speaker,
            sleep=sleep,
            store=repo,
            **kwargs,
        )
        created.append((svc, repo))
        return svc, speaker, repo

    yield factory
    for svc, repo in created:
        await svc.stop()
        if repo:
            await repo.close()


async def _finish(service, device_id="A"):
    await service._tasks[device_id]


async def test_a_speaker_in_standby_is_switched_on_and_keeps_its_volume(make):
    service, speaker, _ = await make()
    timer = await service.start("A", 3600)
    assert timer.wakes_at > datetime.now(UTC) + timedelta(minutes=59)
    await _finish(service)
    assert speaker.keys == ["POWER"]
    assert speaker.volume == 17
    assert speaker.volumes == [17]
    assert service.get("A") is None


async def test_a_speaker_that_is_on_already_gets_no_power_key(make):
    service, speaker, _ = await make(FakeSpeaker(source="LOCAL_INTERNET_RADIO"))
    await service.start("A", 60)
    await _finish(service)
    assert speaker.keys == []  # POWER is a toggle: it would switch the speaker off


@pytest.mark.parametrize("seconds", [0, 59, 86401])
async def test_the_time_must_be_between_a_minute_and_a_day(make, seconds):
    service, _, _ = await make()
    with pytest.raises(DomainValidationError):
        await service.start("A", seconds)


async def test_an_unknown_speaker_is_refused(make):
    service, _, _ = await make()
    with pytest.raises(LookupError):
        await service.start("nope", 60)


async def test_a_new_timer_replaces_the_old_one(make):
    release = asyncio.Event()

    async def wait(_seconds):
        await release.wait()

    service, speaker, _ = await make(sleep=wait)
    await service.start("A", 3600)
    second = await service.start("A", 7200)
    assert service.get("A") is second
    release.set()
    await _finish(service)
    assert speaker.keys == ["POWER"]  # once, not twice


async def test_cancel_removes_the_timer_and_it_never_fires(make):
    async def forever(_seconds):
        await asyncio.Event().wait()

    service, speaker, repo = await make(sleep=forever)
    await service.start("A", 60)
    assert await service.cancel("A") is True
    assert service.get("A") is None
    assert await repo.all() == []
    assert await service.cancel("A") is False
    assert speaker.keys == []


async def test_a_stored_timer_is_armed_again_after_a_restart(make):
    async def forever(_seconds):
        await asyncio.Event().wait()

    first, _, repo = await make(sleep=forever)
    await first.start("A", 600)
    await first.stop()  # OCT shuts down: the row stays
    assert len(await repo.all()) == 1

    speaker = FakeSpeaker()
    second = WakeTimerService(
        first._device_repo,
        client_factory=lambda url: speaker,
        sleep=_instant,
        store=repo,
    )
    await second.restore()
    assert second.get("A") is not None
    await _finish(second)
    assert speaker.keys == ["POWER"]


async def test_a_time_missed_while_oct_was_down_is_dropped_without_a_late_wake(make):
    service, speaker, repo = await make()
    await repo.save("A", datetime.now(UTC) - timedelta(minutes=5))
    await service.restore()
    assert service.get("A") is None
    assert await repo.all() == []
    assert speaker.keys == []


async def test_a_failing_speaker_does_not_crash_the_timer(make):
    speaker = FakeSpeaker()

    async def broken(key, state="both"):
        raise OSError("unreachable")

    speaker.press_key = broken
    service, _, repo = await make(speaker)
    await service.start("A", 60)
    await _finish(service)
    assert service.get("A") is None
    assert await repo.all() == []
