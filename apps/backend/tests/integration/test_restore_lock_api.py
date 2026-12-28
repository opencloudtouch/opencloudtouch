"""POST /wizard/restore-wizard runs once per speaker, also after the client went away (UA-039)."""

import asyncio
import json
from contextlib import asynccontextmanager
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
import uvicorn
from httpx import ASGITransport, AsyncClient

from opencloudtouch.core.dependencies import get_restore_service
from opencloudtouch.main import app
from opencloudtouch.setup.restore_models import RestoreStep, RestoreStepName, StepStatus
from opencloudtouch.setup.restore_service import RestoreService

URL = "/api/setup/wizard/restore-wizard"
BODY = {
    "device_ip": "192.0.2.10",
    "device_id": "AABBCC112233",
    "restore_type": "clean",
    "skip_snapshot": True,
}
OTHER = {**BODY, "device_ip": "192.0.2.20", "device_id": "AABBCC445566"}


class Speaker:
    """SSH sessions that stay open until the test sets ``go_on``."""

    def __init__(self) -> None:
        self.go_on = asyncio.Event()
        self.started = 0
        self.rebooted = AsyncMock()

    @asynccontextmanager
    async def ssh_operation(self, device_ip: str, operation: str, *, write=False):
        self.started += operation == "restore"
        await self.go_on.wait()
        ssh = AsyncMock(host=device_ip)
        ssh.execute.return_value = MagicMock(output="", exit_code=0)
        yield ssh

    async def wait_started(self, count: int) -> None:
        async with asyncio.timeout(5):
            while self.started < count:
                await asyncio.sleep(0.005)


@pytest.fixture(autouse=True)
def no_restart_grace(monkeypatch):
    """The time after a restart has its own tests (test_speaker_lock*.py)."""
    monkeypatch.setattr("opencloudtouch.core.speaker_lock.RESTART_GRACE_SECONDS", 0)


@pytest.fixture
def speaker():
    fake = Speaker()
    service = RestoreService()
    presets = RestoreStep(name=RestoreStepName.PRESETS, status=StepStatus.COMPLETED)
    service._restore_presets = AsyncMock(return_value=presets)  # type: ignore[method-assign]
    app.dependency_overrides[get_restore_service] = lambda: service
    with (
        patch(
            "opencloudtouch.setup.restore_service.ssh_operation", new=fake.ssh_operation
        ),
        patch("opencloudtouch.setup.restore_service.sys_reboot", new=fake.rebooted),
    ):
        yield fake
    app.dependency_overrides.pop(get_restore_service, None)


@pytest.fixture
async def client():
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as c:
        yield c


async def test_second_request_gets_a_coded_409(client, speaker):
    first = asyncio.create_task(client.post(URL, json=BODY))
    await speaker.wait_started(1)

    async with asyncio.timeout(2):  # not refused: it would wait like the first one
        second = await client.post(URL, json={**BODY, "device_ip": "192.0.2.99"})

    assert second.status_code == 409
    body = second.json()
    assert body["code"] == "restore_already_running"
    assert body["type"] == "conflict"
    assert body["title"] == "Conflict"
    assert body["status"] == 409
    assert body["instance"] == URL
    assert speaker.started == 1
    speaker.go_on.set()
    answer = await first
    assert answer.status_code == 200
    assert answer.json()["success"] is True


async def test_parallel_requests_for_two_speakers_start_one_restore_each(
    client, speaker
):
    requests = [
        asyncio.create_task(client.post(URL, json=body))
        for body in (BODY, OTHER, BODY, OTHER)
    ]
    async with asyncio.timeout(5):  # both refusals are in before a restore may end
        while sum(r.done() for r in requests) < 2:
            await asyncio.sleep(0.005)
    speaker.go_on.set()
    codes = [r.status_code for r in await asyncio.gather(*requests)]

    assert sorted(codes) == [200, 200, 409, 409]
    assert speaker.started == 2


async def test_a_new_restore_starts_after_the_first_ended(client, speaker):
    speaker.go_on.set()
    assert (await client.post(URL, json=BODY)).status_code == 200
    assert (await client.post(URL, json=BODY)).status_code == 200


async def test_a_restore_that_raises_is_a_500_and_frees_the_speaker(client, speaker):
    speaker.go_on.set()
    with patch(
        "opencloudtouch.setup.restore_service.ssh_operation",
        side_effect=RuntimeError("boom"),
    ):
        assert (await client.post(URL, json=BODY)).status_code == 500
    assert (await client.post(URL, json=BODY)).status_code == 200


async def test_the_restore_goes_on_and_stays_locked_when_the_client_disconnects(
    speaker,
):
    """Real server: a closed browser tab does not cancel the running restore."""
    config = uvicorn.Config(app, host="127.0.0.1", port=0, http="h11", lifespan="off")
    server = uvicorn.Server(config)
    serving = asyncio.create_task(server.serve())
    try:
        while not server.started:
            await asyncio.sleep(0.01)
        port = server.servers[0].sockets[0].getsockname()[1]
        payload = json.dumps(BODY).encode()
        _, writer = await asyncio.open_connection("127.0.0.1", port)
        writer.write(
            f"POST {URL} HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\n"
            f"Content-Length: {len(payload)}\r\n\r\n".encode() + payload
        )
        await writer.drain()
        await speaker.wait_started(1)

        writer.close()
        await writer.wait_closed()
        async with asyncio.timeout(5):
            while server.server_state.connections:  # the server saw the disconnect
                await asyncio.sleep(0.005)

        async with AsyncClient(base_url=f"http://127.0.0.1:{port}") as client:
            async with asyncio.timeout(2):
                assert (await client.post(URL, json=BODY)).status_code == 409
            speaker.rebooted.assert_not_awaited()

            speaker.go_on.set()  # the restore runs to its end without a client
            async with asyncio.timeout(5):
                while not speaker.rebooted.await_count:
                    await asyncio.sleep(0.005)
                while (await client.post(URL, json=BODY)).status_code == 409:
                    await asyncio.sleep(0.005)
        assert speaker.started == 2
    finally:
        speaker.go_on.set()
        server.should_exit = True
        await serving
