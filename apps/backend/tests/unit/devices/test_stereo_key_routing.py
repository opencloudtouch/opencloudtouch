"""Keys of a stereo pair follow the master the speaker reports (GAP-44)."""

from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest

from opencloudtouch.core.exceptions import (
    CodedApiError,
    DeviceCommandRejectedError,
)
from opencloudtouch.devices.client import SHUFFLE_REPEAT_KEYS, ContentItem
from opencloudtouch.devices.service import DeviceService
from opencloudtouch.stereo_pairs.group_client import GroupState
from opencloudtouch.stereo_pairs.mock_group_client import InMemorySpeakerNetwork
from opencloudtouch.stereo_pairs.repository import StereoPairRepository

LEFT, RIGHT, SINGLE = "L1", "R1", "S1"
IPS = {LEFT: "192.0.2.1", RIGHT: "192.0.2.2", SINGLE: "192.0.2.3"}
TRANSPORT = (
    "PLAY",
    "PAUSE",
    "PLAY_PAUSE",
    "STOP",
    "NEXT_TRACK",
    "PREV_TRACK",
    *SHUFFLE_REPEAT_KEYS,
)
LEFT_PRESET = ContentItem("LOCAL_INTERNET_RADIO", "/left3", "", "Left 3", "stationurl")


@pytest.fixture
async def pairs(tmp_path):
    repository = StereoPairRepository(str(tmp_path / "pairs.db"))
    await repository.initialize()
    await repository.create_pair("Office", LEFT, LEFT, RIGHT)
    yield repository
    await repository.close()


@pytest.fixture
def network():
    net = InMemorySpeakerNetwork()
    for device_id, ip in IPS.items():
        net.add(ip, device_id)
    return net


@pytest.fixture
def devices():
    return {i: SimpleNamespace(device_id=i, ip=ip) for i, ip in IPS.items()}


@pytest.fixture
def pressed():
    """(ip, key) of every key that reached a speaker."""
    return []


@pytest.fixture
def speaker():
    """What every speaker answers: source, volume, preset 3 and its /select error."""
    return SimpleNamespace(
        source="STANDBY",
        volume=7,  # of the pair
        volumes={},  # of a speaker that differs from the pair
        presets={3: LEFT_PRESET},
        rejects=None,
    )


@pytest.fixture
def selected():
    """(ip, item) of every /select that reached a speaker."""
    return []


@pytest.fixture
def service(pairs, network, devices, pressed, speaker, selected):
    def device_client(base_url):
        ip = base_url.removeprefix("http://").split(":")[0]
        client = AsyncMock()

        def press(key, _state):
            speaker.volume = 10  # the firmware's turn-on volume
            pressed.append((ip, key))

        client.press_key.side_effect = press
        client.get_volume.side_effect = lambda: SimpleNamespace(
            actual=speaker.volumes.get(ip, speaker.volume)
        )

        def set_volume(level):
            speaker.volume = level
            speaker.volumes.pop(ip, None)

        client.set_volume.side_effect = set_volume
        client.get_now_playing.side_effect = lambda: SimpleNamespace(
            source=speaker.source
        )
        client.get_preset_item.side_effect = speaker.presets.get

        def select(item):
            if speaker.rejects:
                raise speaker.rejects
            speaker.volume = 10
            # the other speaker joins late: the volume set on the master misses it
            speaker.volumes[IPS[LEFT]] = 10
            selected.append((ip, item))

        client.select_content_item.side_effect = select
        return client

    device_repo = AsyncMock()
    device_repo.get_by_device_id.side_effect = devices.get
    module = "opencloudtouch.devices.service"
    with (
        patch(f"{module}.get_device_client", device_client),
        patch(f"{module}.get_group_client", network.client),
    ):
        yield DeviceService(device_repo, AsyncMock(), AsyncMock(), pairs)


def report_master(network, master_id):
    for device_id in (LEFT, RIGHT):
        network.speakers[IPS[device_id]].group = GroupState(
            "1", "Office", master_id, {LEFT: "LEFT", RIGHT: "RIGHT"}
        )


@pytest.mark.asyncio
class TestStereoKeyRouting:
    @pytest.mark.parametrize("key", TRANSPORT)
    async def test_moved_master_gets_the_transport_key(
        self, service, network, pressed, key
    ):
        report_master(network, RIGHT)

        await service.press_key(LEFT, key)

        assert pressed == [(IPS[RIGHT], key)]

    async def test_send_key_follows_the_moved_master(self, service, network, pressed):
        report_master(network, RIGHT)

        await service.send_key(LEFT, "PAUSE")

        assert [ip for ip, _key in pressed] == [IPS[RIGHT]]

    async def test_unchanged_master_gets_the_key_after_one_group_read(
        self, service, network, pressed
    ):
        report_master(network, LEFT)

        await service.press_key(LEFT, "PLAY_PAUSE")

        assert pressed == [(IPS[LEFT], "PLAY_PAUSE")]
        assert network.speakers[IPS[LEFT]].calls == ["get_group"]

    async def test_unreadable_group_falls_back_to_the_requested_speaker(
        self, service, network, pressed
    ):
        report_master(network, RIGHT)
        network.speakers[IPS[LEFT]].reachable = False

        await service.press_key(LEFT, "PLAY_PAUSE")

        assert pressed == [(IPS[LEFT], "PLAY_PAUSE")]
        assert network.speakers[IPS[LEFT]].calls == ["get_group"]

    @pytest.mark.parametrize("master_id", [SINGLE, None])
    async def test_foreign_or_missing_master_falls_back_to_the_requested_speaker(
        self, service, network, pressed, master_id
    ):
        if master_id:
            report_master(network, master_id)

        await service.press_key(LEFT, "PLAY_PAUSE")

        assert pressed == [(IPS[LEFT], "PLAY_PAUSE")]
        assert network.speakers[IPS[LEFT]].calls == ["get_group"]

    async def test_master_unknown_to_oct_falls_back_to_the_requested_speaker(
        self, service, network, devices, pressed
    ):
        report_master(network, RIGHT)
        del devices[RIGHT]

        await service.press_key(LEFT, "PLAY_PAUSE")

        assert pressed == [(IPS[LEFT], "PLAY_PAUSE")]

    async def test_unpaired_speaker_makes_no_group_request(
        self, service, network, pressed
    ):
        await service.press_key(SINGLE, "PLAY_PAUSE")

        assert pressed == [(IPS[SINGLE], "PLAY_PAUSE")]
        assert all(speaker.calls == [] for speaker in network.speakers.values())

    async def test_pending_pair_makes_no_group_request(
        self, service, pairs, network, pressed
    ):
        pair = await pairs.get_by_device(LEFT)
        await pairs.set_status(pair.id, "pending")

        await service.press_key(LEFT, "PLAY_PAUSE")

        assert pressed == [(IPS[LEFT], "PLAY_PAUSE")]
        assert network.speakers[IPS[LEFT]].calls == []

    @pytest.mark.parametrize("key", ["POWER", "MUTE", "VOLUME_UP"])
    async def test_other_keys_stay_on_the_requested_speaker(
        self, service, network, pressed, key
    ):
        report_master(network, RIGHT)

        await service.press_key(LEFT, key)

        assert pressed == [(IPS[LEFT], key)]
        assert network.speakers[IPS[LEFT]].calls == []


@pytest.mark.asyncio
class TestStereoPresetStart:
    """In standby the speaker passes only the slot number on, and its master plays its
    own preset of that slot (hardware T61)."""

    async def test_standby_pair_plays_the_requested_speakers_preset_on_the_master(
        self, service, network, pressed, selected
    ):
        report_master(network, RIGHT)

        await service.press_key(LEFT, "PRESET_3")

        assert selected == [(IPS[RIGHT], LEFT_PRESET)]
        assert pressed == []

    async def test_start_keeps_the_volume_the_pair_had_in_standby(
        self, service, network, speaker
    ):
        report_master(network, RIGHT)

        await service.press_key(LEFT, "PRESET_3")

        assert speaker.volume == 7
        assert speaker.volumes == {}

    async def test_running_pair_keeps_the_key(
        self, service, network, speaker, pressed, selected
    ):
        report_master(network, RIGHT)
        speaker.source = "TUNEIN"

        await service.press_key(LEFT, "PRESET_3")

        assert pressed == [(IPS[LEFT], "PRESET_3")]
        assert selected == []

    async def test_unmoved_master_keeps_the_key(
        self, service, network, pressed, selected
    ):
        report_master(network, LEFT)

        await service.press_key(LEFT, "PRESET_3")

        assert pressed == [(IPS[LEFT], "PRESET_3")]
        assert selected == []

    async def test_empty_slot_keeps_the_key(self, service, network, pressed, selected):
        report_master(network, RIGHT)

        await service.press_key(LEFT, "PRESET_4")

        assert pressed == [(IPS[LEFT], "PRESET_4")]
        assert selected == []

    async def test_unpaired_speaker_keeps_the_key(
        self, service, network, pressed, selected
    ):
        await service.press_key(SINGLE, "PRESET_3")

        assert pressed == [(IPS[SINGLE], "PRESET_3")]
        assert selected == []

    async def test_refused_preset_is_reported_and_no_other_station_starts(
        self, service, network, speaker, pressed
    ):
        report_master(network, RIGHT)
        speaker.rejects = DeviceCommandRejectedError(IPS[RIGHT], "1005")

        with pytest.raises(CodedApiError) as error:
            await service.press_key(LEFT, "PRESET_3")

        assert error.value.status_code == 502
        assert pressed == []
