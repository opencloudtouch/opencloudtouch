"""Play now and play recent (spec "Play now from the dialog", B1 and B3)."""

import asyncio
import base64
import json
from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
from defusedxml import ElementTree
from fastapi.testclient import TestClient

from opencloudtouch.core import error_codes
from opencloudtouch.core.dependencies import get_play_service, get_recents_service
from opencloudtouch.core.exceptions import (
    DeviceCommandRejectedError,
    DeviceConnectionError,
)
from opencloudtouch.devices.client import ContentItem, SpeakerSource
from opencloudtouch.devices.client_adapter import BoseDeviceClientAdapter
from opencloudtouch.devices.mock_client import MockDeviceClient
from opencloudtouch.devices.services.play_service import (
    PlayService,
    dlna_item,
    radio_item,
)
from opencloudtouch.main import app
from opencloudtouch.recents.models import RecentPlay

DEVICE = "AABBCC112233"
UDN = "4D696E69-0000-0000-0000-00000000000A"
ACCOUNT = f"{UDN}/0"
STREAM = "https://stream.example.org/live.mp3"
ORION = (
    "http://oct.example:7777/core02/svc-bmx-adapter-orion/prod/orion/station?data=e30="
)
ERRORS = (
    '<errors deviceID="000000000000"><error value="1005" '
    'name="UNKNOWN_SOURCE_ERROR" severity="Unknown">1005</error></errors>'
)


def _orion_data(location: str) -> dict:
    return json.loads(
        base64.urlsafe_b64decode(parse_qs(urlparse(location).query)["data"][0])
    )


# ---- ContentItem build per source ----


@pytest.mark.parametrize(
    "stream_url",
    [
        STREAM,  # RadioBrowser
        "http://tunein.example/stream/s1234",  # TuneIn (resolved stream)
        "http://192.0.2.10:8000/stream",  # user stream URL
    ],
)
def test_radio_item_uses_the_station_descriptor_like_presets(stream_url):
    item = radio_item("Example FM", stream_url, "https://logo.example/x.png")

    assert (item.source, item.source_account, item.item_type) == (
        "LOCAL_INTERNET_RADIO",
        "",
        "stationurl",
    )
    assert "/core02/svc-bmx-adapter-orion/prod/orion/station?data=" in item.location
    assert _orion_data(item.location) == {
        "streamUrl": stream_url,
        "name": "Example FM",
        "imageUrl": "https://logo.example/x.png",
    }


def test_radio_item_without_logo_has_empty_image():
    assert _orion_data(radio_item("X", STREAM, None).location)["imageUrl"] == ""


def test_dlna_folder_location_is_the_object_id():
    item = dlna_item(ACCOUNT, "55810", True, "Album")
    assert item == ContentItem("STORED_MUSIC", "55810", ACCOUNT, "Album", "")


def test_dlna_track_location_has_the_track_suffix():
    assert dlna_item(ACCOUNT, "55811", False, "Song").location == "55811 TRACK"


# ---- adapter /select ----


def _response(text: str = "", status: int = 200) -> httpx.Response:
    return httpx.Response(status, text=text, request=httpx.Request("POST", "http://x"))


@pytest.fixture
def adapter():
    with patch("opencloudtouch.devices.client_adapter.SoundTouchDevice"):
        return BoseDeviceClientAdapter("http://192.0.2.50:8090")


@pytest.fixture
def http():
    with patch("httpx.AsyncClient") as cls:
        client = AsyncMock()
        client.__aenter__.return_value = client
        cls.return_value = client
        yield client


async def test_adapter_posts_the_content_item_to_select(adapter, http):
    http.post.return_value = _response("<status>/select</status>")

    await adapter.select_content_item(
        ContentItem("STORED_MUSIC", "55811 TRACK", ACCOUNT, "A & B")
    )

    assert http.post.call_args.args[0] == "http://192.0.2.50:8090/select"
    root = ElementTree.fromstring(http.post.call_args.kwargs["content"])
    assert root.tag == "ContentItem"
    assert root.attrib == {
        "source": "STORED_MUSIC",
        "sourceAccount": ACCOUNT,
        "location": "55811 TRACK",
        "type": "",
        "isPresetable": "true",
    }
    assert root.findtext("itemName") == "A & B"


@pytest.mark.parametrize(
    "text,status", [(ERRORS, 500), (ERRORS, 200), ("not xml", 500)]
)
async def test_adapter_speaker_error_is_a_rejection(adapter, http, text, status):
    http.post.return_value = _response(text, status)

    with pytest.raises(DeviceCommandRejectedError):
        await adapter.select_content_item(radio_item("X", STREAM, None))


async def test_adapter_transport_error_is_a_connection_error(adapter, http):
    http.post.side_effect = httpx.ConnectTimeout("timeout")

    with pytest.raises(DeviceConnectionError):
        await adapter.select_content_item(radio_item("X", STREAM, None))


# ---- mock client ----


@pytest.fixture
def mock_state():
    MockDeviceClient.reset_settings()
    yield
    MockDeviceClient.reset_settings()


async def test_mock_reports_the_selected_item_as_now_playing(mock_state):
    client = MockDeviceClient("AABBCC112233")
    await client.select_content_item(dlna_item(ACCOUNT, "55810", True, "Album"))

    playing = await client.get_now_playing()

    assert (playing.source, playing.state, playing.station_name) == (
        "STORED_MUSIC",
        "PLAY_STATE",
        "Album",
    )
    assert (playing.location, playing.source_account) == ("55810", ACCOUNT)


async def test_mock_standby_device_starts_playing(mock_state):
    client = MockDeviceClient("112233445566")
    assert (await client.get_now_playing()).source == "STANDBY"

    await client.select_content_item(radio_item("Example FM", STREAM, None))

    playing = await client.get_now_playing()
    assert (playing.source, playing.state) == ("LOCAL_INTERNET_RADIO", "PLAY_STATE")


# ---- service and routes ----


def _speaker(sources=None, select_error=None):
    client = MagicMock()
    client.get_source_list = AsyncMock(return_value=sources or [])
    client.select_content_item = AsyncMock(side_effect=select_error)
    client.close = AsyncMock()
    return client


def _ready(account=ACCOUNT, status="READY"):
    return [
        SpeakerSource("AUX", "AUX", "READY", "AUX"),
        SpeakerSource("STORED_MUSIC", account, status, "Server"),
    ]


def _service(client, recents=None, device=True, not_set_up=None):
    devices = MagicMock()
    devices.get_by_device_id = AsyncMock(
        return_value=SimpleNamespace(ip="192.0.2.50") if device else None
    )
    repo = MagicMock()
    repo.get_recents = AsyncMock(return_value=recents or [])
    return PlayService(
        devices,
        repo,
        client_factory=lambda url: client,
        not_set_up=not_set_up or AsyncMock(return_value=False),
        oct_base=AsyncMock(return_value="http://oct.example:7777"),
    )


@pytest.fixture
def api():
    holder = {}
    app.dependency_overrides[get_play_service] = lambda: holder["service"]

    def call(client, path, json=None, **kwargs):
        holder["service"] = _service(client, **kwargs)
        return TestClient(app).post(f"/api/devices/{DEVICE}/{path}", json=json)

    yield call
    app.dependency_overrides.pop(get_play_service, None)


RADIO = {"kind": "radio", "name": "Example FM", "stream_url": STREAM}
DLNA = {
    "kind": "dlna",
    "server_id": UDN.lower(),
    "object_id": "55811",
    "is_container": False,
    "name": "Song",
}


def test_play_radio_answers_202_with_the_selected_item(api):
    client = _speaker()
    response = api(client, "play", {**RADIO, "logo_url": "https://logo.example/x"})

    assert response.status_code == 202
    body = response.json()
    assert (body["device_id"], body["source"], body["name"]) == (
        DEVICE,
        "LOCAL_INTERNET_RADIO",
        "Example FM",
    )
    sent = client.select_content_item.await_args.args[0]
    assert body["location"] == sent.location
    assert _orion_data(sent.location)["streamUrl"] == STREAM
    client.close.assert_awaited_once()


def test_play_dlna_uses_the_speakers_account_spelling(api):
    client = _speaker(_ready())
    response = api(client, "play", DLNA)

    assert response.status_code == 202
    assert response.json()["location"] == "55811 TRACK"
    sent = client.select_content_item.await_args.args[0]
    assert sent == ContentItem("STORED_MUSIC", "55811 TRACK", ACCOUNT, "Song", "")


def test_play_dlna_folder(api):
    client = _speaker(_ready())
    response = api(client, "play", {**DLNA, "is_container": True})
    assert response.json()["location"] == "55811"


@pytest.mark.parametrize("sources", [[], _ready(status="UNAVAILABLE")])
def test_play_dlna_unregistered_server_is_404(api, sources):
    client = _speaker(sources)
    response = api(client, "play", DLNA)

    assert response.status_code == 404
    assert response.json()["code"] == error_codes.DLNA_SERVER_NOT_FOUND
    client.select_content_item.assert_not_awaited()


def test_speaker_error_answer_is_502_without_speaker_text(api):
    client = _speaker(select_error=DeviceCommandRejectedError("192.0.2.50", "1005"))
    response = api(client, "play", RADIO)

    assert response.status_code == 502
    assert response.json()["code"] == error_codes.PLAY_FAILED
    assert "1005" not in response.text


def test_refused_play_on_a_speaker_not_set_up_names_it(api):
    """Only a refused play reads the speaker's margeURL, once."""
    check = AsyncMock(return_value=True)
    client = _speaker(select_error=DeviceCommandRejectedError("192.0.2.50", "1005"))
    response = api(client, "play", RADIO, not_set_up=check)

    assert response.status_code == 502
    assert response.json()["code"] == error_codes.SPEAKER_NOT_SET_UP
    check.assert_awaited_once_with("192.0.2.50")


def test_refused_play_recent_on_a_speaker_not_set_up_names_it(api):
    client = _speaker(select_error=DeviceCommandRejectedError("192.0.2.50"))
    recents = [_recent("LOCAL_INTERNET_RADIO", ORION)]
    response = api(
        client, "play-recent", recents=recents, not_set_up=AsyncMock(return_value=True)
    )
    assert response.json()["code"] == error_codes.SPEAKER_NOT_SET_UP


def test_accepted_play_does_not_read_the_margeurl(api):
    check = AsyncMock(return_value=True)
    response = api(_speaker(), "play", RADIO, not_set_up=check)

    assert response.status_code == 202
    check.assert_not_awaited()


def test_play_on_a_pair_goes_to_its_current_master():
    """The other speaker wakes the pair but plays its last item (GAP-44, hardware)."""
    speakers = {"LEFT1": "192.0.2.50", "RIGHT1": "192.0.2.51"}
    devices = MagicMock()
    devices.get_by_device_id = AsyncMock(
        side_effect=lambda i: SimpleNamespace(ip=speakers[i])
    )
    repo = MagicMock()
    repo.get_recents = AsyncMock(
        return_value=[
            RecentPlay(
                device_id="LEFT1",
                name="FM",
                source="LOCAL_INTERNET_RADIO",
                location=ORION,
            )
        ]
    )
    urls = []
    service = PlayService(
        devices,
        repo,
        client_factory=lambda url: urls.append(url) or _speaker(),
        pair_master=AsyncMock(return_value="RIGHT1"),
    )

    asyncio.run(service.play_radio("LEFT1", "FM", STREAM, None))
    asyncio.run(service.play_recent("LEFT1"))

    assert urls == ["http://192.0.2.51:8090"] * 2
    repo.get_recents.assert_awaited_once_with("LEFT1")


def test_unreachable_speaker_is_503(api):
    client = _speaker(select_error=DeviceConnectionError("192.0.2.50", "timeout"))
    response = api(client, "play", RADIO)

    assert response.status_code == 503
    assert response.json()["code"] == error_codes.DEVICE_UNREACHABLE


def test_unknown_device_is_404(api):
    response = api(_speaker(), "play", RADIO, device=False)
    assert response.status_code == 404
    assert response.json()["code"] == error_codes.DEVICE_NOT_FOUND


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"kind": "spotify", "name": "x"},
        {"kind": "radio", "name": "x"},
        {"kind": "radio", "name": "x", "stream_url": "ftp://x"},
        {"kind": "radio", "name": "", "stream_url": STREAM},
        {**DLNA, "object_id": ""},
        {k: v for k, v in DLNA.items() if k != "is_container"},
    ],
)
def test_invalid_body_is_422(api, body):
    client = _speaker()
    response = api(client, "play", body)

    assert response.status_code == 422
    assert response.json()["code"] == error_codes.VALIDATION_ERROR
    client.select_content_item.assert_not_awaited()


def _recent(source, location, account=None, name="n"):
    return RecentPlay(DEVICE, source, location, name, source_account=account)


def test_play_recent_plays_the_newest_playable_entry(api):
    client = _speaker(_ready())
    recents = [
        _recent("TUNEIN", "/v1/playback/station/s1"),  # not replayable by OCT
        _recent("20000001", "55810"),  # old raw-id row
        _recent("STORED_MUSIC", "55810"),  # old row without account
        _recent("STORED_MUSIC", "1 TRACK", "GONE-SERVER/0"),  # server removed
        _recent(
            "LOCAL_INTERNET_RADIO", "http://direct.example/stream"
        ),  # no descriptor
        _recent("STORED_MUSIC", "55811 TRACK", ACCOUNT.lower(), "Song"),
        _recent("LOCAL_INTERNET_RADIO", ORION, name="Older"),
    ]
    response = api(client, "play-recent", recents=recents)

    assert response.status_code == 202
    assert response.json() == {
        "device_id": DEVICE,
        "source": "STORED_MUSIC",
        "location": "55811 TRACK",
        "name": "Song",
    }
    sent = client.select_content_item.await_args.args[0]
    assert sent.source_account == ACCOUNT
    client.get_source_list.assert_awaited_once()


def test_play_recent_radio_replays_the_stored_descriptor(api):
    client = _speaker()
    recents = [_recent("LOCAL_INTERNET_RADIO", ORION, name="Example FM")]
    response = api(client, "play-recent", recents=recents)

    assert response.status_code == 202
    sent = client.select_content_item.await_args.args[0]
    assert sent == ContentItem(
        "LOCAL_INTERNET_RADIO", ORION, "", "Example FM", "stationurl"
    )
    client.get_source_list.assert_not_awaited()


@pytest.mark.parametrize(
    "recents,sources",
    [
        ([], []),
        ([_recent("TUNEIN", "/v1/playback/station/s1")], []),
        ([_recent("STORED_MUSIC", "1 TRACK", ACCOUNT)], []),
    ],
)
def test_play_recent_without_playable_entry_is_404(api, recents, sources):
    client = _speaker(sources)
    response = api(client, "play-recent", recents=recents)

    assert response.status_code == 404
    assert response.json()["code"] == error_codes.NO_RECENT_ITEM
    client.select_content_item.assert_not_awaited()


def test_play_recent_unknown_device_is_404(api):
    response = api(_speaker(), "play-recent", device=False)
    assert response.json()["code"] == error_codes.DEVICE_NOT_FOUND


def test_play_recent_speaker_error_is_502(api):
    client = _speaker(select_error=DeviceCommandRejectedError("192.0.2.50"))
    recents = [_recent("LOCAL_INTERNET_RADIO", ORION)]
    response = api(client, "play-recent", recents=recents)
    assert response.json()["code"] == error_codes.PLAY_FAILED


# ---- The "Recently played" list (W2, GAP-16) ----


def _with_id(recent: RecentPlay, recent_id: int) -> RecentPlay:
    recent.id = recent_id
    return recent


def test_play_recent_item_plays_the_chosen_entry(api):
    client = _speaker()
    recents = [
        _with_id(_recent("LOCAL_INTERNET_RADIO", ORION, name="Newest"), 1),
        _with_id(_recent("LOCAL_INTERNET_RADIO", ORION + "x", name="Chosen"), 2),
    ]
    response = api(client, "recents/2/play", recents=recents)

    assert response.status_code == 202
    assert response.json()["name"] == "Chosen"
    assert client.select_content_item.await_args.args[0].location == ORION + "x"


@pytest.mark.parametrize("recent_id", [3, 4])  # gone; not replayable
def test_play_recent_item_gone_or_unplayable_is_404(api, recent_id):
    client = _speaker()
    recents = [
        _with_id(_recent("LOCAL_INTERNET_RADIO", ORION), 1),
        _with_id(_recent("TUNEIN", "/v1/playback/station/s1"), 4),
    ]
    response = api(client, f"recents/{recent_id}/play", recents=recents)

    assert response.status_code == 404
    assert response.json()["code"] == error_codes.NO_RECENT_ITEM
    client.select_content_item.assert_not_awaited()


def _orion(payload: dict) -> str:
    data = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode()
    return f"http://oct.example:7777/core02/svc-bmx-adapter-orion/prod/orion/station?data={data}"


@pytest.fixture
def recents_api():
    holder = {}
    app.dependency_overrides[get_recents_service] = lambda: holder["service"]

    def call(recents):
        holder["service"] = SimpleNamespace(get_recents=AsyncMock(return_value=recents))
        response = TestClient(app).get(f"/api/devices/{DEVICE}/recents")
        holder["service"].get_recents.assert_awaited_once_with(DEVICE)
        return response

    yield call
    app.dependency_overrides.pop(get_recents_service, None)


def test_recents_list_newest_first_with_what_the_ui_needs(recents_api):
    played = datetime(2026, 12, 1, 18, 30, tzinfo=UTC)
    stream = _orion(
        {"streamUrl": STREAM, "name": "FM", "imageUrl": "https://l.example/a.png"}
    )
    tunein = _orion(
        {"streamUrl": "", "name": "TI", "imageUrl": "", "tuneinId": "s1234"}
    )
    recents = [
        RecentPlay(
            DEVICE, "LOCAL_INTERNET_RADIO", stream, "FM", played_at=played, id=3
        ),
        RecentPlay(
            DEVICE, "LOCAL_INTERNET_RADIO", tunein, "TI", played_at=played, id=2
        ),
        RecentPlay(
            DEVICE,
            "STORED_MUSIC",
            "55811 TRACK",
            "Song",
            "https://art.example/c.jpg",
            played,
            1,
            ACCOUNT,
        ),
        RecentPlay(
            DEVICE, "TUNEIN", "/v1/playback/station/s1", "Old", played_at=played, id=9
        ),
    ]
    response = recents_api(recents)

    assert response.status_code == 200
    body = response.json()
    assert [r["id"] for r in body] == [3, 2, 1, 9]
    assert body[0] == {
        "id": 3,
        "name": "FM",
        "source": "LOCAL_INTERNET_RADIO",
        "image_url": "https://l.example/a.png",
        "played_at": "2026-12-01T18:30:00Z",
        "playable": True,
        "stream_url": STREAM,
        "tunein_id": None,
    }
    assert (body[1]["stream_url"], body[1]["tunein_id"], body[1]["image_url"]) == (
        None,
        "s1234",
        None,
    )
    assert (body[2]["playable"], body[2]["image_url"], body[2]["stream_url"]) == (
        True,
        "https://art.example/c.jpg",
        None,
    )
    assert body[3]["playable"] is False


def test_recents_list_without_entries_is_empty(recents_api):
    assert recents_api([]).json() == []


async def test_mock_mode_play_reaches_play_state(mock_state):
    """End to end through the service with the mock speaker (Cypress path)."""
    client = MockDeviceClient(DEVICE)
    await client.register_media_server(UDN, "Server")
    service = _service(client)
    try:
        await service.play_dlna(DEVICE, UDN, "55810", True, "Album")
        playing = await client.get_now_playing()
        assert (playing.state, playing.location) == ("PLAY_STATE", "55810")
    finally:
        await client.remove_media_server(UDN)
