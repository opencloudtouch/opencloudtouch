"""Alarm kept by OCT (Milestone 13, task 78): the SoundTouch 10 has none (pkg-11 section 9).

Hardware facts used here: a preset key wakes a speaker in standby and plays the slot; the wake
forces the turn-on volume (10) about a second later (GAP-32); an empty slot plays nothing and
reports INVALID_SOURCE (pkg-11, verified 2026-12-01).
"""

import asyncio
from datetime import UTC, datetime
from types import SimpleNamespace

import pytest

from opencloudtouch.alarms.models import Alarm, AlarmIn
from opencloudtouch.alarms.repository import AlarmRepository
from opencloudtouch.alarms.service import AlarmService, next_run

WED = datetime(2026, 12, 9, 6, 30)  # a Wednesday (weekday 2)


def _alarm(**kw) -> Alarm:
    data = {
        "id": 1,
        "device_ids": ["A"],
        "time": "07:00",
        "days": [],
        "preset": 2,
    }
    return Alarm(**{**data, **kw})


@pytest.mark.parametrize(
    ("time", "days", "after", "expected"),
    [
        ("07:00", [], WED, datetime(2026, 12, 9, 7, 0)),  # once: today, still ahead
        (
            "06:00",
            [],
            WED,
            datetime(2026, 12, 10, 6, 0),
        ),  # once: today passed -> tomorrow
        ("07:00", [4, 5], WED, datetime(2026, 12, 11, 7, 0)),  # Fri/Sat -> Friday
        (
            "06:30",
            [2],
            WED,
            datetime(2026, 12, 16, 6, 30),
        ),  # exactly now counts as past
        (
            "23:59",
            [0],
            datetime(2026, 12, 14, 23, 59, 30),
            datetime(2026, 12, 21, 23, 59),
        ),
    ],
)
def test_next_run(time, days, after, expected):
    assert next_run(_alarm(time=time, days=days), after) == expected


def _server(*utc) -> datetime:
    """An instant as the server's own naive local time, whatever zone the server runs in."""
    return datetime.fromtimestamp(datetime(*utc, tzinfo=UTC).timestamp())


@pytest.mark.parametrize(
    ("time", "days", "after", "expected"),
    [
        # 20:16 in Berlin is 19:16 UTC in winter (found on a server container in UTC)
        ("20:16", [], _server(2026, 12, 12, 19, 10), _server(2026, 12, 12, 19, 16)),
        # and 18:16 UTC in summer
        ("20:16", [], _server(2026, 7, 1, 18, 10), _server(2026, 7, 1, 18, 16)),
        # the weekday is the one in Berlin: Monday 00:30 there is still Sunday in UTC
        ("00:30", [0], _server(2026, 12, 13, 12, 0), _server(2026, 12, 13, 23, 30)),
        # 02:45 happens twice when summer time ends: it rings the first time only
        ("02:45", [], _server(2026, 10, 25, 0, 30), _server(2026, 10, 25, 0, 45)),
        ("02:45", [], _server(2026, 10, 25, 1, 30), _server(2026, 10, 26, 1, 45)),
    ],
)
def test_next_run_in_the_time_zone_of_the_alarm(time, days, after, expected):
    alarm = _alarm(time=time, days=days, time_zone="Europe/Berlin")
    assert next_run(alarm, after) == expected


def test_next_run_differs_from_the_server_time_on_a_developer_pc_too():
    # no test host runs in Tokyo, so this one fails anywhere if the zone is ignored
    alarm = _alarm(time="07:00", time_zone="Asia/Tokyo")
    after = _server(2026, 12, 12, 21, 0)
    assert next_run(alarm, after) == _server(2026, 12, 12, 22, 0)


class FakeSpeaker:
    def __init__(self, source="STANDBY", volume=30, plays=True):
        self.source, self.volume, self.plays = source, volume, plays
        self.keys: list[str] = []
        self.volumes: list[int] = []
        self.hand: dict[int, int] = (
            {}
        )  # after the n-th volume write, a user sets this level

    async def get_now_playing(self):
        return SimpleNamespace(source=self.source)

    async def get_volume(self):
        return SimpleNamespace(actual=self.volume)

    async def set_volume(self, level):
        self.volume = level
        self.volumes.append(level)
        if len(self.volumes) in self.hand:
            self.volume = self.hand[len(self.volumes)]

    async def press_key(self, key, state="both"):
        self.keys.append(key)
        self.source = "STORED_MUSIC" if self.plays else "INVALID_SOURCE"
        self.volume = 10  # the firmware's turn-on volume (GAP-32)

    async def close(self):
        pass


async def _instant(_seconds):
    await asyncio.sleep(0)


DEVICES = {"A": "10.0.0.1", "B": "10.0.0.2"}


@pytest.fixture
async def service(tmp_path):
    repo = AlarmRepository(tmp_path / "oct.db")
    await repo.initialize()

    class Devices:
        async def get_by_device_id(self, device_id):
            ip = DEVICES.get(device_id)
            return SimpleNamespace(device_id=device_id, ip=ip) if ip else None

    def client_for(url):
        return svc.speakers[url.split("//")[1].split(":")[0]]

    svc = AlarmService(repo, Devices(), client_factory=client_for, sleep=_instant)
    svc.speakers = {ip: FakeSpeaker() for ip in DEVICES.values()}
    svc.speaker = svc.speakers[DEVICES["A"]]
    yield svc
    await svc.stop()
    await repo.close()


async def test_create_list_update_delete(service):
    alarm = await service.create(
        AlarmIn(device_ids=["A"], time="07:15", days=[0, 1], preset=3)
    )
    assert alarm.id
    assert alarm.enabled
    assert alarm.duration is None
    assert not alarm.raise_volume
    assert [a.id for a in await service.list()] == [alarm.id]
    changed = await service.update(
        alarm.id, AlarmIn(device_ids=["A"], time="08:00", preset=1)
    )
    assert changed is not None
    assert changed.time == "08:00"
    assert changed.days == []
    assert await service.delete(alarm.id) is True
    assert await service.list() == []
    assert (
        await service.update(
            alarm.id, AlarmIn(device_ids=["A"], time="08:00", preset=1)
        )
        is None
    )


async def test_an_unknown_speaker_is_refused(service):
    with pytest.raises(LookupError):
        await service.create(AlarmIn(device_ids=["nope"], time="07:00", preset=1))


async def test_firing_from_standby_keeps_the_standby_volume(service):
    service.speaker.volume = 18  # set in standby, kept by the speaker
    alarm = await service.create(
        AlarmIn(device_ids=["A"], time="07:00", days=[2], preset=2)
    )
    await service.fire(alarm)

    speaker = service.speaker
    assert speaker.keys == ["PRESET_2"]
    assert speaker.volumes == [18]  # set back after the firmware's turn-on volume
    stored = (await service.list())[0]
    assert stored.last_result == "played"
    assert stored.last_run_at is not None
    assert stored.last_run_at.tzinfo is not None  # the browser may be in another zone
    assert stored.enabled  # a repeating alarm stays on


async def test_raising_the_volume_slowly_starts_at_1_and_ends_at_the_standby_volume(
    service,
):
    service.speaker.volume = 13
    alarm = await service.create(
        AlarmIn(device_ids=["A"], time="07:00", days=[2], preset=2, raise_volume=True)
    )
    await service.fire(alarm)

    speaker = service.speaker
    assert speaker.volumes[0] == 1  # set before the wake, kept in standby
    assert 1 in speaker.volumes[1:3]  # and again after the firmware's turn-on volume
    assert speaker.volumes[-1] == 13
    assert speaker.volumes == sorted(speaker.volumes)  # only rising


async def test_a_one_time_alarm_switches_itself_off(service):
    alarm = await service.create(AlarmIn(device_ids=["A"], time="07:00", preset=2))
    await service.fire(alarm)
    stored = (await service.list())[0]
    assert stored.enabled is False
    assert service.speaker.volume == 30


async def test_a_volume_changed_by_hand_stops_the_fade(service):
    service.speaker.volume = 40
    service.speaker.hand = {4: 25}  # during the fade the user turns it up to 25
    alarm = await service.create(
        AlarmIn(device_ids=["A"], time="07:00", days=[2], preset=2, raise_volume=True)
    )
    await service.fire(alarm)
    assert service.speaker.volume == 25
    assert (await service.list())[0].last_result == "played"


class FakeSleepTimers:
    def __init__(self, fail=False):
        self.started: list[tuple[str, int]] = []
        self.fail = fail

    async def start(self, device_id, minutes):
        if self.fail:
            raise RuntimeError("zone member")
        self.started.append((device_id, minutes))


@pytest.mark.parametrize("minutes", [15, 90])
async def test_a_duration_starts_the_persisted_sleep_timer_after_playing(
    service, minutes
):
    service._sleep_timers = FakeSleepTimers()
    alarm = await service.create(
        AlarmIn(device_ids=["A"], time="07:00", days=[2], preset=2, duration=minutes)
    )
    await service.fire(alarm)
    assert service._sleep_timers.started == [("A", minutes)]
    assert (await service.list())[0].last_result == "played"


async def test_without_a_duration_no_sleep_timer_is_started(service):
    service._sleep_timers = FakeSleepTimers()
    alarm = await service.create(
        AlarmIn(device_ids=["A"], time="07:00", days=[2], preset=2)
    )
    await service.fire(alarm)
    assert service._sleep_timers.started == []


async def test_a_moved_pair_starts_its_own_preset_without_the_key(service):
    """The key would play the other speaker's preset of the slot (GAP-44)."""
    started = []

    async def start_pair_preset(device_id, key):
        started.append((device_id, key))
        service.speaker.source = "LOCAL_INTERNET_RADIO"
        return True

    service._start_pair_preset = start_pair_preset
    alarm = await service.create(
        AlarmIn(device_ids=["A"], time="07:00", days=[2], preset=3)
    )

    assert await service._ring(alarm, "A") == "played"
    assert started == [("A", "PRESET_3")]
    assert service.speaker.keys == []


async def test_an_empty_slot_starts_no_sleep_timer(service):
    service.speaker.plays = False
    service._sleep_timers = FakeSleepTimers()
    alarm = await service.create(
        AlarmIn(device_ids=["A"], time="07:00", days=[2], preset=5, duration=30)
    )
    await service.fire(alarm)
    assert service._sleep_timers.started == []


async def test_a_failing_sleep_timer_does_not_fail_the_alarm(service):
    service._sleep_timers = FakeSleepTimers(fail=True)
    alarm = await service.create(
        AlarmIn(device_ids=["A"], time="07:00", days=[2], preset=2, duration=30)
    )
    await service.fire(alarm)
    assert (await service.list())[0].last_result == "played"


async def test_an_empty_slot_is_reported_and_not_faded(service):
    service.speaker.plays = False
    alarm = await service.create(
        AlarmIn(device_ids=["A"], time="07:00", days=[2], preset=5)
    )
    await service.fire(alarm)
    assert (await service.list())[0].last_result == "no_playback"


async def test_a_playing_speaker_keeps_its_volume_as_the_start(service):
    service.speaker.source, service.speaker.volume = "LOCAL_INTERNET_RADIO", 30

    async def press(key, state="both"):  # no wake: no turn-on volume
        service.speaker.keys.append(key)

    service.speaker.press_key = press
    alarm = await service.create(
        AlarmIn(device_ids=["A"], time="07:00", days=[2], preset=2)
    )
    await service.fire(alarm)
    assert 1 not in service.speaker.volumes  # never jumps down to 1
    assert service.speaker.volume == 30  # left as it is


async def test_a_speaker_that_cannot_be_reached_gives_failed(service):
    async def broken(key, state="both"):
        raise OSError("unreachable")

    service.speaker.press_key = broken
    alarm = await service.create(
        AlarmIn(device_ids=["A"], time="07:00", days=[2], preset=2)
    )
    await service.fire(alarm)
    assert (await service.list())[0].last_result == "failed"


async def test_tick_fires_the_alarms_due_since_the_last_check(service):
    service._now = lambda: datetime(
        2026, 12, 9, 6, 0
    )  # saved before the checked window
    due = await service.create(
        AlarmIn(device_ids=["A"], time="06:45", days=[2], preset=2)
    )
    await service.create(AlarmIn(device_ids=["A"], time="07:30", days=[2], preset=3))
    off = await service.create(
        AlarmIn(device_ids=["A"], time="06:40", days=[2], preset=4, enabled=False)
    )
    fired: list[int] = []

    async def record(alarm):
        fired.append(alarm.id)

    service.fire = record
    await service.tick(WED, datetime(2026, 12, 9, 6, 50))
    assert fired == [due.id]
    assert off.id not in fired


async def test_an_alarm_saved_after_its_time_does_not_ring_at_once(service):
    service._now = lambda: datetime(2026, 12, 9, 7, 0, 30)
    await service.create(AlarmIn(device_ids=["A"], time="07:00", days=[2], preset=2))
    fired: list[int] = []

    async def record(alarm):
        fired.append(alarm.id)

    service.fire = record
    await service.tick(WED, datetime(2026, 12, 9, 7, 1))
    assert fired == []


async def test_the_running_schedule_rings_an_alarm_at_its_time(service):
    import time
    from datetime import timedelta

    base, t0 = datetime(2026, 12, 9, 6, 59, 59, 800000), time.monotonic()
    service._now = lambda: base + timedelta(seconds=time.monotonic() - t0)
    rang = asyncio.Event()

    async def record(alarm):
        rang.set()

    service.fire = record
    service.start()
    await service.create(AlarmIn(device_ids=["A"], time="07:00", days=[2], preset=2))
    await asyncio.wait_for(rang.wait(), timeout=3)


# --- one alarm, several speakers (data model O2) ----------------------------------------


async def test_an_alarm_keeps_its_speakers_in_order_without_duplicates(service):
    alarm = await service.create(
        AlarmIn(device_ids=["B", "A", "B"], time="07:00", preset=2)
    )
    assert alarm.device_ids == ["B", "A"]
    assert (await service.list())[0].device_ids == ["B", "A"]


async def test_an_alarm_needs_at_least_one_speaker():
    with pytest.raises(ValueError):
        AlarmIn(device_ids=[], time="07:00", preset=2)


async def test_one_unknown_speaker_refuses_the_whole_alarm(service):
    with pytest.raises(LookupError) as err:
        await service.create(AlarmIn(device_ids=["A", "nope"], time="07:00", preset=1))
    assert err.value.args == ("nope",)
    assert await service.list() == []


async def test_every_speaker_plays_its_own_preset_of_the_slot(service):
    service._sleep_timers = FakeSleepTimers()
    alarm = await service.create(
        AlarmIn(device_ids=["A", "B"], time="07:00", days=[2], preset=4, duration=30)
    )
    await service.fire(alarm)
    assert [s.keys for s in service.speakers.values()] == [["PRESET_4"], ["PRESET_4"]]
    assert sorted(service._sleep_timers.started) == [("A", 30), ("B", 30)]
    stored = (await service.list())[0]
    assert stored.last_result == "played"
    assert [(r.device_id, r.result) for r in stored.last_results] == [
        ("A", "played"),
        ("B", "played"),
    ]


async def test_an_offline_speaker_does_not_stop_the_others(service):
    async def unreachable(key, state="both"):
        raise OSError("unreachable")

    service.speakers[DEVICES["B"]].press_key = unreachable
    alarm = await service.create(
        AlarmIn(device_ids=["B", "A"], time="07:00", days=[2], preset=2)
    )
    await service.fire(alarm)
    assert service.speaker.keys == ["PRESET_2"]
    stored = (await service.list())[0]
    assert stored.last_result == "partial"
    assert {r.device_id: r.result for r in stored.last_results} == {
        "A": "played",
        "B": "failed",
    }


async def test_the_speakers_ring_at_the_same_time_not_one_after_the_other(service):
    started: list[str] = []
    gate = asyncio.Event()

    for ip, speaker in service.speakers.items():

        async def press(key, state="both", ip=ip, speaker=speaker):
            started.append(ip)
            await gate.wait()  # A waits until B has started too
            speaker.source, speaker.volume = "STORED_MUSIC", 10

        speaker.press_key = press

    alarm = await service.create(
        AlarmIn(device_ids=["A", "B"], time="07:00", days=[2], preset=2)
    )
    run = asyncio.create_task(service.fire(alarm))
    for _ in range(200):  # the speaker clients are made in a thread
        await asyncio.sleep(0.01)
        if len(started) == 2:
            break
    assert sorted(started) == sorted(DEVICES.values())
    gate.set()
    await asyncio.wait_for(run, timeout=2)
    assert (await service.list())[0].last_result == "played"


@pytest.mark.parametrize(
    ("results", "overall"),
    [
        (["played", "played"], "played"),
        (["played", "failed"], "partial"),
        (["played", "no_playback"], "partial"),
        (["no_playback", "failed"], "no_playback"),
        (["failed", "failed"], "failed"),
    ],
)
def test_the_overall_result_of_several_speakers(results, overall):
    from opencloudtouch.alarms.service import overall_result

    assert overall_result(results) == overall


async def test_a_speaker_removed_from_oct_fails_alone(service):
    alarm = await service.create(
        AlarmIn(device_ids=["A", "B"], time="07:00", days=[2], preset=2)
    )
    del DEVICES["B"]
    try:
        await service.fire(alarm)
    finally:
        DEVICES["B"] = "10.0.0.2"
    stored = (await service.list())[0]
    assert {r.device_id: r.result for r in stored.last_results} == {
        "A": "played",
        "B": "failed",
    }
