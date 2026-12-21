"""Speaker settings adapter: XML parsing, probe, read and write against port 8090."""

from datetime import datetime, timezone

import asyncio
import logging

import httpx
import pytest
import respx

from opencloudtouch.core.exceptions import (
    DeviceCommandRejectedError,
    DeviceConnectionError,
)
from opencloudtouch.devices.settings_client import (
    HttpSpeakerSettingsClient,
    MockSpeakerSettingsClient,
    build_support,
    build_values,
    clock_display_body,
    clock_time_body,
    get_settings_client,
    parse_audio_dsp,
    parse_balance,
    parse_bass,
    parse_bass_capabilities,
    parse_capability_flags,
    parse_clock_display,
    parse_clock_time,
    parse_control_levels,
    parse_language,
    parse_supported_urls,
    parse_system_timeout,
)
from opencloudtouch.devices.settings_models import LevelRange, SettingsSupport

IP = "192.0.2.10"
BASE = f"http://{IP}:8090"

CAPABILITIES = (
    '<capabilities deviceID="A81B6A1DC457"><networkConfig><dualMode>true</dualMode>'
    "</networkConfig><clockDisplay>true</clockDisplay>"
    "<disablePowerSaving>true</disablePowerSaving>"
    '<capability name="systemtimeout" url="/systemtimeout" /></capabilities>'
)
CAPABILITIES_ST10 = (
    '<capabilities deviceID="X"><clockDisplay>false</clockDisplay>'
    "<disablePowerSaving>true</disablePowerSaving></capabilities>"
)
SUPPORTED = (
    '<supportedURLs deviceID="X"><URL location="/info" />'
    '<URL location="/bass" /><URL location="/bassCapabilities" />'
    '<URL location="/enterBluetoothPairing" /><URL location="/clearBluetoothPaired" />'
    "</supportedURLs>"
)
LANGUAGE = "<sysLanguage>2</sysLanguage>"
CLOCK_DISPLAY = (
    '<clockDisplay><clockConfig timezoneInfo="Europe/Berlin" userEnable="true" '
    'timeFormat="TIME_FORMAT_24HOUR_ID" userOffsetMinute="0" brightnessLevel="70" '
    'userUtcTime="0" /></clockDisplay>'
)
CLOCK_TIME = (
    '<clockTime utcTime="1766236800" cueMusic="0" timeFormat="TIME_FORMAT_24HOUR_ID" '
    'brightness="70" clockError="0" utcSyncTime="1766236800"><localTime year="2026" '
    'month="11" dayOfMonth="20" dayOfWeek="0" hour="14" minute="5" second="9" />'
    "</clockTime>"
)
TIMEOUT_ON = (
    "<systemtimeout><powersaving_enabled>true</powersaving_enabled></systemtimeout>"
)
BASS_CAPS = (
    "<bassCapabilities><bassAvailable>true</bassAvailable><bassMin>-9</bassMin>"
    "<bassMax>0</bassMax><bassDefault>0</bassDefault></bassCapabilities>"
)
BASS = "<bass><targetbass>-3</targetbass><actualbass>-3</actualbass></bass>"
BALANCE = (
    '<balance deviceID="X"><balanceAvailable>true</balanceAvailable><balanceMin>-7</balanceMin>'
    "<balanceMax>7</balanceMax><balanceDefault>0</balanceDefault>"
    "<targetBalance>2</targetBalance><actualBalance>2</actualBalance></balance>"
)
TONE = (
    '<audioproducttonecontrols><bass value="25" minValue="-100" maxValue="100" step="25" />'
    '<treble value="-50" minValue="-100" maxValue="100" step="25" /></audioproducttonecontrols>'
)
LEVELS = (
    "<audioproductlevelcontrols>"
    '<frontCenterSpeakerLevel value="0" minValue="-100" maxValue="100" step="25" />'
    '<rearSurroundSpeakersLevel value="25" minValue="-100" maxValue="100" step="25" />'
    "</audioproductlevelcontrols>"
)
DSP = (
    '<audiodspcontrols audiomode="AUDIO_MODE_NORMAL" videosyncaudiodelay="10" '
    'supportedaudiomodes="AUDIO_MODE_DIALOG|AUDIO_MODE_NORMAL" />'
)
BLUETOOTH = '<BluetoothInfo BluetoothMACAddress="00:11:22:33:44:55" />'


# --- parsing ---------------------------------------------------------------


def test_parse_simple_values():
    assert parse_language(LANGUAGE) == 2
    assert parse_language("<sysLanguage>x</sysLanguage>") is None
    assert parse_language(None) is None
    assert parse_language("<not xml") is None
    assert parse_system_timeout(TIMEOUT_ON) is True
    assert parse_system_timeout("<systemtimeout />") is None
    assert parse_bass(BASS) == -3
    assert parse_bass("<bass><actualbass>-1</actualbass></bass>") == -1


def test_parse_capability_flags_and_urls():
    assert parse_capability_flags(CAPABILITIES) == {
        "clockDisplay": True,
        "disablePowerSaving": True,
    }
    assert parse_capability_flags(None) == {}
    assert parse_supported_urls(SUPPORTED) == {
        "/info",
        "/bass",
        "/bassCapabilities",
        "/enterBluetoothPairing",
        "/clearBluetoothPaired",
    }
    assert parse_supported_urls(None) is None


def test_parse_clock():
    clock = parse_clock_display(CLOCK_DISPLAY)
    assert clock is not None
    assert (clock.enabled, clock.format) == (True, "24")
    assert clock.attributes["timezoneInfo"] == "Europe/Berlin"
    assert parse_clock_display("<clockDisplay />") is None
    time = parse_clock_time(CLOCK_TIME)
    assert time is not None
    assert time.local == "2026-12-20T14:05:09"
    assert time.utc == 1766236800
    assert parse_clock_time("<other />") is None


def test_parse_ranges():
    assert parse_bass_capabilities(BASS_CAPS) == LevelRange(
        minimum=-9, maximum=0, default=0
    )
    unavailable = BASS_CAPS.replace(">true<", ">false<")
    assert parse_bass_capabilities(unavailable) is None
    level, value = parse_balance(BALANCE)
    assert level == LevelRange(minimum=-7, maximum=7, default=0)
    assert value == 2
    assert parse_balance(BALANCE.replace(">true<", ">false<"))[0] is None
    tone = parse_control_levels(TONE, {"tone_bass": "bass", "treble": "treble"})
    assert tone["treble"] == (LevelRange(minimum=-100, maximum=100, step=25), -50)
    assert tone["tone_bass"][1] == 25
    assert parse_control_levels(None, {"x": "bass"}) == {}


def test_parse_audio_dsp():
    dsp = parse_audio_dsp(DSP)
    assert dsp is not None
    assert dsp.mode == "AUDIO_MODE_NORMAL"
    assert dsp.modes == ["AUDIO_MODE_DIALOG", "AUDIO_MODE_NORMAL"]
    assert parse_audio_dsp("<x />") is None


def test_write_bodies_keep_the_speakers_attributes():
    clock = parse_clock_display(CLOCK_DISPLAY)
    assert clock is not None
    body = clock_display_body(clock.attributes, False, "12")
    assert 'userEnable="false"' in body
    assert 'timeFormat="TIME_FORMAT_12HOUR_ID"' in body
    assert 'timezoneInfo="Europe/Berlin"' in body
    now = datetime(2026, 12, 20, 15, 4, 5, tzinfo=timezone.utc)
    body = clock_time_body({"brightness": "70"}, now)
    assert f'utcTime="{int(now.timestamp())}"' in body
    assert 'brightness="70"' in body
    assert 'hour="15"' in body and 'dayOfWeek="0"' in body
    # the speaker counts months from 0: December is 11
    assert 'month="11"' in body and 'year="2026"' in body


def test_clock_month_is_zero_based_both_ways():
    """A SoundTouch Portable reported 21 December as month="11"; writing month 12 failed."""
    xml = (
        '<clockTime utcTime="0"><localTime year="2026" month="0" dayOfMonth="5" '
        'dayOfWeek="1" hour="7" minute="0" second="0" /></clockTime>'
    )
    time = parse_clock_time(xml)
    assert time is not None and time.local == "2026-01-05T07:00:00"
    body = clock_time_body({}, datetime(2026, 1, 5, 7, 0, 0))
    assert 'month="0"' in body


# --- support / values from the probe answers --------------------------------


def _st30_answers() -> dict[str, str | None]:
    return {
        "/capabilities": CAPABILITIES,
        "/supportedURLs": SUPPORTED,
        "/language": LANGUAGE,
        "/clockDisplay": CLOCK_DISPLAY,
        "/clockTime": CLOCK_TIME,
        "/systemtimeout": TIMEOUT_ON,
        "/bassCapabilities": BASS_CAPS,
        "/balance": None,
        "/audioproducttonecontrols": None,
        "/audioproductlevelcontrols": None,
        "/audiodspcontrols": None,
        "/bluetoothInfo": BLUETOOTH,
    }


def test_support_of_a_speaker_with_display():
    support = build_support(_st30_answers())
    assert support.language and support.clock_display and support.clock_time
    assert support.auto_standby and support.bluetooth
    assert support.bass == LevelRange(minimum=-9, maximum=0, default=0)
    assert support.balance is None and support.treble is None
    assert support.audio_modes == []


def test_a_speaker_without_display_has_no_clock_rows():
    answers = {**_st30_answers(), "/capabilities": CAPABILITIES_ST10}
    support = build_support(answers)
    assert support.clock_display is False
    assert support.clock_time is False


def test_no_bluetooth_pairing_when_the_speaker_does_not_list_it():
    answers = {
        **_st30_answers(),
        "/supportedURLs": '<supportedURLs><URL location="/info"/></supportedURLs>',
    }
    assert build_support(answers).bluetooth is False
    answers = {**_st30_answers(), "/bluetoothInfo": None}
    assert build_support(answers).bluetooth is False


def test_a_soundbar_shows_tone_controls_instead_of_the_plain_bass():
    answers = {
        **_st30_answers(),
        "/audioproducttonecontrols": TONE,
        "/audioproductlevelcontrols": LEVELS,
        "/audiodspcontrols": DSP,
        "/balance": BALANCE,
    }
    support = build_support(answers)
    assert support.bass is None
    assert support.tone_bass is not None and support.treble is not None
    assert support.center_level is not None and support.surround_level is not None
    assert support.audio_modes == ["AUDIO_MODE_DIALOG", "AUDIO_MODE_NORMAL"]
    assert support.balance is not None
    values = build_values(
        support,
        {
            "/language": LANGUAGE,
            "/audioproducttonecontrols": TONE,
            "/audioproductlevelcontrols": LEVELS,
            "/audiodspcontrols": DSP,
            "/balance": BALANCE,
        },
    )
    assert (values.tone_bass, values.treble) == (25, -50)
    assert (values.center_level, values.surround_level) == (0, 25)
    assert values.audio_mode == "AUDIO_MODE_NORMAL"
    assert values.balance == 2


def test_values_of_a_speaker_with_display():
    support = build_support(_st30_answers())
    values = build_values(
        support,
        {
            "/language": LANGUAGE,
            "/clockDisplay": CLOCK_DISPLAY,
            "/clockTime": CLOCK_TIME,
            "/systemtimeout": TIMEOUT_ON,
            "/bass": BASS,
        },
    )
    assert values.language == 2
    assert (values.clock_display, values.clock_format) == (True, "24")
    assert values.clock_time == "2026-12-20T14:05:09"
    assert values.auto_standby is True
    assert values.bass == -3


def test_unreadable_values_stay_empty():
    support = build_support(_st30_answers())
    values = build_values(support, {})
    assert values.language is None and values.clock_display is None


# --- HTTP client --------------------------------------------------------------


INFO = "<info deviceID='X'><name>Portable</name></info>"


def _mock_speaker(answers: dict[str, str | None]) -> dict[str, respx.Route]:
    routes = {"/info": respx.get(f"{BASE}/info").respond(200, text=INFO)}
    for path, body in answers.items():
        if body is None:
            routes[path] = respx.get(f"{BASE}{path}").respond(404)
        else:
            routes[path] = respx.get(f"{BASE}{path}").respond(200, text=body)
    return routes


@respx.mock
async def test_probe_reads_only():
    _mock_speaker(_st30_answers())
    pairing = respx.get(f"{BASE}/enterBluetoothPairing")
    support = await HttpSpeakerSettingsClient(IP).probe()
    assert support.clock_display is True
    assert support.balance is None
    assert not pairing.called


@respx.mock
async def test_probe_of_an_unreachable_speaker_raises():
    respx.get(url__startswith=BASE).mock(side_effect=httpx.ConnectError("down"))
    with pytest.raises(DeviceConnectionError):
        await HttpSpeakerSettingsClient(IP).probe()


@respx.mock
async def test_probe_checks_reachability_first_and_stops_when_it_fails():
    info = respx.get(f"{BASE}/info").mock(side_effect=httpx.ConnectTimeout("t"))
    others = respx.get(url__regex=rf"^{BASE}/(?!info$).*").respond(200, text="<x/>")
    with pytest.raises(DeviceConnectionError):
        await HttpSpeakerSettingsClient(IP).probe()
    assert info.called
    assert not others.called


@respx.mock
async def test_one_endpoint_that_times_out_is_not_supported_the_rest_is_found(caplog):
    _mock_speaker(_st30_answers())
    respx.get(f"{BASE}/clockTime").mock(side_effect=httpx.ReadTimeout("slow"))
    with caplog.at_level(logging.INFO, "opencloudtouch.devices.settings_client"):
        support = await HttpSpeakerSettingsClient(IP).probe()
    assert support.language is True
    assert support.clock_display is True
    assert support.clock_time is False
    assert support.auto_standby is True
    assert support.bass is not None
    assert support.bluetooth is True
    log = caplog.text
    assert "/clockTime" in log and "ReadTimeout" in log
    assert "http://" not in log


@respx.mock
async def test_a_dropped_connection_on_one_endpoint_is_not_supported():
    _mock_speaker(_st30_answers())
    respx.get(f"{BASE}/systemtimeout").mock(
        side_effect=httpx.RemoteProtocolError("closed")
    )
    support = await HttpSpeakerSettingsClient(IP).probe()
    assert support.auto_standby is False
    assert support.language is True


@respx.mock
async def test_a_speaker_that_goes_offline_during_the_probe_is_unreachable():
    _mock_speaker(_st30_answers())
    respx.get(f"{BASE}/info").mock(
        side_effect=[httpx.Response(200, text=INFO), httpx.ConnectError("gone")]
    )
    respx.get(f"{BASE}/language").mock(side_effect=httpx.ConnectError("gone"))
    with pytest.raises(DeviceConnectionError):
        await HttpSpeakerSettingsClient(IP).probe()


@respx.mock
async def test_endpoints_not_in_supported_urls_are_not_asked(caplog):
    routes = _mock_speaker(
        {
            **_st30_answers(),
            "/balance": BALANCE,
            "/audioproducttonecontrols": TONE,
            "/audioproductlevelcontrols": LEVELS,
            "/audiodspcontrols": DSP,
        }
    )
    with caplog.at_level(logging.INFO, "opencloudtouch.devices.settings_client"):
        support = await HttpSpeakerSettingsClient(IP).probe()
    for path in (
        "/balance",
        "/audioproducttonecontrols",
        "/audioproductlevelcontrols",
        "/audiodspcontrols",
    ):
        assert not routes[path].called, path
        assert path in caplog.text
    assert support.balance is None and support.treble is None
    assert support.bass is not None


@respx.mock
async def test_probe_and_read_ask_at_most_two_endpoints_at_a_time():
    answers = _st30_answers()
    state = {"open": 0, "peak": 0}

    async def answer(request: httpx.Request) -> httpx.Response:
        state["open"] += 1
        state["peak"] = max(state["peak"], state["open"])
        await asyncio.sleep(0.01)
        state["open"] -= 1
        body = INFO if request.url.path == "/info" else answers.get(request.url.path)
        if body is None:
            return httpx.Response(404)
        return httpx.Response(200, text=body)

    respx.get(url__startswith=BASE).mock(side_effect=answer)
    client = HttpSpeakerSettingsClient(IP)
    support = await client.probe()
    await client.read(support)
    assert 1 <= state["peak"] <= 2


@respx.mock
async def test_read_leaves_a_timed_out_value_empty_while_the_speaker_answers():
    respx.get(f"{BASE}/info").respond(200, text=INFO)
    respx.get(f"{BASE}/language").respond(200, text=LANGUAGE)
    respx.get(f"{BASE}/systemtimeout").mock(side_effect=httpx.ReadTimeout("slow"))
    values = await HttpSpeakerSettingsClient(IP).read(
        SettingsSupport(language=True, auto_standby=True)
    )
    assert values.language == 2
    assert values.auto_standby is None


@respx.mock
async def test_read_of_an_unreachable_speaker_raises():
    respx.get(url__startswith=BASE).mock(side_effect=httpx.ConnectError("down"))
    with pytest.raises(DeviceConnectionError):
        await HttpSpeakerSettingsClient(IP).read(SettingsSupport(language=True))


@respx.mock
async def test_read_asks_only_supported_endpoints():
    respx.get(f"{BASE}/info").respond(200, text=INFO)
    language = respx.get(f"{BASE}/language").mock(
        return_value=httpx.Response(200, text=LANGUAGE)
    )
    clock = respx.get(f"{BASE}/clockDisplay")
    values = await HttpSpeakerSettingsClient(IP).read(SettingsSupport(language=True))
    assert values.language == 2
    assert language.called and not clock.called
    assert (
        await HttpSpeakerSettingsClient(IP).read(SettingsSupport())
    ).language is None


@respx.mock
async def test_writes_send_the_speakers_xml():
    client = HttpSpeakerSettingsClient(IP)
    language = respx.post(f"{BASE}/language").mock(return_value=httpx.Response(200))
    await client.set_language(5)
    assert language.calls.last.request.content == b"<sysLanguage>5</sysLanguage>"

    timeout = respx.post(f"{BASE}/systemtimeout").mock(return_value=httpx.Response(200))
    await client.set_auto_standby(False)
    assert (
        b"<powersaving_enabled>false</powersaving_enabled>"
        in timeout.calls.last.request.content
    )

    bass = respx.post(f"{BASE}/bass").mock(return_value=httpx.Response(200))
    await client.set_level("bass", -4)
    assert bass.calls.last.request.content == b"<bass>-4</bass>"

    balance = respx.post(f"{BASE}/balance").mock(return_value=httpx.Response(200))
    await client.set_level("balance", 3)
    assert b"<targetBalance>3</targetBalance>" in balance.calls.last.request.content

    respx.get(f"{BASE}/audioproducttonecontrols").mock(
        return_value=httpx.Response(200, text=TONE)
    )
    tone = respx.post(f"{BASE}/audioproducttonecontrols").mock(
        return_value=httpx.Response(200)
    )
    await client.set_level("treble", 0)
    sent = tone.calls.last.request.content.decode()
    assert '<bass value="25" />' in sent and '<treble value="0" />' in sent

    respx.get(f"{BASE}/audioproductlevelcontrols").mock(
        return_value=httpx.Response(200, text=LEVELS)
    )
    levels = respx.post(f"{BASE}/audioproductlevelcontrols").mock(
        return_value=httpx.Response(200)
    )
    await client.set_level("center_level", 50)
    assert (
        '<frontCenterSpeakerLevel value="50" />'
        in levels.calls.last.request.content.decode()
    )

    respx.get(f"{BASE}/audiodspcontrols").mock(
        return_value=httpx.Response(200, text=DSP)
    )
    dsp = respx.post(f"{BASE}/audiodspcontrols").mock(return_value=httpx.Response(200))
    await client.set_audio_mode("AUDIO_MODE_DIALOG")
    sent = dsp.calls.last.request.content.decode()
    assert (
        'audiomode="AUDIO_MODE_DIALOG"' in sent and 'videosyncaudiodelay="10"' in sent
    )

    respx.get(f"{BASE}/clockDisplay").mock(
        return_value=httpx.Response(200, text=CLOCK_DISPLAY)
    )
    display = respx.post(f"{BASE}/clockDisplay").mock(return_value=httpx.Response(200))
    await client.set_clock_display(None, "12")
    assert b"TIME_FORMAT_12HOUR_ID" in display.calls.last.request.content

    respx.get(f"{BASE}/clockTime").mock(
        return_value=httpx.Response(200, text=CLOCK_TIME)
    )
    time = respx.post(f"{BASE}/clockTime").mock(return_value=httpx.Response(200))
    await client.set_clock_time(datetime(2026, 12, 20, 15, 0, tzinfo=timezone.utc))
    assert b'hour="15"' in time.calls.last.request.content

    pairing = respx.get(f"{BASE}/enterBluetoothPairing").mock(
        return_value=httpx.Response(200)
    )
    clear = respx.get(f"{BASE}/clearBluetoothPaired").mock(
        return_value=httpx.Response(200)
    )
    await client.enter_bluetooth_pairing()
    await client.clear_bluetooth_paired()
    assert pairing.called and clear.called


@respx.mock
async def test_a_rejected_write_raises_with_the_speakers_error():
    respx.post(f"{BASE}/language").mock(
        return_value=httpx.Response(
            500, text='<errors><error value="1019" name="CLIENT_XML_ERROR" /></errors>'
        )
    )
    with pytest.raises(DeviceCommandRejectedError) as raised:
        await HttpSpeakerSettingsClient(IP).set_language(99)
    assert raised.value.error_value == "1019"


@respx.mock
async def test_clock_display_needs_a_readable_config():
    respx.get(f"{BASE}/clockDisplay").mock(return_value=httpx.Response(404))
    with pytest.raises(DeviceCommandRejectedError):
        await HttpSpeakerSettingsClient(IP).set_clock_display(True, None)


@respx.mock
async def test_an_unreachable_speaker_on_write_raises_connection_error():
    respx.post(f"{BASE}/language").mock(side_effect=httpx.ConnectTimeout("t"))
    with pytest.raises(DeviceConnectionError):
        await HttpSpeakerSettingsClient(IP).set_language(2)


# --- mock mode ----------------------------------------------------------------


async def test_mock_client_follows_the_model(monkeypatch):
    monkeypatch.setenv("OCT_MOCK_MODE", "true")
    MockSpeakerSettingsClient._state.clear()
    st10 = get_settings_client("10.0.0.1", "SoundTouch 10")
    assert isinstance(st10, MockSpeakerSettingsClient)
    support = await st10.probe()
    assert support.clock_display is False and support.balance is None
    bar = get_settings_client("10.0.0.2", "SoundTouch 300")
    bar_support = await bar.probe()
    assert bar_support.bass is None and bar_support.audio_modes
    await bar.set_level("treble", 25)
    await bar.set_audio_mode("AUDIO_MODE_DIALOG")
    await bar.set_language(5)
    await bar.set_auto_standby(False)
    await bar.set_clock_display(False, "12")
    await bar.set_clock_time(datetime.now())
    await bar.enter_bluetooth_pairing()
    await bar.clear_bluetooth_paired()
    values = await get_settings_client("10.0.0.2", "SoundTouch 300").read(bar_support)
    assert (values.treble, values.audio_mode, values.language) == (
        25,
        "AUDIO_MODE_DIALOG",
        5,
    )
    assert values.auto_standby is False and values.clock_time is None
    st30 = get_settings_client("10.0.0.3", "SoundTouch 30")
    st30_values = await st30.read(await st30.probe())
    assert st30_values.clock_time is not None
    # A time set by hand is what the mock clock reads back (and runs on from)
    await st30.set_clock_time(datetime(2026, 12, 24, 18, 30).astimezone())
    manual = await st30.read(await st30.probe())
    assert manual.clock_time is not None
    assert manual.clock_time.startswith("2026-12-24T18:3")


def test_real_client_outside_mock_mode(monkeypatch):
    monkeypatch.setenv("OCT_MOCK_MODE", "false")
    assert isinstance(get_settings_client(IP), HttpSpeakerSettingsClient)
