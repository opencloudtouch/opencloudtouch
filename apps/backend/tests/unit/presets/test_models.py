"""Tests for preset domain models."""

from datetime import UTC, datetime

import pytest

from opencloudtouch.presets.models import Preset


class TestPresetModel:
    """Tests for Preset domain model."""

    def test_preset_creation_minimal(self):
        """Test creating preset with minimal required fields."""
        preset = Preset(
            device_id="abc123",
            preset_number=1,
            station_uuid="station-uuid-123",
            station_name="Test Station",
            station_url="http://example.com/stream.mp3",
        )

        assert preset.device_id == "abc123"
        assert preset.preset_number == 1
        assert preset.station_uuid == "station-uuid-123"
        assert preset.station_name == "Test Station"
        assert preset.station_url == "http://example.com/stream.mp3"
        assert preset.station_homepage is None
        assert preset.station_favicon is None
        assert preset.id is None

    def test_names_are_trimmed(self):
        """A speaker or media server name with surrounding spaces is stored trimmed."""
        preset = Preset(
            device_id="abc123",
            preset_number=5,
            station_uuid="STORED_MUSIC_5",
            station_name=" Soul Kitchen ",
            station_url="117593 TRACK",
            station_artist=" The Doors",
        )

        assert preset.station_name == "Soul Kitchen"
        assert preset.station_artist == "The Doors"
        assert isinstance(preset.created_at, datetime)
        assert isinstance(preset.updated_at, datetime)

    def test_preset_creation_full(self):
        """Test creating preset with all fields."""
        now = datetime.now(UTC)
        preset = Preset(
            device_id="abc123",
            preset_number=3,
            station_uuid="station-uuid-456",
            station_name="Jazz Radio",
            station_url="http://jazz.example.com/stream",
            station_homepage="https://jazz.example.com",
            station_favicon="https://jazz.example.com/favicon.ico",
            created_at=now,
            updated_at=now,
            id=42,
        )

        assert preset.id == 42
        assert preset.device_id == "abc123"
        assert preset.preset_number == 3
        assert preset.station_homepage == "https://jazz.example.com"
        assert preset.station_favicon == "https://jazz.example.com/favicon.ico"
        assert preset.created_at == now
        assert preset.updated_at == now

    def test_preset_number_validation_too_low(self):
        """Test that preset_number < 1 raises ValueError."""
        with pytest.raises(ValueError, match="Invalid preset_number: 0"):
            Preset(
                device_id="abc123",
                preset_number=0,
                station_uuid="uuid",
                station_name="Station",
                station_url="http://example.com/stream",
            )

    def test_preset_number_validation_too_high(self):
        """Test that preset_number > 6 raises ValueError."""
        with pytest.raises(ValueError, match="Invalid preset_number: 7"):
            Preset(
                device_id="abc123",
                preset_number=7,
                station_uuid="uuid",
                station_name="Station",
                station_url="http://example.com/stream",
            )

    def test_preset_number_validation_boundary_values(self):
        """Test that preset_number 1 and 6 are valid."""
        # Lower boundary
        preset1 = Preset(
            device_id="abc",
            preset_number=1,
            station_uuid="uuid",
            station_name="Station",
            station_url="http://example.com",
        )
        assert preset1.preset_number == 1

        # Upper boundary
        preset6 = Preset(
            device_id="abc",
            preset_number=6,
            station_uuid="uuid",
            station_name="Station",
            station_url="http://example.com",
        )
        assert preset6.preset_number == 6

    def test_to_dict(self):
        """Test conversion to dictionary."""
        now = datetime.now(UTC)
        preset = Preset(
            device_id="device123",
            preset_number=2,
            station_uuid="station-uuid",
            station_name="Rock FM",
            station_url="http://rock.fm/stream",
            station_homepage="https://rock.fm",
            station_favicon="https://rock.fm/icon.png",
            created_at=now,
            updated_at=now,
            id=10,
        )

        result = preset.to_dict()

        assert result["id"] == 10
        assert result["device_id"] == "device123"
        assert result["preset_number"] == 2
        assert result["station_uuid"] == "station-uuid"
        assert result["station_name"] == "Rock FM"
        assert result["station_url"] == "http://rock.fm/stream"
        assert result["station_homepage"] == "https://rock.fm"
        assert result["station_favicon"] == "https://rock.fm/icon.png"
        assert result["created_at"] == now.isoformat()
        assert result["updated_at"] == now.isoformat()

    def test_to_dict_with_none_values(self):
        """Test to_dict with optional None values."""
        preset = Preset(
            device_id="device123",
            preset_number=4,
            station_uuid="uuid",
            station_name="Station",
            station_url="http://example.com",
        )

        result = preset.to_dict()

        assert result["id"] is None
        assert result["station_homepage"] is None
        assert result["station_favicon"] is None
        assert result["created_at"] is not None  # Auto-set
        assert result["updated_at"] is not None  # Auto-set

    def test_repr(self):
        """Test string representation."""
        preset = Preset(
            device_id="device123",
            preset_number=5,
            station_uuid="uuid",
            station_name="Classical Radio",
            station_url="http://classical.com/stream",
        )

        repr_str = repr(preset)

        assert "Preset(" in repr_str
        assert "device_id='device123'" in repr_str
        assert "preset_number=5" in repr_str
        assert "station_name='Classical Radio'" in repr_str


class TestPresetDlnaFields:
    """DLNA identity: source_account next to the speaker location (station_url)."""

    UDN_ACCOUNT = "4d696e69-0000-0000-0000-000000000001/0"

    def _preset(self, **kwargs):
        data = {
            "device_id": "dev1",
            "preset_number": 1,
            "station_uuid": "obj-1",
            "station_name": "Album",
            "station_url": "1$4$2",
        }
        data.update(kwargs)
        return Preset(**data)

    def test_is_dlna_requires_stored_music_and_account(self):
        assert self._preset(
            source="STORED_MUSIC", source_account=self.UDN_ACCOUNT
        ).is_dlna
        assert not self._preset(source="STORED_MUSIC").is_dlna
        assert not self._preset(
            source="TUNEIN", source_account=self.UDN_ACCOUNT
        ).is_dlna

    def test_is_dlna_directory_by_track_suffix(self):
        folder = self._preset(source="STORED_MUSIC", source_account=self.UDN_ACCOUNT)
        track = self._preset(
            source="STORED_MUSIC",
            source_account=self.UDN_ACCOUNT,
            station_url="1$4$2$7 TRACK",
        )
        assert folder.is_dlna_directory
        assert not track.is_dlna_directory
        assert not self._preset(source="TUNEIN").is_dlna_directory

    def test_to_dict_has_new_fields(self):
        assert self._preset().to_dict()["source_account"] is None
        preset = self._preset(source="STORED_MUSIC", source_account=self.UDN_ACCOUNT)
        assert preset.to_dict()["source_account"] == self.UDN_ACCOUNT


class TestSourceTab:
    """B3: the dialog tab a preset belongs to; unmarked rows fall back."""

    @staticmethod
    def _preset(**kw) -> Preset:
        return Preset(
            device_id="d",
            preset_number=1,
            station_uuid="u",
            station_name="n",
            station_url="http://example.com/s.mp3",
            **kw,
        )

    @pytest.mark.parametrize(
        ("kw", "expected"),
        [
            ({"source_tab": "tunein"}, "tunein"),
            ({"source_tab": "radiobrowser"}, "radiobrowser"),
            ({"source": "LOCAL_INTERNET_RADIO"}, "stream"),
            ({"source": "TUNEIN"}, "stream"),
            ({"source": "STORED_MUSIC", "source_account": "uuid:x/0"}, "dlna"),
            ({"source": "STORED_MUSIC"}, "dlna"),
        ],
        ids=[
            "tunein",
            "radiobrowser",
            "unmarked",
            "no-url-guess",
            "dlna",
            "dlna-no-account",
        ],
    )
    def test_to_dict_reports_the_tab(self, kw, expected):
        assert self._preset(**kw).to_dict()["source_tab"] == expected

    def test_unmarked_preset_keeps_no_stored_marker(self):
        assert self._preset().source_tab is None


class TestStreamLocation:
    """Where OCT reads ICY metadata of a preset (TuneIn presets store no URL)."""

    def _preset(self, **overrides) -> Preset:
        defaults = dict(
            device_id="DEV1",
            preset_number=1,
            station_uuid="s158432",
            station_name="Radio",
            station_url="",
            source="LOCAL_INTERNET_RADIO",
            source_tab="tunein",
        )
        defaults.update(overrides)
        return Preset(**defaults)

    def test_tunein_preset_uses_its_station_location(self):
        assert self._preset().stream_location == "/v1/playback/station/s158432"

    def test_stored_url_wins(self):
        preset = self._preset(station_url="http://radio/stream")
        assert preset.stream_location == "http://radio/stream"

    def test_other_preset_without_url_has_none(self):
        assert self._preset(source_tab="stream").stream_location == ""
