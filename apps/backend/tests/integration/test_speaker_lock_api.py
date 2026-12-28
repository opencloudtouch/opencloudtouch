"""Every route that changes a speaker against both kinds of restore, in both directions (UA-039).

The routes, the services and the lock are real; only the speaker (SSH, CLI, HTTP) is a stand-in
that counts each contact and holds it until the test lets it go on.
"""

import asyncio
import base64
import io
import tarfile
from functools import partial
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from httpx import ASGITransport, AsyncClient

from opencloudtouch.core.dependencies import (
    get_device_repo,
    get_device_service,
    get_device_state_manager,
    get_recents_service,
    get_restore_service,
    get_wizard_service,
)
from opencloudtouch.core.speaker_lock import RESTART_GRACE_SECONDS, SpeakerLock
from opencloudtouch.main import app, lifespan
from opencloudtouch.setup.account_pairing_service import AccountPairingResult
from opencloudtouch.setup.restore_models import RestoreStep, RestoreStepName, StepStatus
from opencloudtouch.setup.restore_service import RestoreService
from opencloudtouch.setup.server_backup import ServerBackupService
from opencloudtouch.setup.server_backup_routes import get_server_backup_service
from opencloudtouch.setup.speaker_language import LanguageResult
from opencloudtouch.setup.ssh_client import CommandResult, SSHConnectionResult
from opencloudtouch.setup.wizard import WizardService

IP = "192.0.2.10"
DEVICE = "AABBCC112233"
BACKUP_ID = "20261228T120000Z"
STEP8 = "opencloudtouch.setup.wizard.step8_finalize_verify"
SETUP = "/api/setup"

RESTORES = {
    "restore wizard": (
        f"{SETUP}/wizard/restore-wizard",
        {
            "device_ip": IP,
            "device_id": DEVICE,
            "restore_type": "clean",
            "skip_snapshot": True,
        },
    ),
    "server backup restore": (
        f"/api/devices/{DEVICE}/backups/{BACKUP_ID}/restore",
        None,
    ),
}
CHANGES = {
    "backup": (f"{SETUP}/wizard/backup", {"device_ip": IP}),
    "modify-config": (
        f"{SETUP}/wizard/modify-config",
        {"device_ip": IP, "target_addr": "192.0.2.1"},
    ),
    "modify-hosts": (
        f"{SETUP}/wizard/modify-hosts",
        {"device_ip": IP, "target_addr": "192.0.2.1"},
    ),
    "patch-ntp": (f"{SETUP}/wizard/patch-ntp", {"device_ip": IP}),
    "finalize": (
        f"{SETUP}/wizard/finalize",
        {"device_ip": IP, "device_id": DEVICE},
    ),
    "pair-account": (
        f"{SETUP}/wizard/pair-account",
        {"device_ip": IP, "device_id": DEVICE},
    ),
    "wizard reboot": (f"{SETUP}/wizard/reboot-device", {"ip": IP}),
    "permanent ssh": (
        f"{SETUP}/ssh/enable-permanent",
        {"ip": IP, "device_id": DEVICE, "make_permanent": True},
    ),
    "device reboot": (f"/api/devices/{DEVICE.lower()}/reboot", None),
    "server backup": (f"/api/devices/{DEVICE}/backups", None),
    "save preset": (
        "/api/presets/set",
        {
            "device_id": DEVICE,
            "preset_number": 1,
            "station_uuid": "u",
            "station_name": "n",
            "station_url": "http://example.com/s",
        },
    ),
    "save media preset": (
        "/api/presets/dlna",
        {"device_id": DEVICE, "preset_number": 1, "server_id": "s", "object_id": "o"},
    ),
    "save recent as preset": (
        "/api/presets/dlna/from-recent",
        {"device_id": DEVICE, "preset_number": 1, "recent_id": 1},
    ),
    "delete preset": (f"/api/presets/{DEVICE}/1", None, "DELETE"),
    "delete all presets": (f"/api/presets/{DEVICE}", None, "DELETE"),
    "load presets": (f"/api/presets/{DEVICE}/sync", None),
}
PRESET_CALLS = (
    "adopt_speaker_presets",
    "set_preset",
    "set_dlna_preset",
    "set_dlna_preset_from_recent",
    "clear_preset",
    "clear_all_presets",
    "sync_presets_from_device",
)
RESTARTS = ("wizard reboot", "device reboot")


def _same(service, /):
    return service


def _archive() -> str:
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w") as tar:
        data = b"127.0.0.1 localhost\n"
        info = tarfile.TarInfo("etc/hosts")
        info.size = len(data)
        tar.addfile(info, io.BytesIO(data))
    return base64.b64encode(buffer.getvalue()).decode()


class Speaker:
    """Stand-in for the speaker: each contact is counted and waits for ``go_on``."""

    def __init__(self) -> None:
        self.go_on = asyncio.Event()
        self.contacts = 0
        self.rebooted = AsyncMock()
        self.now = 1000.0

    async def contact(self, *_args, **_kwargs) -> None:
        self.contacts += 1
        await self.go_on.wait()

    async def reboot_device(self, _device_id: str) -> None:
        await self.contact()
        await self.rebooted(IP)

    async def pair(self, **_kwargs) -> AccountPairingResult:
        await self.contact()
        return AccountPairingResult(success=True, had_uuid=True)

    async def wait_contacted(self, count: int = 1) -> None:
        async with asyncio.timeout(5):
            while self.contacts < count:
                await asyncio.sleep(0.002)

    def ssh_client(self, host: str, port: int = 22) -> MagicMock:
        async def connect(timeout: float = 10.0) -> SSHConnectionResult:
            await self.contact()
            return SSHConnectionResult(success=True)

        async def execute(command: str, timeout: float = 30.0) -> CommandResult:
            output = ""
            if command.startswith("tar cf - "):
                output = _archive()
            elif command.startswith("stat "):
                output = "1024"
            return CommandResult(success=True, output=output, exit_code=0)

        client = MagicMock(host=host, connect=connect, execute=execute)
        client.close = AsyncMock()

        async def enter(*_args):
            await connect()
            return client

        client.__aenter__ = enter
        return client


@pytest.fixture
async def speaker(tmp_path):
    fake = Speaker()
    device = SimpleNamespace(device_id=DEVICE, ip=IP, setup_status="configured")
    repo = AsyncMock()
    repo.get_all.return_value = [device]
    repo.get_by_device_id.return_value = device
    lock = SpeakerLock(repo, clock=lambda: fake.now)
    wizard = WizardService(audit_repo=AsyncMock(), device_repo=repo)
    restore = RestoreService(wizard, repo, AsyncMock(), speaker_lock=lock)
    presets = RestoreStep(name=RestoreStepName.PRESETS, status=StepStatus.COMPLETED)
    restore._restore_presets = AsyncMock(return_value=presets)  # type: ignore[method-assign]
    backups = ServerBackupService(tmp_path, repo, speaker_lock=lock)
    backups._now = lambda: BACKUP_ID
    services = {
        get_device_repo: repo,
        get_device_service: MagicMock(
            reboot_device=fake.reboot_device, press_key=AsyncMock()
        ),
        get_device_state_manager: AsyncMock(),
        get_recents_service: MagicMock(get_recents=AsyncMock(return_value=[])),
        get_restore_service: restore,
        get_wizard_service: wizard,
        get_server_backup_service: backups,
    }
    for dependency, service in services.items():
        app.dependency_overrides[dependency] = partial(_same, service)
    with (
        patch.object(app.state, "speaker_lock", lock, create=True),
        patch.object(
            app.state,
            "preset_service",
            MagicMock(**dict.fromkeys(PRESET_CALLS, fake.contact)),
            create=True,
        ),
        patch("opencloudtouch.setup.routes.SoundTouchSSHClient", fake.ssh_client),
        patch(
            "opencloudtouch.setup.wizard_helpers.SoundTouchSSHClient", fake.ssh_client
        ),
        patch(f"{STEP8}.SoundTouchSSHClient", fake.ssh_client),
        patch(f"{STEP8}.sys_reboot", fake.rebooted),
        patch(f"{STEP8}._FLUSH_WAIT_SECONDS", 0),
        patch(f"{STEP8}._speaker_media_servers", AsyncMock(return_value=[])),
        patch(f"{STEP8}.check_marge_account_uuid", AsyncMock(return_value=None)),
        patch(
            f"{STEP8}.ensure_sys_language", AsyncMock(return_value=LanguageResult(2))
        ),
        patch(f"{STEP8}.ensure_household_account_uuid", fake.pair),
        patch("opencloudtouch.setup.restore_service.sys_reboot", fake.rebooted),
    ):
        fake.go_on.set()
        await backups.create(DEVICE)  # the backup that the restores write back
        fake.go_on.clear()
        fake.contacts = 0
        yield fake
        fake.go_on.set()
    for dependency in services:
        app.dependency_overrides.pop(dependency, None)


@pytest.fixture
async def client():
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


def _post(client: AsyncClient, request: tuple) -> asyncio.Task:
    url, body, *method = request
    return asyncio.create_task(client.request(*(method or ["POST"]), url, json=body))


async def _assert_refused(client, speaker, request: tuple, code: str) -> None:
    contacts = speaker.contacts
    async with asyncio.timeout(2):  # not refused: it would wait at the speaker
        response = await _post(client, request)
    assert response.status_code == 409
    assert response.json()["code"] == code
    assert response.json()["type"] == "conflict"
    assert "success" not in response.json()
    assert speaker.contacts == contacts
    speaker.rebooted.assert_not_awaited()


@pytest.mark.parametrize("restore", RESTORES)
@pytest.mark.parametrize("refused", [*CHANGES, *RESTORES])
async def test_nothing_else_starts_while_a_restore_runs(
    client, speaker, restore, refused
):
    running = _post(client, RESTORES[restore])
    await speaker.wait_contacted()

    await _assert_refused(
        client,
        speaker,
        {**CHANGES, **RESTORES}[refused],
        "restore_already_running",
    )

    speaker.go_on.set()
    answer = await running
    assert answer.status_code == 200
    assert answer.json()["success"] is True


@pytest.mark.parametrize("restore", RESTORES)
@pytest.mark.parametrize("change", CHANGES)
async def test_no_restore_starts_while_a_change_runs(client, speaker, change, restore):
    running = _post(client, CHANGES[change])
    await speaker.wait_contacted()

    await _assert_refused(client, speaker, RESTORES[restore], "speaker_change_running")

    speaker.go_on.set()
    await running
    if change in RESTARTS:
        speaker.now += RESTART_GRACE_SECONDS
    answer = await _post(client, RESTORES[restore])  # free again
    assert answer.status_code == 200


@pytest.mark.parametrize("restore", RESTORES)
@pytest.mark.parametrize("restarted_by", [*RESTARTS, *RESTORES])
async def test_no_restore_starts_on_a_speaker_that_goes_down(
    client, speaker, restarted_by, restore
):
    """The restart command is answered at once, the speaker is away for longer."""
    speaker.go_on.set()
    answer = await _post(client, {**CHANGES, **RESTORES}[restarted_by])
    assert answer.status_code == 200
    speaker.rebooted.reset_mock()
    refusal = (client, speaker, RESTORES[restore], "speaker_change_running")

    await _assert_refused(*refusal)
    speaker.now += RESTART_GRACE_SECONDS - 1
    await _assert_refused(*refusal)
    # the setup goes on after its restart
    for change in ("finalize", "pair-account", "save preset"):
        assert (await _post(client, CHANGES[change])).status_code != 409

    speaker.now += 1
    assert (await _post(client, RESTORES[restore])).status_code == 200


@pytest.mark.parametrize("restore", RESTORES)
@pytest.mark.parametrize("failed", [*RESTARTS, *RESTORES])
async def test_a_restart_that_was_not_sent_leaves_no_hold(
    client, speaker, failed, restore
):
    speaker.go_on.set()
    speaker.rebooted.side_effect = OSError("refused")
    await _post(client, {**CHANGES, **RESTORES}[failed])
    speaker.rebooted.assert_awaited_once()

    speaker.rebooted.side_effect = None
    answer = await _post(client, RESTORES[restore])
    assert answer.status_code == 200
    assert answer.json()["success"] is True


async def test_changes_do_not_block_each_other(client, speaker):
    tasks = [_post(client, request) for request in CHANGES.values()]
    await speaker.wait_contacted(len(CHANGES))
    speaker.go_on.set()
    assert 409 not in [r.status_code for r in await asyncio.gather(*tasks)]


async def test_checks_stay_possible_while_a_restore_runs(client, speaker):
    running = _post(client, RESTORES["restore wizard"])
    await speaker.wait_contacted()

    with patch(
        "opencloudtouch.setup.wizard.step3_connectivity.check_ssh_port",
        AsyncMock(return_value=True),
    ):
        checked = await _post(
            client, (f"{SETUP}/wizard/check-ports", {"device_ip": IP, "timeout": 3})
        )
    played = await client.post(
        f"/api/devices/{DEVICE}/key", params={"key": "PRESET_1", "state": "both"}
    )
    assert played.status_code == 200
    listed = await client.get(f"/api/devices/{DEVICE}/backups")
    # answers without touching the speaker
    temporary = await _post(
        client,
        (
            f"{SETUP}/ssh/enable-permanent",
            {"ip": IP, "device_id": DEVICE, "make_permanent": False},
        ),
    )

    assert [r.status_code for r in (checked, listed, temporary)] == [200, 200, 200]
    speaker.go_on.set()
    await running


@pytest.mark.parametrize("restore", RESTORES)
async def test_a_restore_does_not_refuse_its_own_snapshot_and_restart(
    client, speaker, restore
):
    speaker.go_on.set()
    url, body = RESTORES[restore]
    answer = await _post(client, (url, body and {**body, "skip_snapshot": False}))

    result = answer.json()
    assert result["success"] is True
    assert result["device_rebooted"] is True
    assert {s["status"] for s in result["steps"]} <= {"completed", "skipped"}
    if body:
        assert result["steps"][0]["name"] == "pre_snapshot"
        assert result["steps"][0]["status"] == "completed"
    speaker.rebooted.assert_awaited_once_with(IP)


async def test_the_app_shares_one_lock(tmp_path, monkeypatch):
    """A service with a lock of its own would look locked and protect nothing."""
    monkeypatch.setenv("OCT_MOCK_MODE", "true")
    monkeypatch.setenv("OCT_DB_PATH", str(tmp_path / "oct.db"))
    before = dict(app.state._state)
    try:
        async with lifespan(app):
            lock = app.state.speaker_lock
            assert lock._speakers is app.state.device_repo
            assert app.state.restore_service._speaker_lock is lock
            assert app.state.server_backup_service._speaker_lock is lock
    finally:
        app.state._state.clear()
        app.state._state.update(before)
