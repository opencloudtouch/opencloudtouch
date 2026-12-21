"""Speaker settings: stored support (probe once), read-back writes, repository."""

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from opencloudtouch.core.exceptions import (
    CodedApiError,
    DeviceCommandRejectedError,
    DeviceConnectionError,
    DeviceNotFoundError,
    DomainValidationError,
)
from opencloudtouch.devices.services.speaker_settings import SpeakerSettingsService
from opencloudtouch.devices.settings_client import SpeakerSettingsClient
from opencloudtouch.devices.settings_models import (
    LevelRange,
    SettingsSupport,
    SettingsValues,
    StoredSupport,
)
from opencloudtouch.devices.settings_support_repository import (
    SpeakerSettingsSupportRepository,
)

NOW = datetime(2026, 12, 20, 14, 0, tzinfo=timezone.utc)
SUPPORT = SettingsSupport(
    language=True,
    clock_display=True,
    clock_time=True,
    auto_standby=True,
    bass=LevelRange(minimum=-9, maximum=0),
    treble=LevelRange(minimum=-100, maximum=100, step=25),
    audio_modes=["AUDIO_MODE_NORMAL", "AUDIO_MODE_DIALOG"],
    bluetooth=True,
)


class FakeClient(SpeakerSettingsClient):
    def __init__(self, support=SUPPORT, apply=True):
        self.support = support
        self.apply = apply
        self.values = SettingsValues(
            language=2,
            clock_display=True,
            clock_format="24",
            clock_time="2026-12-20T13:00:00",
            auto_standby=True,
            bass=0,
            treble=0,
            audio_mode="AUDIO_MODE_NORMAL",
        )
        self.probes = 0
        self.calls: list[tuple] = []
        self.offline = False
        self.reject = False

    async def probe(self):
        self.probes += 1
        if self.offline:
            raise DeviceConnectionError("10.0.0.1")
        return self.support

    async def read(self, support):
        if self.offline:
            raise DeviceConnectionError("10.0.0.1")
        return self.values.model_copy()

    def _set(self, **changes):
        if self.reject:
            raise DeviceCommandRejectedError("10.0.0.1", "1019")
        self.calls.append(tuple(changes.items()))
        if self.apply:
            self.values = self.values.model_copy(update=changes)

    async def set_language(self, value):
        self._set(language=value)

    async def set_clock_display(self, enabled, fmt):
        changes = {}
        if enabled is not None:
            changes["clock_display"] = enabled
        if fmt is not None:
            changes["clock_format"] = fmt
        self._set(**changes)

    async def set_clock_time(self, now):
        self._set(clock_time=now.replace(tzinfo=None).isoformat())

    async def set_auto_standby(self, enabled):
        self._set(auto_standby=enabled)

    async def set_level(self, control, value):
        self._set(**{control: value})

    async def set_audio_mode(self, mode):
        self._set(audio_mode=mode)

    async def enter_bluetooth_pairing(self):
        self._set(pairing=True)

    async def clear_bluetooth_paired(self):
        self._set(cleared=True)


class Devices:
    async def get_by_device_id(self, device_id):
        if device_id != "A":
            return None
        return SimpleNamespace(device_id="A", ip="10.0.0.1", model="SoundTouch 30")


@pytest.fixture
async def repo(tmp_path):
    repository = SpeakerSettingsSupportRepository(tmp_path / "oct.db")
    await repository.initialize()
    yield repository
    await repository.close()


@pytest.fixture
def client():
    return FakeClient()


@pytest.fixture
def service(repo, client):
    return SpeakerSettingsService(
        repo, Devices(), client_factory=lambda ip, model: client, clock=lambda: NOW
    )


async def test_repository_round_trip(repo):
    assert await repo.get("A") is None
    stored = StoredSupport(device_id="A", support=SUPPORT, probed_at=NOW)
    await repo.save(stored)
    assert await repo.get("A") == stored
    await repo.delete("A")
    assert await repo.get("A") is None


async def test_the_support_is_probed_once_and_stored(service, client, repo):
    first = await service.get("A")
    second = await service.get("A")
    assert client.probes == 1
    assert first.support == SUPPORT == second.support
    assert first.reachable and first.values.language == 2
    assert (await repo.get("A")).probed_at == NOW


async def test_refresh_probes_again(service, client):
    await service.get("A")
    await service.get("A", refresh=True)
    assert client.probes == 2


async def test_an_unknown_device_is_not_found(service):
    with pytest.raises(DeviceNotFoundError):
        await service.get("B")


async def test_an_offline_speaker_without_stored_support_raises(service, client):
    client.offline = True
    with pytest.raises(DeviceConnectionError):
        await service.get("A")


async def test_a_probe_cut_short_by_an_offline_speaker_is_not_stored(
    service, client, repo
):
    client.offline = True
    with pytest.raises(DeviceConnectionError):
        await service.get("A")
    assert await repo.get("A") is None
    client.offline = False
    await service.get("A")
    assert client.probes == 2


async def test_an_offline_speaker_keeps_its_stored_support(service, client):
    await service.get("A")
    client.offline = True
    result = await service.get("A")
    assert result.reachable is False
    assert result.support == SUPPORT
    assert result.values == SettingsValues()


async def test_any_language_is_written_and_read_back(service, client):
    result = await service.set_language("A", 22)
    assert result.values.language == 22
    with pytest.raises(DomainValidationError):
        await service.set_language("A", 0)
    with pytest.raises(DomainValidationError):
        await service.set_language("A", 14)


async def test_a_value_the_speaker_does_not_take_is_reported(repo):
    client = FakeClient(apply=False)
    service = SpeakerSettingsService(
        repo, Devices(), lambda ip, model: client, lambda: NOW
    )
    with pytest.raises(CodedApiError) as raised:
        await service.set_language("A", 5)
    assert raised.value.status_code == 502
    assert raised.value.code == "speaker_setting_not_applied"


async def test_a_rejected_value_is_reported_as_not_applied(service, client):
    client.reject = True
    with pytest.raises(CodedApiError) as raised:
        await service.set_auto_standby("A", False)
    assert raised.value.status_code == 502


async def test_unsupported_settings_are_refused(repo):
    client = FakeClient(support=SettingsSupport(language=True))
    service = SpeakerSettingsService(
        repo, Devices(), lambda ip, model: client, lambda: NOW
    )
    for call in (
        service.set_auto_standby("A", True),
        service.set_clock_display("A", True, None),
        service.sync_clock_time("A"),
        service.set_clock_time("A", datetime(2026, 12, 24, 18, 30)),
        service.set_level("A", "balance", 1),
        service.set_audio_mode("A", "AUDIO_MODE_DIALOG"),
        service.enter_bluetooth_pairing("A"),
    ):
        with pytest.raises(CodedApiError) as raised:
            await call
        assert raised.value.status_code == 409
    assert client.calls == []


async def test_clock_display_and_format(service):
    result = await service.set_clock_display("A", False, "12")
    assert (result.values.clock_display, result.values.clock_format) == (False, "12")
    with pytest.raises(DomainValidationError):
        await service.set_clock_display("A", None, None)


async def test_clock_sync_uses_oct_time(service, client):
    result = await service.sync_clock_time("A")
    assert result.values.clock_time == "2026-12-20T14:00:00"


async def test_clock_sync_that_did_not_take_is_reported(repo):
    client = FakeClient(apply=False)
    service = SpeakerSettingsService(
        repo, Devices(), lambda ip, model: client, lambda: NOW + timedelta(hours=3)
    )
    with pytest.raises(CodedApiError):
        await service.sync_clock_time("A")
    client.values.clock_time = None
    with pytest.raises(CodedApiError):
        await service.sync_clock_time("A")


async def test_manual_clock_time_is_written_and_read_back(service, client):
    result = await service.set_clock_time("A", datetime(2026, 12, 24, 18, 30))
    assert result.values.clock_time == "2026-12-24T18:30:00"
    assert client.calls[-1] == (("clock_time", "2026-12-24T18:30:00"),)


async def test_manual_clock_time_with_a_zone_is_taken_as_that_instant(service):
    # 17:30 UTC is a definite instant: the speaker gets it in OCT's local time
    aware = datetime(2026, 12, 24, 17, 30, tzinfo=timezone.utc)
    result = await service.set_clock_time("A", aware)
    expected = aware.astimezone().replace(tzinfo=None).isoformat()
    assert result.values.clock_time == expected


async def test_manual_clock_time_outside_the_speakers_range_is_refused(service, client):
    for value in (datetime(1999, 12, 31, 23, 59), datetime(2100, 1, 1, 0, 0)):
        with pytest.raises(DomainValidationError):
            await service.set_clock_time("A", value)
    assert client.calls == []


async def test_manual_clock_time_that_did_not_take_is_reported(repo):
    client = FakeClient(apply=False)
    service = SpeakerSettingsService(
        repo, Devices(), lambda ip, model: client, lambda: NOW
    )
    with pytest.raises(CodedApiError) as raised:
        await service.set_clock_time("A", datetime(2026, 12, 24, 18, 30))
    assert raised.value.status_code == 502


async def test_levels_are_checked_against_the_speakers_range(service):
    assert (await service.set_level("A", "bass", -4)).values.bass == -4
    assert (await service.set_level("A", "treble", 50)).values.treble == 50
    with pytest.raises(DomainValidationError):
        await service.set_level("A", "bass", 3)
    with pytest.raises(DomainValidationError):
        await service.set_level("A", "treble", 10)


async def test_audio_mode(service):
    result = await service.set_audio_mode("A", "AUDIO_MODE_DIALOG")
    assert result.values.audio_mode == "AUDIO_MODE_DIALOG"
    with pytest.raises(DomainValidationError):
        await service.set_audio_mode("A", "AUDIO_MODE_PARTY")


async def test_auto_standby(service):
    assert (await service.set_auto_standby("A", False)).values.auto_standby is False


async def test_bluetooth_actions(service, client):
    await service.enter_bluetooth_pairing("A")
    await service.clear_bluetooth_paired("A")
    assert client.calls == [(("pairing", True),), (("cleared", True),)]
    client.reject = True
    with pytest.raises(CodedApiError):
        await service.clear_bluetooth_paired("A")
