"""A restore has a speaker to itself; the other writing operations share it (UA-039)."""

import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from opencloudtouch.core.error_codes import (
    RESTORE_ALREADY_RUNNING,
    SPEAKER_CHANGE_RUNNING,
)
from opencloudtouch.core.exceptions import CodedApiError
from opencloudtouch.core.speaker_lock import RESTART_GRACE_SECONDS, SpeakerLock

IP = "192.0.2.10"
OTHER_IP = "192.0.2.20"
DEVICE = "AABBCC112233"
OTHER_DEVICE = "AABBCC445566"
BOTH = {"device_id": DEVICE, "device_ip": IP}
OTHER = {"device_id": OTHER_DEVICE, "device_ip": OTHER_IP}


@pytest.fixture
def repo():
    repo = AsyncMock()
    repo.get_all.return_value = [
        SimpleNamespace(device_id=DEVICE, ip=IP),
        SimpleNamespace(device_id=OTHER_DEVICE, ip=OTHER_IP),
    ]
    return repo


@pytest.fixture
def lock(repo):
    return SpeakerLock(repo)


async def assert_refused(attempt, code: str) -> None:
    with pytest.raises(CodedApiError) as refused:
        async with attempt:
            pytest.fail("the speaker was handed out twice")
    assert refused.value.status_code == 409
    assert refused.value.code == code


@pytest.mark.parametrize(
    ("held", "wanted", "code"),
    [
        ("exclusive", "exclusive", RESTORE_ALREADY_RUNNING),
        ("exclusive", "shared", RESTORE_ALREADY_RUNNING),
        ("shared", "exclusive", SPEAKER_CHANGE_RUNNING),
    ],
)
async def test_conflicting_operations_are_refused(lock, held, wanted, code):
    async with getattr(lock, held)(**BOTH):
        await assert_refused(getattr(lock, wanted)(**BOTH), code)
        async with getattr(lock, wanted)(**OTHER):  # another speaker is free
            pass
    async with getattr(lock, wanted)(**BOTH):  # released
        pass


async def test_shared_operations_run_side_by_side_and_each_one_counts(lock):
    second = lock.shared(**BOTH)
    async with lock.shared(**BOTH):
        await second.__aenter__()
    # the first one ended, the second one still works on the speaker
    await assert_refused(lock.exclusive(**BOTH), SPEAKER_CHANGE_RUNNING)
    await second.__aexit__(None, None, None)
    async with lock.exclusive(**BOTH):
        pass


@pytest.mark.parametrize(
    "wanted",
    [
        pytest.param({"device_id": "aa:bb:cc:11:22:33"}, id="colons"),
        pytest.param({"device_id": " aa-bb-cc-11-22-33 "}, id="dashes"),
        pytest.param({"device_id": DEVICE, "device_ip": OTHER_IP}, id="new address"),
        pytest.param({"device_ip": f"::ffff:{IP}"}, id="address written as IPv6"),
        pytest.param({"device_id": OTHER_DEVICE, "device_ip": IP}, id="wrong id"),
        pytest.param({"device_id": "", "device_ip": IP}, id="empty id"),
        pytest.param({"device_id": None, "device_ip": IP}, id="no id"),
    ],
)
async def test_the_speaker_is_recognised(wanted):
    lock = SpeakerLock()
    async with lock.exclusive(**BOTH):
        await assert_refused(lock.shared(**wanted), RESTORE_ALREADY_RUNNING)


@pytest.mark.parametrize("held", ["exclusive", "shared"])
@pytest.mark.parametrize(
    ("first", "second"),
    [
        ({"device_id": "aa:bb:cc:11:22:33"}, {"device_ip": IP}),
        ({"device_ip": f"::ffff:{IP}"}, {"device_id": DEVICE.lower()}),
    ],
)
async def test_id_and_address_of_a_known_speaker_match(lock, held, first, second):
    async with getattr(lock, held)(**first):
        code = (
            RESTORE_ALREADY_RUNNING if held == "exclusive" else SPEAKER_CHANGE_RUNNING
        )
        await assert_refused(lock.exclusive(**second), code)
        async with lock.exclusive(device_id=OTHER_DEVICE):
            pass


async def test_a_failing_device_list_does_not_stop_the_operation(lock, repo):
    repo.get_all.side_effect = RuntimeError("database is locked")
    async with lock.exclusive(device_id=DEVICE):
        await assert_refused(
            lock.shared(device_id=DEVICE.lower()), RESTORE_ALREADY_RUNNING
        )


async def test_unknown_speakers_without_an_id_do_not_block_each_other(lock):
    async with lock.exclusive(device_ip="192.0.2.77"):
        async with lock.exclusive(device_ip="192.0.2.78"):
            pass


@pytest.mark.parametrize("kind", ["exclusive", "shared"])
async def test_released_after_an_exception_and_a_cancellation(lock, kind):
    with pytest.raises(RuntimeError):
        async with getattr(lock, kind)(**BOTH):
            raise RuntimeError("boom")

    entered = asyncio.Event()

    async def hold() -> None:
        async with getattr(lock, kind)(**BOTH):
            entered.set()
            await asyncio.Event().wait()

    task = asyncio.create_task(hold())
    await entered.wait()
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    async with lock.exclusive(**BOTH):
        pass


async def test_a_refused_operation_leaves_no_mark(lock):
    async with lock.exclusive(**BOTH):
        mixed = {"device_id": DEVICE, "device_ip": OTHER_IP}
        await assert_refused(lock.shared(**mixed), RESTORE_ALREADY_RUNNING)
        async with lock.exclusive(**OTHER):
            pass
        await assert_refused(lock.shared(**BOTH), RESTORE_ALREADY_RUNNING)


async def test_only_one_of_many_simultaneous_requests_gets_the_speaker(lock):
    """The device lookup awaits; the check and the entry after it do not."""
    release = asyncio.Event()

    async def run() -> None:
        async with lock.exclusive(device_id=DEVICE):
            await release.wait()

    tasks = [asyncio.create_task(run()) for _ in range(5)]
    async with asyncio.timeout(2):
        while sum(t.done() for t in tasks) < 4:
            await asyncio.sleep(0)
    release.set()
    results = await asyncio.gather(*tasks, return_exceptions=True)
    assert [r for r in results if r is None] == [None]
    assert sum(isinstance(r, CodedApiError) for r in results) == 4


async def test_a_restart_keeps_restores_away_until_the_time_is_over(repo):
    now = 0.0
    lock = SpeakerLock(repo, clock=lambda: now)
    async with lock.shared(device_ip=IP) as hold:
        hold.restarting()

    for wanted in ({"device_id": "aa:bb:cc:11:22:33"}, {"device_ip": IP}, BOTH):
        await assert_refused(lock.exclusive(**wanted), SPEAKER_CHANGE_RUNNING)
        async with lock.shared(**wanted):
            pass
    async with lock.exclusive(**OTHER):
        pass
    now = RESTART_GRACE_SECONDS - 0.1
    await assert_refused(lock.exclusive(**BOTH), SPEAKER_CHANGE_RUNNING)
    now = RESTART_GRACE_SECONDS
    async with lock.exclusive(**BOTH):
        pass
    assert lock._restarts == []


async def test_a_second_restart_starts_the_time_again(repo):
    now = 0.0
    lock = SpeakerLock(repo, clock=lambda: now)
    for now in (0.0, 100.0):
        async with lock.shared(**BOTH) as hold:
            hold.restarting()
    now = 100.0 + RESTART_GRACE_SECONDS - 1
    await assert_refused(lock.exclusive(**BOTH), SPEAKER_CHANGE_RUNNING)


async def test_there_is_no_gap_between_a_restore_and_its_restart(lock):
    async with lock.exclusive(**BOTH) as hold:
        hold.restarting()
        await assert_refused(lock.shared(**BOTH), RESTORE_ALREADY_RUNNING)
    await assert_refused(lock.exclusive(**BOTH), SPEAKER_CHANGE_RUNNING)
    async with lock.shared(**BOTH):
        pass
