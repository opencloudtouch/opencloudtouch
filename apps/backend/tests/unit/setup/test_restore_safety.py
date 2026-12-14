"""Safe restore (Milestone 4, task 16; GAP-40 and GAP-01 in the restore path).

- Presets are restored through the speaker's own API: a Presets.xml written while BoseApp
  runs is re-persisted from BoseApp's memory on the firmware reboot (GAP-40).
- Config files come out of a backup into a temp folder, are validated and written atomically
  (a half-extracted override is the GAP-01 boot loop).
- A successful restore ends with sync + the firmware's sys reboot; a failed one does not reboot.
"""

from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
import respx

from opencloudtouch.setup.restore_models import RestoreStep, RestoreStepName, StepStatus
from opencloudtouch.setup.restore_service import RestoreService

_IP = "192.168.1.100"
_SPEAKER = f"http://{_IP}:8090"
_MOD = "opencloudtouch.setup.restore_service"

_PRESET_2 = (
    '<preset id="2" createdOn="1" updatedOn="1"><ContentItem source="LOCAL_INTERNET_RADIO" '
    'type="stationurl" location="http://radio/2" sourceAccount="" isPresetable="true">'
    "<itemName>Two</itemName></ContentItem></preset>"
)
_PRESET_5 = (
    _PRESET_2.replace('id="2"', 'id="5"')
    .replace("radio/2", "radio/5")
    .replace("Two", "Five")
)
_VALID_CFG = (
    "<SoundTouchSdkPrivateCfg><margeServerUrl>https://streaming.bose.com</margeServerUrl>"
    "<statsServerUrl>https://events.api.bosecm.com</statsServerUrl>"
    "<swUpdateUrl>https://worldwide.bose.com/updates/soundtouch</swUpdateUrl>"
    "<bmxRegistryUrl>https://content.api.bose.io/bmx/registry/v1/services</bmxRegistryUrl>"
    "<usePandoraProductionServer>true</usePandoraProductionServer>"
    "<isZeroconfEnabled>true</isZeroconfEnabled>"
    "<saveMargeCustomerReport>false</saveMargeCustomerReport>"
    "</SoundTouchSdkPrivateCfg>"
)


def _ssh(outputs: dict[str, tuple[str, int]] | None = None) -> AsyncMock:
    """SSH mock answering by command substring; unknown commands succeed with no output."""
    ssh = AsyncMock()
    ssh.host = _IP

    async def execute(cmd, **_):
        for needle, (out, code) in (outputs or {}).items():
            if needle in cmd:
                return MagicMock(output=out, exit_code=code, success=code == 0)
        return MagicMock(output="", exit_code=0, success=True)

    ssh.execute = AsyncMock(side_effect=execute)
    return ssh


def _commands(ssh: AsyncMock) -> list[str]:
    return [str(c.args[0]) for c in ssh.execute.call_args_list]


class TestPresetsThroughTheSpeakerApi:
    @pytest.mark.asyncio
    @respx.mock
    async def test_clean_removes_each_preset_and_writes_no_file(self):
        respx.get(f"{_SPEAKER}/presets").mock(
            return_value=httpx.Response(
                200, text=f"<presets>{_PRESET_2}{_PRESET_5}</presets>"
            )
        )
        remove = respx.post(f"{_SPEAKER}/removePreset").mock(
            return_value=httpx.Response(200, text="<presets />")
        )
        ssh = _ssh()

        step = await RestoreService()._restore_presets(ssh, restore_type="clean")

        assert step.status == StepStatus.COMPLETED
        bodies = sorted(c.request.content.decode() for c in remove.calls)
        assert bodies == ['<preset id="2"/>', '<preset id="5"/>']
        assert not any("Presets.xml" in c for c in _commands(ssh))

    @pytest.mark.asyncio
    @respx.mock
    async def test_backup_stores_the_backed_up_slots_and_clears_the_others(self):
        respx.get(f"{_SPEAKER}/presets").mock(
            return_value=httpx.Response(200, text=f"<presets>{_PRESET_5}</presets>")
        )
        store = respx.post(f"{_SPEAKER}/storePreset").mock(
            return_value=httpx.Response(200, text="<presets/>")
        )
        remove = respx.post(f"{_SPEAKER}/removePreset").mock(
            return_value=httpx.Response(200, text="<presets/>")
        )
        ssh = _ssh({"cat /tmp/oct-restore/": (f"<presets>{_PRESET_2}</presets>", 0)})
        backup = {
            "files": [{"volume_type": "persistent", "file_path": "/media/sda1/nv.tar"}]
        }

        step = await RestoreService()._restore_presets(
            ssh, restore_type="backup", backup_set=backup
        )

        assert step.status == StepStatus.COMPLETED
        stored = store.calls.last.request.content.decode()
        assert stored.startswith('<preset id="2">')
        assert "http://radio/2" in stored
        assert [c.request.content.decode() for c in remove.calls] == [
            '<preset id="5"/>'
        ]
        assert not any("> /mnt/nv" in c for c in _commands(ssh))

    @pytest.mark.asyncio
    @respx.mock
    async def test_unreachable_speaker_fails_the_step(self):
        respx.get(f"{_SPEAKER}/presets").mock(side_effect=httpx.ConnectError("down"))

        step = await RestoreService()._restore_presets(_ssh(), restore_type="clean")

        assert step.status == StepStatus.FAILED


class TestConfigFromBackupIsValidatedAndAtomic:
    _BACKUP = {
        "files": [{"volume_type": "persistent", "file_path": "/media/sda1/nv.tar"}]
    }

    @pytest.mark.asyncio
    async def test_valid_override_is_written_atomically(self):
        ssh = _ssh(
            {
                "cat /tmp/oct-restore/mnt/nv/OverrideSdkPrivateCfg.xml": (
                    _VALID_CFG,
                    0,
                ),
                "nv/SoundTouchSdkPrivateCfg.xml 2>": ("", 1),  # not in this backup
            }
        )
        with patch(f"{_MOD}._write_file_atomic", new_callable=AsyncMock) as write:
            step = await RestoreService()._restore_config(ssh, "backup", self._BACKUP)

        assert step.status == StepStatus.COMPLETED, step.error
        write.assert_any_await(ssh, "/mnt/nv/OverrideSdkPrivateCfg.xml", _VALID_CFG)
        # extracted into a temp folder, never in place onto the live file
        assert not any("-C / " in c for c in _commands(ssh))

    @pytest.mark.asyncio
    async def test_invalid_override_is_not_written(self):
        ssh = _ssh(
            {"cat /tmp/oct-restore/mnt/nv/OverrideSdkPrivateCfg.xml": ("<broken", 0)}
        )
        with patch(f"{_MOD}._write_file_atomic", new_callable=AsyncMock) as write:
            step = await RestoreService()._restore_config(ssh, "backup", self._BACKUP)

        assert step.status == StepStatus.FAILED
        assert all(
            call.args[1] != "/mnt/nv/OverrideSdkPrivateCfg.xml"
            for call in write.await_args_list
        )

    @pytest.mark.asyncio
    async def test_override_missing_from_backup_is_removed(self):
        ssh = _ssh({"tar ": ("", 1)})  # the member is not in the archive
        with patch(f"{_MOD}._write_file_atomic", new_callable=AsyncMock):
            step = await RestoreService()._restore_config(ssh, "backup", self._BACKUP)

        assert step.status == StepStatus.COMPLETED
        assert "rm -f /mnt/nv/OverrideSdkPrivateCfg.xml" in _commands(ssh)


class TestRestoreEndsWithAFirmwareReboot:
    @staticmethod
    def _ctx(ssh):
        ctx = AsyncMock()
        ctx.__aenter__.return_value = ssh
        ctx.__aexit__.return_value = False
        return ctx

    @pytest.mark.asyncio
    async def test_successful_restore_reboots(self):
        ssh = _ssh()
        service = RestoreService()
        ok = MagicMock(status=StepStatus.COMPLETED)
        with (
            patch(f"{_MOD}.ssh_operation", side_effect=lambda *a, **k: self._ctx(ssh)),
            patch.object(service, "_restore_presets", AsyncMock(return_value=ok)),
            patch(f"{_MOD}.sys_reboot", new_callable=AsyncMock) as reboot,
        ):
            result = await service.execute_restore(
                _IP, "ABC", "clean", skip_snapshot=True
            )

        assert result.success is True
        assert result.device_rebooted is True
        assert result.steps[-1].name == RestoreStepName.REBOOT
        reboot.assert_awaited_once_with(_IP)

    @pytest.mark.asyncio
    async def test_failed_restore_does_not_reboot(self):
        ssh = _ssh({"cat /etc/hosts": ("", 1)})  # the hosts step fails
        service = RestoreService()
        ok = MagicMock(status=StepStatus.COMPLETED)
        with (
            patch(f"{_MOD}.ssh_operation", side_effect=lambda *a, **k: self._ctx(ssh)),
            patch.object(service, "_restore_presets", AsyncMock(return_value=ok)),
            patch(f"{_MOD}.sys_reboot", new_callable=AsyncMock) as reboot,
        ):
            result = await service.execute_restore(
                _IP, "ABC", "clean", skip_snapshot=True
            )

        assert result.success is False
        assert result.device_rebooted is False
        reboot.assert_not_awaited()


class TestRestoreStepsAreRecorded:
    @pytest.mark.asyncio
    async def test_each_step_and_the_reboot_land_in_the_audit_log(self):
        ssh = _ssh()
        audit = AsyncMock()
        service = RestoreService(audit_repo=audit)
        ok = RestoreStep(name=RestoreStepName.PRESETS, status=StepStatus.COMPLETED)
        ctx = TestRestoreEndsWithAFirmwareReboot._ctx
        with (
            patch(f"{_MOD}.ssh_operation", side_effect=lambda *a, **k: ctx(ssh)),
            patch.object(service, "_restore_presets", AsyncMock(return_value=ok)),
            patch(f"{_MOD}.sys_reboot", new_callable=AsyncMock),
        ):
            await service.execute_restore(_IP, "ABC", "clean", skip_snapshot=True)

        events = [c.kwargs["event"] for c in audit.add_entry.await_args_list]
        assert events[0] == "started"
        assert "presets:completed" in events
        assert events[-1] == "reboot:completed"
        assert {c.kwargs["category"] for c in audit.add_entry.await_args_list} == {
            "restore_operation"
        }

    @pytest.mark.asyncio
    async def test_a_failing_audit_log_never_breaks_the_restore(self):
        ssh = _ssh()
        audit = AsyncMock()
        audit.add_entry.side_effect = RuntimeError("db locked")
        service = RestoreService(audit_repo=audit)
        ok = MagicMock(status=StepStatus.COMPLETED)
        ctx = TestRestoreEndsWithAFirmwareReboot._ctx
        with (
            patch(f"{_MOD}.ssh_operation", side_effect=lambda *a, **k: ctx(ssh)),
            patch.object(service, "_restore_presets", AsyncMock(return_value=ok)),
            patch(f"{_MOD}.sys_reboot", new_callable=AsyncMock),
        ):
            result = await service.execute_restore(
                _IP, "ABC", "clean", skip_snapshot=True
            )

        assert result.success is True
