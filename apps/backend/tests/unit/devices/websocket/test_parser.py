"""Tests for WebSocket XML event parser."""

from __future__ import annotations

import logging

from opencloudtouch.devices.websocket.parser import (
    EventType,
    _parse_now_playing,
    _parse_volume,
    parse_event,
)

# ---------------------------------------------------------------------------
# Real XML samples from doc/02-websocket-events.md
# ---------------------------------------------------------------------------

NOW_PLAYING_XML = """\
<?xml version="1.0" encoding="UTF-8" ?>
<updates deviceID="689E19B8BB8A">
    <nowPlayingUpdated deviceID="689E19B8BB8A">
        <nowPlaying deviceID="689E19B8BB8A" source="SPOTIFY">
            <track>Song Title</track>
            <artist>Artist Name</artist>
            <album>Album Name</album>
            <playStatus>PLAY_STATE</playStatus>
            <stationName>My Playlist</stationName>
            <art>https://example.com/art.jpg</art>
        </nowPlaying>
    </nowPlayingUpdated>
</updates>"""

VOLUME_XML = """\
<?xml version="1.0" encoding="UTF-8" ?>
<updates deviceID="AABBCCDDEEFF">
    <volumeUpdated deviceID="AABBCCDDEEFF">
        <volume>
            <targetvolume>50</targetvolume>
            <actualvolume>48</actualvolume>
            <muteenabled>false</muteenabled>
        </volume>
    </volumeUpdated>
</updates>"""

VOLUME_MUTED_XML = """\
<updates deviceID="AABBCCDDEEFF">
    <volumeUpdated deviceID="AABBCCDDEEFF">
        <volume>
            <targetvolume>0</targetvolume>
            <actualvolume>0</actualvolume>
            <muteenabled>true</muteenabled>
        </volume>
    </volumeUpdated>
</updates>"""

PRESETS_XML = """\
<updates deviceID="112233445566">
    <presetsUpdated deviceID="112233445566">
        <preset id="1">
            <ContentItem source="SPOTIFY">
                <itemName>My Playlist</itemName>
            </ContentItem>
        </preset>
    </presetsUpdated>
</updates>"""

ZONE_XML = """\
<updates deviceID="AABB11223344">
    <zoneUpdated deviceID="AABB11223344">
        <zone master="ABCD1234EFGH">
            <member ipaddress="192.168.1.11">EFGH5678IJKL</member>
        </zone>
    </zoneUpdated>
</updates>"""

CONNECTION_XML = """\
<updates deviceID="FFEEDDCCBBAA">
    <connectionStateUpdated deviceID="FFEEDDCCBBAA">
        <info>connected</info>
    </connectionStateUpdated>
</updates>"""

BASS_XML = """\
<updates deviceID="001122334455">
    <bassUpdated deviceID="001122334455">
        <bass>
            <targetbass>-3</targetbass>
            <actualbass>-3</actualbass>
        </bass>
    </bassUpdated>
</updates>"""


# ---------------------------------------------------------------------------
# parse_event — happy paths
# ---------------------------------------------------------------------------


class TestParseEventHappyPaths:
    def test_now_playing_event(self):
        event = parse_event(NOW_PLAYING_XML)
        assert event is not None
        assert event.device_id == "689E19B8BB8A"
        assert event.event_type == EventType.NOW_PLAYING
        assert event.now_playing is not None
        assert event.now_playing.source == "SPOTIFY"
        assert event.now_playing.state == "PLAY_STATE"
        assert event.now_playing.track == "Song Title"
        assert event.now_playing.artist == "Artist Name"
        assert event.now_playing.album == "Album Name"
        assert event.now_playing.station_name == "My Playlist"
        assert event.now_playing.artwork_url == "https://example.com/art.jpg"
        assert event.volume is None

    def test_volume_event(self):
        event = parse_event(VOLUME_XML)
        assert event is not None
        assert event.device_id == "AABBCCDDEEFF"
        assert event.event_type == EventType.VOLUME
        assert event.volume is not None
        assert event.volume.target == 50
        assert event.volume.actual == 48
        assert event.volume.muted is False
        assert event.now_playing is None

    def test_volume_muted(self):
        event = parse_event(VOLUME_MUTED_XML)
        assert event is not None
        assert event.volume is not None
        assert event.volume.muted is True
        assert event.volume.target == 0
        assert event.volume.actual == 0

    def test_presets_event(self):
        event = parse_event(PRESETS_XML)
        assert event is not None
        assert event.device_id == "112233445566"
        assert event.event_type == EventType.PRESETS
        assert event.now_playing is None
        assert event.volume is None

    def test_zone_event(self):
        event = parse_event(ZONE_XML)
        assert event is not None
        assert event.event_type == EventType.ZONE

    def test_connection_event(self):
        event = parse_event(CONNECTION_XML)
        assert event is not None
        assert event.event_type == EventType.CONNECTION

    def test_bass_event(self):
        event = parse_event(BASS_XML)
        assert event is not None
        assert event.event_type == EventType.BASS

    def test_raw_xml_preserved(self):
        event = parse_event(VOLUME_XML)
        assert event is not None
        assert event.raw_xml == VOLUME_XML

    def test_timestamp_set(self):
        event = parse_event(VOLUME_XML)
        assert event is not None
        assert event.timestamp is not None

    def test_device_id_extraction(self):
        event = parse_event(BASS_XML)
        assert event is not None
        assert event.device_id == "001122334455"


# ---------------------------------------------------------------------------
# parse_event — error cases
# ---------------------------------------------------------------------------


class TestParseEventErrors:
    def test_malformed_xml(self):
        assert parse_event("<not valid xml><<<") is None

    def test_empty_string(self):
        assert parse_event("") is None

    def test_whitespace_only(self):
        assert parse_event("   \n  ") is None

    def test_wrong_root_element(self):
        assert parse_event("<info><name>test</name></info>") is None

    def test_missing_device_id(self):
        assert parse_event("<updates><volumeUpdated/></updates>") is None

    def test_empty_updates_element(self):
        event = parse_event('<updates deviceID="AAA"></updates>')
        assert event is not None
        assert event.event_type == EventType.UNKNOWN
        assert event.device_id == "AAA"

    def test_unknown_event_type(self):
        xml = '<updates deviceID="AAA"><somethingNew/></updates>'
        event = parse_event(xml)
        assert event is not None
        assert event.event_type == EventType.UNKNOWN


# ---------------------------------------------------------------------------
# _parse_now_playing — edge cases
# ---------------------------------------------------------------------------


class TestParseNowPlaying:
    def test_missing_nowplaying_child(self):
        """<nowPlayingUpdated> without <nowPlaying> child."""
        from defusedxml import ElementTree as ET

        el = ET.fromstring("<nowPlayingUpdated/>")
        result = _parse_now_playing(el)
        assert result.source == "UNKNOWN"
        assert result.state == "STOP_STATE"

    def test_minimal_nowplaying(self):
        from defusedxml import ElementTree as ET

        xml = '<nowPlayingUpdated><nowPlaying source="AUX"><playStatus>STOP_STATE</playStatus></nowPlaying></nowPlayingUpdated>'
        el = ET.fromstring(xml)
        result = _parse_now_playing(el)
        assert result.source == "AUX"
        assert result.state == "STOP_STATE"
        assert result.track is None
        assert result.artist is None
        assert result.album is None
        assert result.artwork_url is None
        assert result.station_name is None

    def test_empty_text_fields(self):
        from defusedxml import ElementTree as ET

        xml = '<nowPlayingUpdated><nowPlaying source="BT"><track></track><artist></artist></nowPlaying></nowPlayingUpdated>'
        el = ET.fromstring(xml)
        result = _parse_now_playing(el)
        assert result.track is None
        assert result.artist is None


# ---------------------------------------------------------------------------
# _parse_volume — edge cases
# ---------------------------------------------------------------------------


class TestParseVolume:
    def test_missing_volume_child(self):
        from defusedxml import ElementTree as ET

        el = ET.fromstring("<volumeUpdated/>")
        result = _parse_volume(el)
        assert result.actual == 0
        assert result.target == 0
        assert result.muted is False

    def test_non_numeric_volume(self):
        from defusedxml import ElementTree as ET

        xml = "<volumeUpdated><volume><targetvolume>abc</targetvolume><actualvolume>xyz</actualvolume><muteenabled>false</muteenabled></volume></volumeUpdated>"
        el = ET.fromstring(xml)
        result = _parse_volume(el)
        assert result.target == 0
        assert result.actual == 0


# ---------------------------------------------------------------------------
# Regression: known non-event root elements and new event tags
# ---------------------------------------------------------------------------


class TestKnownWebSocketEvents:
    """Regression: SoundTouchSdkInfo, userActivityUpdate logged as WARNING;
    nowSelectionUpdated, recentsUpdated logged as 'unknown event tag'."""

    def test_now_selection_updated_is_ignored(self):
        """nowSelectionUpdated carries a <preset>, never a <nowPlaying>.

        It must not become NOW_PLAYING (that created fake STOP events).
        Like the Bose app, OCT ignores it: the speaker sends nowPlayingUpdated
        within 0.6 s, also on a wake from standby (measured 2026-12-09), while
        an extra /now_playing read can report a stale PLAY_STATE.
        """
        xml = (
            '<updates deviceID="ST10-A"><nowSelectionUpdated><preset id="6">'
            '<ContentItem source="LOCAL_INTERNET_RADIO" type="stationurl" '
            'location="http://oct.example:7778/station?data=abc" sourceAccount="" '
            'isPresetable="true"><itemName>Test Radio</itemName></ContentItem>'
            "</preset></nowSelectionUpdated></updates>"
        )
        event = parse_event(xml)
        assert event is not None
        assert event.event_type == EventType.UNKNOWN
        assert event.device_id == "ST10-A"
        assert event.now_playing is None

    def test_recents_updated_is_not_a_presets_event(self):
        xml = '<updates deviceID="AABB11223344"><recentsUpdated/></updates>'
        event = parse_event(xml)
        assert event is not None
        assert event.event_type == EventType.UNKNOWN

    def test_soundtouch_sdk_info_ignored_silently(self):
        xml = '<SoundTouchSdkInfo serverVersion="4" serverBuild="trunk"/>'
        event = parse_event(xml)
        assert event is None

    def test_user_activity_update_ignored_silently(self):
        xml = '<userActivityUpdate deviceID="AABB">{}</userActivityUpdate>'
        event = parse_event(xml)
        assert event is None

    def test_unknown_root_element_still_returns_none(self):
        xml = "<totallyUnknownElement/>"
        event = parse_event(xml)
        assert event is None


def test_group_updated_is_a_group_event():
    # seen on a real SoundTouch 10 while a stereo pair is created or dissolved
    event = parse_event(
        '<updates deviceID="AABB"><groupUpdated><group id="2"><name>x</name></group>'
        "</groupUpdated></updates>"
    )
    assert event is not None
    assert event.event_type == EventType.GROUP
    assert event.device_id == "AABB"


def _error_update(value: str = "1604", device: str = 'deviceID="AABB"') -> str:
    return (
        f'<errorUpdate {device}><error value="{value}" '
        'name="STORED_MUSIC_RENDERER_BAD_FORMAT" severity="Unrecoverable">'
        "Track format is not supported</error></errorUpdate>"
    )


class TestErrorUpdate:
    def test_frames_captured_from_a_speaker(self):
        """A missing file on a media server (SoundTouch 10, 2026-12-14, GAP-37)."""
        frames = [
            '<errorUpdate deviceID="AABB"><error value="3101" name="AUDIO_ERROR_BAD_URL" '
            'severity="Unknown"></error></errorUpdate>',
            '<errorUpdate deviceID="AABB"><error value="1651" name="STORED_MUSIC_AP_BAD_URL" '
            'severity="Unrecoverable">APServer: Bad URL</error></errorUpdate>',
        ]
        events = [parse_event(frame) for frame in frames]
        assert [e.error_code for e in events if e] == [3101, 1651]

    def test_error_update_gives_source_error_event(self):
        event = parse_event(_error_update())
        assert event is not None
        assert event.event_type == EventType.SOURCE_ERROR
        assert event.device_id == "AABB"
        assert event.error_code == 1604
        assert event.error_name == "STORED_MUSIC_RENDERER_BAD_FORMAT"
        assert event.error_severity == "Unrecoverable"

    def test_codes_1602_1608_1615_parse(self):
        for code in (1602, 1608, 1615, 9999):
            event = parse_event(_error_update(str(code)))
            assert event is not None
            assert event.error_code == code

    def test_missing_value_or_device_gives_none(self):
        assert parse_event(_error_update(device="")) is None
        assert parse_event(_error_update(value="abc")) is None
        assert parse_event('<errorUpdate deviceID="AABB"/>') is None
        no_value = '<errorUpdate deviceID="AABB"><error name="X"/></errorUpdate>'
        assert parse_event(no_value) is None

    def test_unknown_root_still_ignored(self):
        assert parse_event('<somethingElse deviceID="AABB"/>') is None

    def test_error_is_logged_with_value_name_and_speaker_text(self, caplog):
        """GAP-37: the text stays out of the event but is logged for later captures."""
        with caplog.at_level(logging.INFO):
            event = parse_event(_error_update("4242"))

        assert event is not None
        message = " ".join(r.getMessage() for r in caplog.records)
        assert "4242" in message
        assert "STORED_MUSIC_RENDERER_BAD_FORMAT" in message
        assert "Track format is not supported" in message
        assert all(r.levelno < logging.WARNING for r in caplog.records)


def test_now_playing_reads_track_position_and_duration():
    """``<time total="…">position</time>`` of a media server track (W11)."""
    xml = NOW_PLAYING_XML.replace("<art>", '<time total="245">12</time><art>')
    event = parse_event(xml)
    assert event is not None
    assert event.now_playing is not None
    assert event.now_playing.position == 12
    assert event.now_playing.duration == 245


def test_now_playing_without_time_has_no_position():
    event = parse_event(NOW_PLAYING_XML)
    assert event is not None
    assert event.now_playing is not None
    assert event.now_playing.position is None
    assert event.now_playing.duration is None


def test_parser_extracts_shuffle_repeat():
    xml = NOW_PLAYING_XML.replace(
        "<playStatus>",
        "<shuffleSetting>SHUFFLE_ON</shuffleSetting>"
        "<repeatSetting>REPEAT_ONE</repeatSetting><playStatus>",
    )
    event = parse_event(xml)
    assert event is not None
    assert event.now_playing is not None
    assert event.now_playing.shuffle_setting == "SHUFFLE_ON"
    assert event.now_playing.repeat_setting == "REPEAT_ONE"


def test_parser_settings_absent_are_none():
    event = parse_event(NOW_PLAYING_XML)
    assert event is not None
    assert event.now_playing is not None
    assert event.now_playing.shuffle_setting is None
    assert event.now_playing.repeat_setting is None
    assert event.now_playing.skip_enabled is False
    assert event.now_playing.skip_previous_enabled is False


def test_parser_extracts_skip_markers():
    xml = NOW_PLAYING_XML.replace("<playStatus>", "<skipPreviousEnabled /><playStatus>")
    event = parse_event(xml)
    assert event is not None
    assert event.now_playing is not None
    assert event.now_playing.skip_enabled is False
    assert event.now_playing.skip_previous_enabled is True
    both = parse_event(
        NOW_PLAYING_XML.replace(
            "<playStatus>", "<skipEnabled /><skipPreviousEnabled /><playStatus>"
        )
    )
    assert both is not None
    assert both.now_playing is not None
    assert both.now_playing.skip_enabled is True
    assert both.now_playing.skip_previous_enabled is True


class TestFirmwareErrorEvents:
    """GAP-37: the error events the schemas of firmware 27.0.6 define (SoundTouchInterface
    Status/SystemService/Updates). On a SoundTouch 10 only errorUpdate was seen.
    """

    _ERROR = '<error value="1604" name="STORED_MUSIC_RENDERER_BAD_FORMAT" severity="Unrecoverable">x</error>'

    def test_error_notification_gives_source_error_event(self):
        event = parse_event(
            f'<errorNotification deviceID="AABB">{self._ERROR}</errorNotification>'
        )
        assert event is not None
        assert event.event_type == EventType.SOURCE_ERROR
        assert (event.device_id, event.error_code) == ("AABB", 1604)

    def test_err_inside_updates_gives_source_error_event(self):
        xml = (
            '<updates deviceID="AABB"><err value="1604" '
            'name="STORED_MUSIC_RENDERER_BAD_FORMAT" severity="Unrecoverable"/></updates>'
        )
        event = parse_event(xml)
        assert event is not None
        assert event.event_type == EventType.SOURCE_ERROR
        assert event.error_name == "STORED_MUSIC_RENDERER_BAD_FORMAT"

    def test_critical_error_is_logged_not_dropped_as_unexpected(self, caplog):
        xml = (
            '<criticalErrorUpdate deviceID="AABB">'
            '<criticalError type="ERROR_AMP_FAULT" desc="amp"/></criticalErrorUpdate>'
        )
        with caplog.at_level("WARNING"):
            assert parse_event(xml) is None
        assert "ERROR_AMP_FAULT" in caplog.text
        assert "Unexpected root element" not in caplog.text


def test_wave_console_source_is_local_without_track_fields():
    """Wave, 2026-12-15: CD, DAB+, AM/FM and console AUX all send this frame (W6)."""
    xml = (
        '<updates deviceID="WAVE"><nowPlayingUpdated><nowPlaying deviceID="WAVE" '
        'source="LOCAL"><ContentItem source="LOCAL" isPresetable="true" />'
        "</nowPlaying></nowPlayingUpdated></updates>"
    )

    event = parse_event(xml)

    assert event is not None
    np = event.now_playing
    assert np is not None
    assert np.source == "LOCAL"
    assert np.station_name is None
    assert np.track is None
    assert np.artist is None
    assert np.album is None
