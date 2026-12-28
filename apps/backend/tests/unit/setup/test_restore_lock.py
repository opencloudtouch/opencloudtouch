"""At most one restore per speaker: a second one is refused while the first runs (UA-039)."""

import asyncio
from contextlib import asynccontextmanager
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from opencloudtouch.core.error_codes import RESTORE_ALREADY_RUNNING
from opencloudtouch.core.exceptions import CodedApiError, SSHConnectionError
from opencloudtouch.setup.restore_models import StepStatus
from opencloudtouch.setup.restore_service import RestoreService

IP = "192.0.2.10"
OTHER_IP = "192.0.2.20"
DEVICE = "AABBCC112233"
OTHER_DEVICE = "AABBCC445566"


class Speakers:
    """Stands in for the SSH sessions: each restore waits until the test lets it go on."""

    def __init__(self) -> None:
        self.go_on = asyncio.Event()
        self.sessions: list[str] = []
        self.closed: list[str] = []
        self.closing = asyncio.Event()
        self.may_close = asyncio.Event()
        self.may_close.set()
        self.error: Exception | None = None

    @asynccontextmanager
    async def ssh_operation(self, device_ip: str, operation: str, *, write=False):
        if operation == "restore":
            self.sessions.append(device_ip)
        try:
            await self.go_on.wait()
            if self.error:
                raise self.error
            ssh = AsyncMock(host=device_ip)
            ssh.execute.return_value = MagicMock(output="", exit_code=0)
            yield ssh
        finally:
            self.closing.set()
            await self.may_close.wait()
            self.closed.append(device_ip)

    async def wait_for_sessions(self, count: int) -> None:
        async with asyncio.timeout(2):
            while len(self.sessions) < count:
                await asyncio.sleep(0)


@pytest.fixture(autouse=True)
def no_restart_grace(monkeypatch):
    """The time after a restart has its own tests (test_speaker_lock*.py)."""
    monkeypatch.setattr("opencloudtouch.core.speaker_lock.RESTART_GRACE_SECONDS", 0)


@pytest.fixture
def speakers():
    fake = Speakers()
    with (
        patch(
            "opencloudtouch.setup.restore_service.ssh_operation", new=fake.ssh_operation
        ),
        patch("opencloudtouch.setup.restore_service.sys_reboot", new=AsyncMock()),
    ):
        yield fake


@pytest.fixture
def audit():
    return AsyncMock()


@pytest.fixture
def service(audit):
    service = RestoreService(audit_repo=audit)
    presets = MagicMock(status=StepStatus.COMPLETED, error=None)
    service._restore_presets = AsyncMock(return_value=presets)  # type: ignore[method-assign]
    return service


def restore(service: RestoreService, ip: str = IP, device_id: str = DEVICE):
    return service.execute_restore(ip, device_id, "clean", skip_snapshot=True)


async def assert_refused(service: RestoreService, ip: str, device_id: str) -> None:
    async with asyncio.timeout(2):  # not refused: it would wait like the first one
        with pytest.raises(CodedApiError) as refused:
            await restore(service, ip, device_id)
    assert refused.value.status_code == 409
    assert refused.value.code == RESTORE_ALREADY_RUNNING


@pytest.mark.parametrize(
    ("ip", "device_id"),
    [
        pytest.param(IP, DEVICE, id="same request"),
        pytest.param(OTHER_IP, DEVICE, id="the speaker got a new address"),
        pytest.param(OTHER_IP, "aabbcc112233", id="lower case"),
        pytest.param(OTHER_IP, " AA:BB:CC:11:22:33 ", id="colons"),
        pytest.param(OTHER_IP, "aa-bb-cc-11-22-33", id="dashes"),
        pytest.param(IP, OTHER_DEVICE, id="same address, other id"),
        pytest.param(IP, "", id="same address, no id"),
        pytest.param(f"::ffff:{IP}", OTHER_DEVICE, id="address written as IPv6"),
    ],
)
async def test_second_restore_of_a_speaker_is_refused(
    service, speakers, audit, ip, device_id
):
    first = asyncio.create_task(restore(service))
    await speakers.wait_for_sessions(1)
    recorded = audit.add_entry.await_count

    await assert_refused(service, ip, device_id)

    # nothing was started: no session to the speaker, no "started" in the log
    assert speakers.sessions == [IP]
    assert audit.add_entry.await_count == recorded
    speakers.go_on.set()
    assert (await first).success is True


async def test_restores_started_together_run_only_once(service, speakers):
    tasks = [asyncio.create_task(restore(service)) for _ in range(5)]
    await speakers.wait_for_sessions(1)
    speakers.go_on.set()
    results = await asyncio.gather(*tasks, return_exceptions=True)

    refused = [r for r in results if isinstance(r, CodedApiError)]
    assert len(refused) == 4
    assert speakers.sessions == [IP]


async def test_different_speakers_are_restored_at_the_same_time(service, speakers):
    tasks = [
        asyncio.create_task(restore(service)),
        asyncio.create_task(restore(service, OTHER_IP, OTHER_DEVICE)),
    ]
    await speakers.wait_for_sessions(2)
    speakers.go_on.set()
    assert [r.success for r in await asyncio.gather(*tasks)] == [True, True]


async def test_speakers_without_an_id_do_not_block_each_other(service, speakers):
    tasks = [
        asyncio.create_task(restore(service, IP, "")),
        asyncio.create_task(restore(service, OTHER_IP, "")),
    ]
    await speakers.wait_for_sessions(2)
    speakers.go_on.set()
    assert [r.success for r in await asyncio.gather(*tasks)] == [True, True]


async def test_a_refused_restore_does_not_release_the_running_one(service, speakers):
    first = asyncio.create_task(restore(service))
    await speakers.wait_for_sessions(1)
    await assert_refused(service, OTHER_IP, DEVICE)
    await assert_refused(service, IP, DEVICE)
    # the refused request left no mark on the address it came with
    other = asyncio.create_task(restore(service, OTHER_IP, OTHER_DEVICE))
    await speakers.wait_for_sessions(2)
    speakers.go_on.set()
    await asyncio.gather(first, other)


async def test_released_after_success(service, speakers):
    speakers.go_on.set()
    assert (await restore(service)).success is True
    assert (await restore(service)).success is True


async def test_released_after_a_failed_result(service, speakers):
    speakers.go_on.set()
    failed = MagicMock(status=StepStatus.FAILED, error="x")
    service._restore_presets.return_value = failed
    assert (await restore(service)).success is False
    assert (await restore(service)).success is False


async def test_released_after_an_exception(service, speakers):
    speakers.go_on.set()
    speakers.error = SSHConnectionError(IP)
    with pytest.raises(SSHConnectionError):
        await restore(service)
    speakers.error = None
    assert (await restore(service)).success is True


async def test_a_cancelled_restore_is_released_when_its_session_is_closed(
    service, speakers
):
    """The clean-up (remount read-only, close) still works on the speaker: locked until then."""
    first = asyncio.create_task(restore(service))
    await speakers.wait_for_sessions(1)
    speakers.may_close.clear()
    first.cancel()
    await speakers.closing.wait()

    await assert_refused(service, IP, DEVICE)

    speakers.may_close.set()
    with pytest.raises(asyncio.CancelledError):
        await first
    assert speakers.closed == [IP]
    speakers.go_on.set()
    assert (await restore(service)).success is True
