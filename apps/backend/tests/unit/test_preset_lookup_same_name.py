"""Two presets may carry the same station name (TuneIn and RadioBrowser): the playing
ContentItem decides which one is meant, never the first name match."""

import base64
import json

from opencloudtouch.devices.client import NowPlayingInfo
from opencloudtouch.main import _find_preset_value
from opencloudtouch.presets.models import Preset


def _orion(payload: dict) -> str:
    data = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode()
    return (
        f"http://oct:7778/core02/svc-bmx-adapter-orion/prod/orion/station?data={data}"
    )


def _presets() -> list[Preset]:
    tunein = Preset(
        device_id="d",
        preset_number=1,
        station_uuid="s242423",
        station_name="Exclusively ABBA",
        station_url="",
        station_favicon="https://tunein.example/logo.png",
        source="LOCAL_INTERNET_RADIO",
    )
    radiobrowser = Preset(
        device_id="d",
        preset_number=2,
        station_uuid="rb-1",
        station_name="Exclusively ABBA",
        station_url="https://stream.example/abba.mp3",
        station_favicon="https://rb.example/logo.jpg",
        source="LOCAL_INTERNET_RADIO",
    )
    return [tunein, radiobrowser]


def _info(location: str) -> NowPlayingInfo:
    return NowPlayingInfo(
        source="LOCAL_INTERNET_RADIO",
        state="PLAY_STATE",
        station_name="Exclusively ABBA",
        location=location,
    )


def test_playing_radiobrowser_preset_gets_its_own_logo():
    location = _orion(
        {"streamUrl": "https://stream.example/abba.mp3", "name": "Exclusively ABBA"}
    )
    value = _find_preset_value(
        _presets(), "Exclusively ABBA", "station_favicon", _info(location)
    )
    assert value == "https://rb.example/logo.jpg"


def test_playing_tunein_preset_gets_its_own_logo():
    location = _orion(
        {"streamUrl": "", "name": "Exclusively ABBA", "tuneinId": "s242423"}
    )
    value = _find_preset_value(
        _presets(), "Exclusively ABBA", "station_favicon", _info(location)
    )
    assert value == "https://tunein.example/logo.png"


def test_same_name_without_a_matching_item_is_not_guessed():
    assert _find_preset_value(_presets(), "Exclusively ABBA", "station_favicon") is None


def test_unique_name_still_matches_by_name():
    presets = _presets()[:1]
    assert (
        _find_preset_value(presets, "exclusively abba", "station_favicon")
        == "https://tunein.example/logo.png"
    )
