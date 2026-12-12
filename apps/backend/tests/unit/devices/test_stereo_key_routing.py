"""Transport keys of a stereo pair go to the master the speaker reports (GAP-44)."""

from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest

from opencloudtouch.devices.client import SHUFFLE_REPEAT_KEYS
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
def service(pairs, network, devices, pressed):
    def device_client(base_url):
        ip = base_url.removeprefix("http://").split(":")[0]
        client = AsyncMock()
        client.press_key.side_effect = lambda key, _state: pressed.append((ip, key))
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

    @pytest.mark.parametrize("key", ["PRESET_1", "POWER", "MUTE", "VOLUME_UP"])
    async def test_other_keys_stay_on_the_requested_speaker(
        self, service, network, pressed, key
    ):
        report_master(network, RIGHT)

        await service.press_key(LEFT, key)

        assert pressed == [(IPS[LEFT], key)]
        assert network.speakers[IPS[LEFT]].calls == []
