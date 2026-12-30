"""
Tests for preset management API routes (routes.py).

Covers error paths and happy paths for:
- POST  /api/presets/set            → set_preset
- GET   /api/presets/{device_id}    → get_device_presets
- GET   /api/presets/{device_id}/{preset_number} → get_preset
- DELETE /api/presets/{device_id}/{preset_number} → clear_preset
- DELETE /api/presets/{device_id}   → clear_all_presets
- POST  /api/presets/{device_id}/sync → sync_presets_from_device
"""

from unittest.mock import AsyncMock

import pytest
from fastapi.testclient import TestClient

from opencloudtouch.core.dependencies import get_preset_service
from opencloudtouch.core.speaker_lock import SpeakerLock
from opencloudtouch.main import app
from opencloudtouch.presets.models import Preset

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _make_preset(**overrides) -> Preset:
    """Create a Preset with default values, applying any overrides."""
    defaults: dict = dict(
        id=1,
        device_id="DEV1",
        preset_number=1,
        station_uuid="uuid-abc",
        station_name="Test Radio",
        station_url="http://stream.test/radio.mp3",
        station_homepage=None,
        station_favicon=None,
        source="INTERNET_RADIO",
    )
    # id is passed separately since the Preset constructor accepts it
    extra_id = overrides.pop("id", 1)
    defaults.update(overrides)
    preset = Preset(**{k: v for k, v in defaults.items() if k != "id"})
    preset.id = extra_id
    return preset


_SET_PAYLOAD = dict(
    device_id="DEV1",
    preset_number=1,
    station_uuid="uuid-abc",
    station_name="Test Radio",
    station_url="http://stream.test/radio.mp3",
)


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------


@pytest.fixture
def mock_service():
    return AsyncMock()


@pytest.fixture
def client(mock_service):
    app.state.speaker_lock = SpeakerLock()
    app.dependency_overrides[get_preset_service] = lambda: mock_service
    yield TestClient(app)
    app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# set_preset
# ---------------------------------------------------------------------------


class TestSetPreset:
    """Tests for POST /api/presets/set."""

    def test_set_preset_returns_201_on_success(self, client, mock_service):
        mock_service.set_preset = AsyncMock(return_value=_make_preset())
        r = client.post("/api/presets/set", json=_SET_PAYLOAD)
        assert r.status_code == 201

    def test_set_preset_response_contains_station_name(self, client, mock_service):
        mock_service.set_preset = AsyncMock(return_value=_make_preset())
        r = client.post("/api/presets/set", json=_SET_PAYLOAD)
        assert r.json()["station_name"] == "Test Radio"

    def test_set_preset_returns_400_on_value_error(self, client, mock_service):
        """ValueError from service (bad preset number) → 400."""
        mock_service.set_preset = AsyncMock(
            side_effect=ValueError("Invalid preset_number: 0. Must be 1-6.")
        )
        r = client.post("/api/presets/set", json=_SET_PAYLOAD)
        assert r.status_code == 400

    def test_set_preset_returns_500_on_unexpected_error(self, client, mock_service):
        """Unexpected exception → 500."""
        mock_service.set_preset = AsyncMock(side_effect=RuntimeError("db error"))
        r = client.post("/api/presets/set", json=_SET_PAYLOAD)
        assert r.status_code == 500


# ---------------------------------------------------------------------------
# get_device_presets
# ---------------------------------------------------------------------------


class TestGetDevicePresets:
    """Tests for GET /api/presets/{device_id}."""

    def test_returns_list_of_presets(self, client, mock_service):
        mock_service.get_all_presets = AsyncMock(
            return_value=[_make_preset(), _make_preset(preset_number=2, id=2)]
        )
        r = client.get("/api/presets/DEV1")
        assert r.status_code == 200
        assert len(r.json()) == 2
        mock_service.get_all_presets.assert_awaited_once_with("DEV1")
        mock_service.refresh_from_device.assert_awaited_once()

    def test_returns_empty_list_when_no_presets(self, client, mock_service):
        mock_service.get_all_presets = AsyncMock(return_value=[])
        r = client.get("/api/presets/DEV1")
        assert r.status_code == 200
        assert r.json() == []

    def test_returns_500_on_unexpected_error(self, client, mock_service):
        """Unexpected exception → 500."""
        mock_service.get_all_presets = AsyncMock(side_effect=RuntimeError("db fail"))
        r = client.get("/api/presets/DEV1")
        assert r.status_code == 500


# ---------------------------------------------------------------------------
# get_preset
# ---------------------------------------------------------------------------


class TestGetPreset:
    """Tests for GET /api/presets/{device_id}/{preset_number}."""

    def test_returns_preset_when_found(self, client, mock_service):
        mock_service.get_preset = AsyncMock(return_value=_make_preset())
        r = client.get("/api/presets/DEV1/1")
        assert r.status_code == 200
        assert r.json()["device_id"] == "DEV1"

    def test_returns_404_when_preset_not_found(self, client, mock_service):
        mock_service.get_preset = AsyncMock(return_value=None)
        r = client.get("/api/presets/DEV1/1")
        assert r.status_code == 404

    def test_returns_422_for_invalid_preset_number(self, client, mock_service):
        """Preset number outside 1-6 is rejected by FastAPI path validation."""
        r = client.get("/api/presets/DEV1/7")
        assert r.status_code == 422

    def test_returns_500_on_unexpected_error(self, client, mock_service):
        """Non-HTTPException → wrapped as 500."""
        mock_service.get_preset = AsyncMock(side_effect=RuntimeError("db crash"))
        r = client.get("/api/presets/DEV1/1")
        assert r.status_code == 500


# ---------------------------------------------------------------------------
# clear_preset
# ---------------------------------------------------------------------------


class TestClearPreset:
    """Tests for DELETE /api/presets/{device_id}/{preset_number}."""

    def test_returns_200_and_message_when_deleted(self, client, mock_service):
        mock_service.clear_preset = AsyncMock(return_value=True)
        r = client.delete("/api/presets/DEV1/1")
        assert r.status_code == 200
        assert "message" in r.json()

    def test_returns_404_when_preset_not_found(self, client, mock_service):
        mock_service.clear_preset = AsyncMock(return_value=False)
        r = client.delete("/api/presets/DEV1/1")
        assert r.status_code == 404

    def test_returns_500_on_unexpected_error(self, client, mock_service):
        mock_service.clear_preset = AsyncMock(side_effect=RuntimeError("fail"))
        r = client.delete("/api/presets/DEV1/1")
        assert r.status_code == 500

    def test_returns_503_when_the_speaker_is_offline(self, client, mock_service):
        from opencloudtouch.core.exceptions import DeviceConnectionError

        mock_service.clear_preset = AsyncMock(
            side_effect=DeviceConnectionError("10.0.0.1", "offline")
        )
        assert client.delete("/api/presets/DEV1/1").status_code == 503

    def test_clear_all_returns_503_when_the_speaker_is_offline(
        self, client, mock_service
    ):
        from opencloudtouch.core.exceptions import DeviceConnectionError

        mock_service.clear_all_presets = AsyncMock(
            side_effect=DeviceConnectionError("10.0.0.1", "offline")
        )
        assert client.delete("/api/presets/DEV1").status_code == 503


# ---------------------------------------------------------------------------
# clear_all_presets
# ---------------------------------------------------------------------------


class TestClearAllPresets:
    """Tests for DELETE /api/presets/{device_id}."""

    def test_returns_200_with_count_in_message(self, client, mock_service):
        mock_service.clear_all_presets = AsyncMock(return_value=3)
        r = client.delete("/api/presets/DEV1")
        assert r.status_code == 200
        assert "3" in r.json()["message"]

    def test_returns_200_when_no_presets_cleared(self, client, mock_service):
        mock_service.clear_all_presets = AsyncMock(return_value=0)
        r = client.delete("/api/presets/DEV1")
        assert r.status_code == 200
        assert "0" in r.json()["message"]

    def test_returns_500_on_unexpected_error(self, client, mock_service):
        mock_service.clear_all_presets = AsyncMock(side_effect=RuntimeError("fail"))
        r = client.delete("/api/presets/DEV1")
        assert r.status_code == 500


# ---------------------------------------------------------------------------
# sync_presets_from_device
# ---------------------------------------------------------------------------


class TestSyncPresetsFromDevice:
    """Tests for POST /api/presets/{device_id}/sync."""

    def test_returns_200_with_synced_count(self, client, mock_service):
        mock_service.sync_presets_from_device = AsyncMock(return_value=4)
        r = client.post("/api/presets/DEV1/sync")
        assert r.status_code == 200
        assert "4" in r.json()["message"]
        assert r.json()["kept_stored_presets"] is False

    def test_gated_sync_returns_200_with_kept_stored_presets(
        self, client, mock_service
    ):
        """A speaker of another Marge server is not imported: 0 synced, presets kept."""
        mock_service.sync_presets_from_device = AsyncMock(return_value=None)
        r = client.post("/api/presets/DEV1/sync")
        assert r.status_code == 200
        assert "Synced 0 presets" in r.json()["message"]
        assert r.json()["kept_stored_presets"] is True

    def test_returns_404_when_device_not_found(self, client, mock_service):
        """ValueError from service (device not found) → 404."""
        mock_service.sync_presets_from_device = AsyncMock(
            side_effect=ValueError("Device DEV1 not found")
        )
        r = client.post("/api/presets/DEV1/sync")
        assert r.status_code == 404

    def test_returns_502_on_device_unreachable(self, client, mock_service):
        """Unexpected exception (device unreachable) → 502."""
        mock_service.sync_presets_from_device = AsyncMock(
            side_effect=RuntimeError("connection refused")
        )
        r = client.post("/api/presets/DEV1/sync")
        assert r.status_code == 502


class TestSetDlnaPreset:
    """Tests for POST /api/presets/dlna."""

    _PAYLOAD = dict(
        device_id="DEV1", preset_number=1, server_id="uuid:abc", object_id="42"
    )

    def test_post_dlna_returns_201_with_dlna_true(self, client, mock_service):
        mock_service.set_dlna_preset = AsyncMock(
            return_value=_make_preset(
                source="STORED_MUSIC", source_account="uuid:abc/0"
            )
        )
        r = client.post("/api/presets/dlna", json=self._PAYLOAD)
        assert r.status_code == 201
        assert r.json()["dlna"] is True
        assert r.json()["source_account"] == "uuid:abc/0"
        mock_service.set_dlna_preset.assert_awaited_once_with(
            "DEV1",
            1,
            "uuid:abc",
            "0",
            "42",
            False,
            index=None,
            artwork_url=None,
            artist=None,
        )

    def test_post_dlna_passes_index_and_artwork_hints(self, client, mock_service):
        mock_service.set_dlna_preset = AsyncMock(
            return_value=_make_preset(
                source="STORED_MUSIC", source_account="uuid:abc/0"
            )
        )
        payload = {
            **self._PAYLOAD,
            "index": 12,
            "artwork_url": "http://nas/a.jpg",
            "artist": "Some Artist",
        }
        r = client.post("/api/presets/dlna", json=payload)
        assert r.status_code == 201
        mock_service.set_dlna_preset.assert_awaited_once_with(
            "DEV1",
            1,
            "uuid:abc",
            "0",
            "42",
            False,
            index=12,
            artwork_url="http://nas/a.jpg",
            artist="Some Artist",
        )

    def test_slot_out_of_range_422(self, client):
        r = client.post("/api/presets/dlna", json={**self._PAYLOAD, "preset_number": 7})
        assert r.status_code == 422

    def test_get_presets_reports_dlna_false_for_radio(self, client, mock_service):
        mock_service.get_all_presets = AsyncMock(return_value=[_make_preset()])
        r = client.get("/api/presets/DEV1")
        assert r.json()[0]["dlna"] is False
        assert r.json()[0]["source_account"] is None


# ---------------------------------------------------------------------------
# GET answers from the DB, then syncs the speaker in the background (T1)
# ---------------------------------------------------------------------------


class TestGetPresetsCacheFirst:
    @pytest.fixture
    def live(self, monkeypatch):
        from unittest.mock import MagicMock

        from opencloudtouch.core.config import get_config
        from opencloudtouch.presets.service import PresetService

        monkeypatch.delenv("OCT_MOCK_MODE", raising=False)
        rows: dict[int, Preset] = {}
        repo = MagicMock()
        repo.get_preset = AsyncMock(side_effect=lambda _d, n: rows.get(n))

        def _save(p: Preset) -> Preset:
            p.id = p.preset_number
            rows[p.preset_number] = p
            return p

        repo.set_preset = AsyncMock(side_effect=_save)
        repo.clear_preset = AsyncMock(
            side_effect=lambda _d, n: int(rows.pop(n, None) is not None)
        )
        repo.get_all_presets = AsyncMock(
            side_effect=lambda _d: [rows[n] for n in sorted(rows)]
        )
        device_repo = MagicMock()
        device_repo.get_by_device_id = AsyncMock(return_value=MagicMock(ip="192.0.2.5"))
        service = PresetService(repo, device_repo)
        service._fetch_device_presets = AsyncMock()
        # The speaker uses this OCT as its Marge server, so the import gate passes
        port = get_config().port
        service._fetch_marge_url = AsyncMock(
            return_value=f"http://content.api.bose.io:{port}"
        )
        service.on_presets_changed = AsyncMock()
        app.state.speaker_lock = SpeakerLock()
        app.dependency_overrides[get_preset_service] = lambda: service
        yield service, rows
        app.dependency_overrides.clear()

    @staticmethod
    def _speaker(name: str, location: str) -> bytes:
        return (
            '<presets><preset id="1"><ContentItem source="TUNEIN" '
            f'location="{location}"><itemName>{name}</itemName>'
            "</ContentItem></preset></presets>"
        ).encode()

    def test_get_answers_from_db_and_publishes_the_speaker_list(self, live):
        service, rows = live
        rows[1] = _make_preset(device_id="DEV1", station_name="Old")
        service._fetch_device_presets.return_value = self._speaker("New", "/v1/s9")

        body = TestClient(app).get("/api/presets/DEV1").json()

        assert [p["station_name"] for p in body] == ["Old"]
        service.on_presets_changed.assert_awaited_once()
        device_id, pushed = service.on_presets_changed.await_args.args
        assert device_id == "DEV1"
        assert [(p["preset_number"], p["station_name"]) for p in pushed] == [(1, "New")]
        assert pushed[0]["dlna"] is False

    def test_get_publishes_nothing_when_the_speaker_matches(self, live):
        service, _ = live
        service._fetch_device_presets.return_value = self._speaker("Same", "/v1/s1")
        client = TestClient(app)
        client.get("/api/presets/DEV1")  # imports the speaker list
        service.on_presets_changed.reset_mock()

        body = client.get("/api/presets/DEV1").json()

        assert [p["station_name"] for p in body] == ["Same"]
        service.on_presets_changed.assert_not_awaited()

    def test_get_presets_speaker_offline_returns_db_rows(self, live, caplog):
        from opencloudtouch.core.exceptions import DeviceConnectionError

        service, rows = live
        rows[2] = _make_preset(device_id="DEV1", preset_number=2)
        service._fetch_device_presets.side_effect = DeviceConnectionError(
            "192.0.2.5", "offline"
        )

        response = TestClient(app).get("/api/presets/DEV1")

        assert response.status_code == 200
        assert [p["preset_number"] for p in response.json()] == [2]
        assert "speaker presets unreadable" in caplog.text.lower()
        service.on_presets_changed.assert_not_awaited()


class TestSourceTab:
    """B3: set requests may send source_tab; responses always report one."""

    def test_set_passes_source_tab_and_response_reports_it(self, client, mock_service):
        mock_service.set_preset = AsyncMock(
            return_value=_make_preset(source_tab="tunein")
        )
        r = client.post(
            "/api/presets/set", json={**_SET_PAYLOAD, "source_tab": "tunein"}
        )
        assert r.status_code == 201
        assert r.json()["source_tab"] == "tunein"
        assert mock_service.set_preset.await_args.kwargs["source_tab"] == "tunein"

    def test_set_without_source_tab_passes_none(self, client, mock_service):
        mock_service.set_preset = AsyncMock(return_value=_make_preset())
        r = client.post("/api/presets/set", json=_SET_PAYLOAD)
        assert r.json()["source_tab"] == "stream"
        assert mock_service.set_preset.await_args.kwargs["source_tab"] is None

    def test_set_rejects_an_unknown_source_tab(self, client, mock_service):
        r = client.post(
            "/api/presets/set", json={**_SET_PAYLOAD, "source_tab": "spotify"}
        )
        assert r.status_code == 422
        mock_service.set_preset.assert_not_called()

    def test_get_reports_dlna_tab_for_unmarked_dlna(self, client, mock_service):
        mock_service.get_preset = AsyncMock(
            return_value=_make_preset(source="STORED_MUSIC", source_account="u/0")
        )
        assert client.get("/api/presets/DEV1/1").json()["source_tab"] == "dlna"


class TestSetDlnaPresetFromRecent:
    """Tests for POST /api/presets/dlna/from-recent."""

    _PAYLOAD = dict(device_id="DEV1", preset_number=3, recent_id=9)

    @pytest.fixture
    def recents(self):
        from opencloudtouch.core.dependencies import get_recents_service
        from opencloudtouch.recents.models import RecentPlay

        service = AsyncMock()
        mine = RecentPlay("DEV1", "STORED_MUSIC", "42 TRACK", "Song", id=9)
        service.get_recents = AsyncMock(return_value=[mine])
        app.dependency_overrides[get_recents_service] = lambda: service
        return service, mine

    def test_saves_the_devices_recent_and_returns_201(
        self, client, mock_service, recents
    ):
        service, mine = recents
        mock_service.set_dlna_preset_from_recent = AsyncMock(
            return_value=_make_preset(
                source="STORED_MUSIC", source_account="uuid:abc/0"
            )
        )
        r = client.post(
            "/api/presets/dlna/from-recent", json={**self._PAYLOAD, "confirm": True}
        )
        assert r.status_code == 201
        assert r.json()["dlna"] is True
        service.get_recents.assert_awaited_once_with("DEV1")
        mock_service.set_dlna_preset_from_recent.assert_awaited_once_with(
            "DEV1", 3, mine, True
        )

    def test_unknown_recent_id_passes_none(self, client, mock_service, recents):
        mock_service.set_dlna_preset_from_recent = AsyncMock(
            return_value=_make_preset(source="STORED_MUSIC")
        )
        client.post(
            "/api/presets/dlna/from-recent", json={**self._PAYLOAD, "recent_id": 5}
        )
        mock_service.set_dlna_preset_from_recent.assert_awaited_once_with(
            "DEV1", 3, None, False
        )

    def test_other_devices_recent_is_never_offered(self, client, mock_service, recents):
        service, _ = recents
        mock_service.set_dlna_preset_from_recent = AsyncMock(
            return_value=_make_preset(source="STORED_MUSIC")
        )
        client.post(
            "/api/presets/dlna/from-recent", json={**self._PAYLOAD, "device_id": "DEV2"}
        )
        service.get_recents.assert_awaited_once_with("DEV2")
        mock_service.set_dlna_preset_from_recent.assert_awaited_once_with(
            "DEV2", 3, None, False
        )

    def test_slot_out_of_range_422(self, client, recents):
        r = client.post(
            "/api/presets/dlna/from-recent", json={**self._PAYLOAD, "preset_number": 0}
        )
        assert r.status_code == 422
