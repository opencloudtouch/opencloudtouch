"""Sleep timer kept by OCT (Milestone 11; the SoundTouch 10 has none, pkg-11 section 9).

Hardware baseline 2026-12-07: POWER on a zone master put master and member into standby and
dissolved the zone; POWER on a speaker in standby wakes it (pkg-11, verified 2026-12-01); a
volume set in standby is kept.
"""

import asyncio
from types import SimpleNamespace

import pytest

from opencloudtouch.core.exceptions import DomainValidationError
from opencloudtouch.devices.services.sleep_timer import SleepTimerService
from opencloudtouch.zones.models import ZoneMemberInfo, ZoneStatus


class FakeSpeaker:
    def __init__(self, source="LOCAL_INTERNET_RADIO", volume=20):
        self.source, self.volume, self.keys, self.volumes = source, volume, [], []
        self.zone: ZoneStatus | None = None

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
            self.source = "PLAYING" if self.source == "STANDBY" else "STANDBY"

    async def get_zone_status(self):
        return self.zone

    async def close(self):
        pass


def _service(speakers):
    devices = {
        "A": SimpleNamespace(device_id="A", ip="10.0.0.1"),
        "B": SimpleNamespace(device_id="B", ip="10.0.0.2"),
    }

    class Repo:
        async def get_by_device_id(self, device_id):
            return devices.get(device_id)

    by_ip = {"10.0.0.1": speakers["A"], "10.0.0.2": speakers.get("B")}
    service = SleepTimerService(
        Repo(),
        client_factory=lambda url: by_ip[url.split("//")[1].split(":")[0]],
        sleep=_instant,
    )
    return service


async def _instant(_seconds):
    await asyncio.sleep(0)


async def _finish(service, device_id):
    task = service._tasks[device_id]
    await task


@pytest.mark.asyncio
async def test_timer_fades_puts_into_standby_and_restores_the_volume():
    a = FakeSpeaker(volume=24)
    service = _service({"A": a})

    timer = await service.start("A", 2)
    assert timer.devices == ["A"]
    assert timer.ends_at is not None
    await _finish(service, "A")

    assert a.source == "STANDBY"
    assert a.keys == ["POWER"]
    assert a.volumes[0] < 24
    assert min(a.volumes) <= 2  # faded down step by step
    assert a.volumes == sorted(a.volumes[:-1], reverse=True) + [24]  # then set back
    assert service.get("A") is None


@pytest.mark.asyncio
async def test_a_speaker_already_in_standby_is_not_woken():
    a = FakeSpeaker(source="STANDBY", volume=10)
    service = _service({"A": a})

    await service.start("A", 1)
    await _finish(service, "A")

    assert a.keys == []
    assert a.source == "STANDBY"


@pytest.mark.asyncio
async def test_a_user_volume_change_stops_the_fade_but_not_the_standby():
    a = FakeSpeaker(volume=30)
    original = a.set_volume
    calls = 0

    async def set_volume(level):
        nonlocal calls
        await original(level)
        calls += 1
        if calls == 2:
            a.volume = 50  # someone turns it up during the fade

    a.set_volume = set_volume
    service = _service({"A": a})

    await service.start("A", 1)
    await _finish(service, "A")

    assert a.keys == ["POWER"]
    assert a.volumes[-1] == 30
    assert len(a.volumes) == 3  # two fade steps, then restore


@pytest.mark.asyncio
async def test_zone_master_timer_covers_the_members():
    a, b = FakeSpeaker(volume=20), FakeSpeaker(volume=12)
    zone = ZoneStatus(
        master_id="A",
        master_ip="10.0.0.1",
        is_master=True,
        members=[
            ZoneMemberInfo(device_id="A", ip_address="10.0.0.1", role="master"),
            ZoneMemberInfo(device_id="B", ip_address="10.0.0.2", role="slave"),
        ],
    )
    a.zone = zone
    service = _service({"A": a, "B": b})
    original_power = a.press_key

    async def master_power(key, state="both"):
        await original_power(key, state)
        b.source = "STANDBY"  # the firmware takes the zone along (hardware baseline)

    a.press_key = master_power

    timer = await service.start("A", 1)
    assert timer.devices == ["A", "B"]
    await _finish(service, "A")

    assert a.source == b.source == "STANDBY"
    assert b.keys == []  # not toggled back on
    assert (a.volumes[-1], b.volumes[-1]) == (20, 12)
    assert min(b.volumes) < 12


@pytest.mark.asyncio
async def test_a_zone_member_cannot_hold_a_timer():
    a, b = FakeSpeaker(), FakeSpeaker()
    b.zone = ZoneStatus(
        master_id="A", master_ip="10.0.0.1", is_master=False, members=[]
    )
    service = _service({"A": a, "B": b})

    with pytest.raises(DomainValidationError):
        await service.start("B", 10)


@pytest.mark.asyncio
@pytest.mark.parametrize("minutes", [0, 241])
async def test_minutes_out_of_range_are_refused(minutes):
    service = _service({"A": FakeSpeaker()})
    with pytest.raises(DomainValidationError):
        await service.start("A", minutes)


@pytest.mark.asyncio
async def test_cancel_during_the_fade_restores_the_volume():
    a = FakeSpeaker(volume=40)
    gate = asyncio.Event()
    seen = 0

    async def sleep(seconds):
        nonlocal seen
        seen += 1
        if seen == 3:  # inside the fade
            await gate.wait()
        await asyncio.sleep(0)

    service = _service({"A": a})
    service._sleep = sleep
    await service.start("A", 1)
    for _ in range(20):
        await asyncio.sleep(0)
    assert await service.cancel("A") is True

    assert a.volume == 40
    assert a.keys == []
    assert service.get("A") is None


@pytest.mark.asyncio
async def test_a_new_timer_replaces_the_old_one():
    a = FakeSpeaker()
    service = _service({"A": a})
    first = await service.start("A", 30)
    second = await service.start("A", 5)
    assert service.get("A") is second
    assert first is not second


# Milestone 13, task 80: a timer survives an OCT restart.


@pytest.fixture
async def store(tmp_path):
    from opencloudtouch.devices.sleep_timer_repository import SleepTimerRepository

    repo = SleepTimerRepository(tmp_path / "oct.db")
    await repo.initialize()
    yield repo
    await repo.close()


@pytest.mark.asyncio
async def test_a_started_timer_is_stored_and_removed_when_it_ran(store):
    a = FakeSpeaker()
    service = _service({"A": a})
    service._store = store
    timer = await service.start("A", 2)
    task = service._tasks["A"]

    assert await store.all() == [("A", timer.ends_at, ["A"])]
    await task
    assert await store.all() == []


@pytest.mark.asyncio
async def test_a_cancelled_timer_is_removed_from_the_store(store):
    service = _service({"A": FakeSpeaker()})
    service._store = store
    await service.start("A", 30)
    await service.cancel("A")
    assert await store.all() == []


@pytest.mark.asyncio
async def test_restore_rearms_a_running_timer_and_drops_an_ended_one(store):
    from datetime import UTC, datetime, timedelta

    a, b = FakeSpeaker(), FakeSpeaker()
    now = datetime.now(UTC)
    await store.save("A", now + timedelta(minutes=10), ["A"])
    await store.save("B", now - timedelta(minutes=1), ["B"])
    sleeps = []

    async def sleep(seconds):
        sleeps.append(seconds)
        await asyncio.Event().wait()  # stays armed

    service = _service({"A": a, "B": b})
    service._store, service._sleep = store, sleep
    await service.restore()
    await asyncio.sleep(0)

    restored = service.get("A")
    assert restored is not None
    assert restored.ends_at == now + timedelta(minutes=10)
    assert 530 < sleeps[0] <= 540  # 10 min left minus the 60 s fade
    # Ended while OCT was down: no late standby, gone from the store
    assert service.get("B") is None
    assert b.keys == []
    assert [row[0] for row in await store.all()] == ["A"]
    await service.stop()
    assert [row[0] for row in await store.all()] == [
        "A"
    ]  # a shutdown keeps it for the restart


@pytest.mark.asyncio
async def test_a_hand_change_on_one_zone_member_keeps_fading_the_other():
    a, b = FakeSpeaker(volume=20), FakeSpeaker(volume=20)
    a.zone = ZoneStatus(
        master_id="A",
        master_ip="10.0.0.1",
        is_master=True,
        members=[
            ZoneMemberInfo(device_id="A", ip_address="10.0.0.1", role="master"),
            ZoneMemberInfo(device_id="B", ip_address="10.0.0.2", role="slave"),
        ],
    )
    original = a.set_volume

    async def set_volume(level):
        await original(level)
        if len(a.volumes) == 1:
            a.volume = 50  # someone turns A up after its first fade step

    a.set_volume = set_volume
    service = _service({"A": a, "B": b})

    await service.start("A", 1)
    await _finish(service, "A")

    assert len(a.volumes) == 2  # one fade step, then restore: A left the fade
    assert len(b.volumes) > 3  # B faded on, then was restored
    assert a.volumes[-1] == b.volumes[-1] == 20


@pytest.mark.asyncio
async def test_stop_ends_every_running_timer_and_keeps_them_stored():
    service = _service({"A": FakeSpeaker(), "B": FakeSpeaker()})

    async def never(_seconds):
        await asyncio.Event().wait()

    service._sleep = never
    await service.start("A", 30)
    await service.start("B", 30)
    tasks = list(service._tasks.values())

    await service.stop()

    assert service._tasks == {}
    assert all(t.done() for t in tasks)
