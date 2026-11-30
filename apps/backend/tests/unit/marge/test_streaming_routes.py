"""Tests for marge streaming-specific and auxiliary routes."""

from datetime import UTC, datetime
from unittest.mock import AsyncMock, MagicMock
from xml.etree import ElementTree

import pytest

from opencloudtouch.marge.routes import (
    blacklist_check,
    get_sourceproviders,
    power_on,
    scmudc_reporting,
    set_marge_account,
    streaming_full_account,
    streaming_power_on,
    streaming_sourceproviders,
    streaming_token,
)
from opencloudtouch.marge.service import MargeService
from opencloudtouch.marge.source_repository import MediaServerSource


def _request(host="192.0.2.10", authorization=None):
    headers = {"authorization": authorization} if authorization else {}
    return MagicMock(client=MagicMock(host=host), headers=headers)


class TestPowerOnEndpoint:
    @pytest.mark.asyncio
    async def test_power_on_post_returns_204(self):
        """POST power_on returns 204 No Content."""
        result = await power_on("689E194F7D2F")
        assert result.status_code == 204

    @pytest.mark.asyncio
    async def test_power_on_accepts_any_device_id(self):
        result = await power_on("AABBCCDDEEFF")
        assert result.status_code == 204


class TestGetSourceprovidersEndpoint:
    @pytest.mark.asyncio
    async def test_returns_200_xml(self):
        result = await get_sourceproviders("689E194F7D2F")
        assert result.status_code == 200
        assert "xml" in result.media_type

    @pytest.mark.asyncio
    async def test_contains_tunein_provider(self):
        result = await get_sourceproviders("AABBCCDDEEFF")
        root = ElementTree.fromstring(result.body.decode())
        assert root.tag == "sourceproviders"
        providers = root.findall("sourceProvider")
        assert len(providers) >= 1
        names = [p.get("source") for p in providers]
        assert "TUNEIN" in names

    @pytest.mark.asyncio
    async def test_all_providers_available(self):
        result = await get_sourceproviders("689E194F7D2F")
        root = ElementTree.fromstring(result.body.decode())
        for src in root.findall("sourceProvider"):
            assert src.get("status") == "AVAILABLE"


class TestStreamingPowerOn:
    @pytest.mark.asyncio
    async def test_returns_200(self):
        result = await streaming_power_on()
        assert result.status_code == 200

    @pytest.mark.asyncio
    async def test_media_type_is_bose_streaming(self):
        result = await streaming_power_on()
        assert "bose.streaming" in result.media_type


class TestStreamingSourceproviders:
    @pytest.mark.asyncio
    async def test_returns_200(self):
        result = await streaming_sourceproviders()
        assert result.status_code == 200

    @pytest.mark.asyncio
    async def test_contains_tunein_provider(self):
        result = await streaming_sourceproviders()
        root = ElementTree.fromstring(result.body.decode())
        assert root.tag == "sourceProviders"
        providers = root.findall("sourceprovider")
        assert len(providers) >= 1
        names = [p.find("name").text for p in providers if p.find("name") is not None]
        assert "TUNEIN" in names

    @pytest.mark.asyncio
    async def test_tunein_has_correct_id(self):
        result = await streaming_sourceproviders()
        root = ElementTree.fromstring(result.body.decode())
        tunein = next(
            (
                p
                for p in root.findall("sourceprovider")
                if p.find("name") is not None and p.find("name").text == "TUNEIN"
            ),
            None,
        )
        assert tunein is not None
        assert tunein.get("id") == "25"

    @pytest.mark.asyncio
    async def test_media_type_is_bose_streaming(self):
        result = await streaming_sourceproviders()
        assert "bose.streaming" in result.media_type

    @pytest.mark.asyncio
    async def test_contains_local_internet_radio(self):
        result = await streaming_sourceproviders()
        root = ElementTree.fromstring(result.body.decode())
        names = [
            p.find("name").text
            for p in root.findall("sourceprovider")
            if p.find("name") is not None
        ]
        assert "LOCAL_INTERNET_RADIO" in names


class TestStreamingFullAccount:
    """Tests for /streaming/account/{account_id}/full (fixes #188)."""

    @pytest.mark.asyncio
    async def test_returns_200_with_empty_presets(self):
        mock_marge = AsyncMock(spec=MargeService)
        mock_marge.resolve_caller = AsyncMock(return_value=("AABB", None))
        mock_marge.get_full_account = AsyncMock(return_value=([], []))

        result = await streaming_full_account("3784726", _request(), mock_marge)
        assert result.status_code == 200

    @pytest.mark.asyncio
    @pytest.mark.parametrize("host", ["192.0.2.10", None])
    async def test_unmatched_caller_gets_503_without_body(self, host, caplog):
        """Unknown IP or account: empty <devices/> would wipe the speaker (T35)."""
        mock_marge = AsyncMock(spec=MargeService)
        mock_marge.resolve_caller = AsyncMock(return_value=(None, None))
        request = _request(host) if host else MagicMock(client=None, headers={})

        result = await streaming_full_account("9999999", request, mock_marge)

        assert result.status_code == 503
        assert result.body == b""
        assert "9999999" in caplog.text

    @pytest.mark.asyncio
    async def test_matches_device_by_client_ip(self):
        mock_marge = AsyncMock(spec=MargeService)
        mock_marge.resolve_caller = AsyncMock(return_value=("AABB", None))
        mock_marge.get_full_account = AsyncMock(return_value=([], []))

        result = await streaming_full_account("acc", _request("192.0.2.7"), mock_marge)

        mock_marge.resolve_caller.assert_awaited_once_with("acc", "192.0.2.7", None)
        devices = ElementTree.fromstring(result.body.decode()).findall(
            "./devices/device"
        )
        assert [d.get("deviceid") for d in devices] == ["AABB"]

    @pytest.mark.asyncio
    async def test_authorization_is_passed_on_and_refresh_header_sent(self):
        mock_marge = AsyncMock(spec=MargeService)
        mock_marge.resolve_caller = AsyncMock(return_value=("AABB", "new-token"))
        mock_marge.get_full_account = AsyncMock(return_value=([], []))

        result = await streaming_full_account(
            "acc", _request(authorization="null"), mock_marge
        )

        mock_marge.resolve_caller.assert_awaited_once_with("acc", "192.0.2.10", "null")
        assert (b"Refresh", b"new-token") in result.raw_headers

    @pytest.mark.asyncio
    async def test_no_refresh_header_when_speaker_holds_the_token(self):
        mock_marge = AsyncMock(spec=MargeService)
        mock_marge.resolve_caller = AsyncMock(return_value=("AABB", None))
        mock_marge.get_full_account = AsyncMock(return_value=([], []))

        result = await streaming_full_account("acc", _request(), mock_marge)

        assert b"refresh" not in {k.lower() for k, _ in result.raw_headers}

    @pytest.mark.asyncio
    async def test_media_type_is_bose_streaming(self):
        mock_marge = AsyncMock(spec=MargeService)
        mock_marge.resolve_caller = AsyncMock(return_value=("AABB", None))
        mock_marge.get_full_account = AsyncMock(return_value=([], []))

        result = await streaming_full_account("3784726", _request(), mock_marge)
        assert "bose.streaming" in result.media_type

    @pytest.mark.asyncio
    async def test_returns_bose_account_xml(self):
        mock_marge = AsyncMock(spec=MargeService)
        mock_marge.resolve_caller = AsyncMock(return_value=("AABB", None))
        mock_marge.get_full_account = AsyncMock(return_value=([], []))

        result = await streaming_full_account("3784726", _request(), mock_marge)
        root = ElementTree.fromstring(result.body.decode())
        assert root.tag == "account"
        assert root.get("id") == "3784726"

    @pytest.mark.asyncio
    async def test_includes_presets_in_response(self):
        mock_preset = MagicMock()
        mock_preset.slot = 1
        mock_preset.source = "TUNEIN"
        mock_preset.location = "/v1/playback/station/s33828"
        mock_preset.name = "Radio NRW"
        mock_preset.image_url = ""
        mock_preset.created_at.timestamp.return_value = 1234567890
        mock_preset.updated_at.timestamp.return_value = 1234567890

        mock_marge = AsyncMock(spec=MargeService)
        mock_marge.resolve_caller = AsyncMock(return_value=("AABB", None))
        mock_marge.get_full_account = AsyncMock(return_value=([mock_preset], []))

        result = await streaming_full_account("3784726", _request(), mock_marge)
        root = ElementTree.fromstring(result.body.decode())
        assert len(root.findall("./devices/device/presets/preset")) == 1

    @pytest.mark.asyncio
    async def test_includes_recents_in_response(self):
        """Streaming endpoint must include recents (not empty list)."""
        mock_recent = MagicMock()
        mock_recent.source = "TUNEIN"
        mock_recent.location = "/v1/playback/station/s33828"
        mock_recent.name = "WDR 2"
        mock_recent.id = 42
        mock_recent.played_at = datetime(2026, 3, 29, 21, 33, tzinfo=UTC)
        mock_recent.source_account = None

        mock_marge = AsyncMock(spec=MargeService)
        mock_marge.resolve_caller = AsyncMock(return_value=("AABB", None))
        mock_marge.get_full_account = AsyncMock(return_value=([], [mock_recent]))

        result = await streaming_full_account("3784726", _request(), mock_marge)
        root = ElementTree.fromstring(result.body.decode())
        recents = root.findall("./devices/device/recents/recent")
        assert len(recents) == 1
        assert recents[0].get("id") == "42"
        assert recents[0].findtext("lastplayedat") == "2026-03-29T21:33:00.000+00:00"
        assert recents[0].findtext("sourceid") == "25"


class TestScmudcReporting:
    @pytest.mark.asyncio
    async def test_returns_200(self):
        result = await scmudc_reporting("689E194F7D2F")
        assert result.status_code == 200

    @pytest.mark.asyncio
    async def test_accepts_any_device_id(self):
        result = await scmudc_reporting("ANYTHING")
        assert result.status_code == 200


class TestStreamingToken:
    """Tests for /streaming/device/{device_id}/streaming_token (Issue #167)."""

    @pytest.mark.asyncio
    async def test_returns_200_json(self):
        result = await streaming_token("689E194F7D2F")
        assert result.status_code == 200
        assert result.media_type == "application/json"

    @pytest.mark.asyncio
    async def test_contains_access_token(self):
        import json

        result = await streaming_token("689E194F7D2F")
        body = json.loads(result.body.decode())
        assert "access_token" in body
        assert body["access_token"] == "opencloudtouch"

    @pytest.mark.asyncio
    async def test_contains_expires_in(self):
        import json

        result = await streaming_token("AABBCCDDEEFF")
        body = json.loads(result.body.decode())
        assert body["expires_in"] == 86400

    @pytest.mark.asyncio
    async def test_accepts_any_device_id(self):
        result = await streaming_token("ANYTHING")
        assert result.status_code == 200


class TestBlacklistCheck:
    """Tests for /v1/blacklist/{device_id} (Issue #167)."""

    @pytest.mark.asyncio
    async def test_get_returns_200_json(self):
        result = await blacklist_check("689E194F7D2F")
        assert result.status_code == 200
        assert result.media_type == "application/json"

    @pytest.mark.asyncio
    async def test_returns_not_blacklisted(self):
        import json

        result = await blacklist_check("689E194F7D2F")
        body = json.loads(result.body.decode())
        assert body["blacklisted"] is False
        assert body["items"] == []

    @pytest.mark.asyncio
    async def test_accepts_any_device_id(self):
        result = await blacklist_check("ANYTHING")
        assert result.status_code == 200


class TestSetMargeAccount:
    """Tests for /setMargeAccount (Issue #167 — margeAccountUUID)."""

    @pytest.mark.asyncio
    async def test_returns_200_xml(self):
        result = await set_marge_account()
        assert result.status_code == 200
        assert result.media_type == "application/xml"

    @pytest.mark.asyncio
    async def test_returns_status_xml(self):
        result = await set_marge_account()
        assert b"/setMargeAccount" in result.body


class TestAddRecent:
    """The speaker reports what it played via POST .../device/{id}/recent."""

    BODY = (
        "<recent><contentItemType>stationurl</contentItemType>"
        "<lastplayedat>2026-03-29T21:33:00+00:00</lastplayedat>"
        "<location>/v1/playback/station/s166521</location><name>SMOOTH JAZZ</name>"
        "<sourceid>25</sourceid></recent>"
    )
    URL = "/streaming/account/123/device/AABB/recent"

    @pytest.fixture
    def marge(self):
        from opencloudtouch.core.dependencies import get_marge_service
        from opencloudtouch.main import app

        service = AsyncMock(spec=MargeService)
        service.add_recent = AsyncMock(side_effect=lambda recent: _with_id(recent))
        service.recent_source = AsyncMock(return_value=("TUNEIN", None))
        app.dependency_overrides[get_marge_service] = lambda: service
        yield service
        app.dependency_overrides.pop(get_marge_service, None)

    def test_stores_recent_and_answers_201(self, marge):
        from fastapi.testclient import TestClient

        from opencloudtouch.main import app

        response = TestClient(app).post(self.URL, content=self.BODY)

        assert response.status_code == 201
        stored = marge.add_recent.await_args.args[0]
        assert (stored.device_id, stored.source, stored.name) == (
            "AABB",
            "TUNEIN",
            "SMOOTH JAZZ",
        )
        assert stored.location == "/v1/playback/station/s166521"
        root = ElementTree.fromstring(response.text)
        assert root.tag == "recent"
        assert root.get("id") == "7"
        assert root.findtext("sourceid") == "25"

    # Recorded from a speaker (2026-11-18), OCT URL and ids replaced by placeholders.
    RADIO_BODY = (
        "<recent><lastplayedat>2026-11-18T14:09:13+00:00</lastplayedat>"
        "<sourceid>11</sourceid><name>Absolut relax</name><location>"
        "http://oct.example:7777/core02/svc-bmx-adapter-orion/prod/orion/station"
        "?data=e30=</location><contentItemType>stationurl</contentItemType></recent>"
    )
    FOLDER_BODY = (
        "<recent><lastplayedat>2026-11-18T14:11:36+00:00</lastplayedat>"
        "<sourceid>20000001</sourceid><name> Daniel in the Den</name>"
        "<location>55810</location><contentItemType></contentItemType></recent>"
    )
    TRACK_BODY = FOLDER_BODY.replace("55810", "55811 TRACK")
    ACCOUNT = "4D696E69-0000-0000-0000-00000000000A/0"

    def _post(self, marge, body, resolved):
        from fastapi.testclient import TestClient

        from opencloudtouch.main import app

        marge.recent_source.return_value = resolved
        response = TestClient(app).post(self.URL, content=body)
        assert response.status_code == 201
        return marge.add_recent.await_args.args[0]

    def test_recorded_radio_recent_keeps_type_without_account(self, marge):
        stored = self._post(marge, self.RADIO_BODY, ("LOCAL_INTERNET_RADIO", None))

        marge.recent_source.assert_awaited_once_with("AABB", "11")
        assert (stored.source, stored.source_account, stored.item_type) == (
            "LOCAL_INTERNET_RADIO",
            None,
            "stationurl",
        )

    def test_recorded_dlna_folder_recent_resolves_the_account(self, marge):
        stored = self._post(marge, self.FOLDER_BODY, ("STORED_MUSIC", self.ACCOUNT))

        marge.recent_source.assert_awaited_once_with("AABB", "20000001")
        assert (stored.source, stored.source_account, stored.item_type) == (
            "STORED_MUSIC",
            self.ACCOUNT,
            "folder",
        )
        assert (stored.location, stored.name) == ("55810", "Daniel in the Den")

    def test_dlna_track_is_recognised_by_its_suffix(self, marge):
        stored = self._post(marge, self.TRACK_BODY, ("STORED_MUSIC", self.ACCOUNT))
        assert (stored.location, stored.item_type) == ("55811 TRACK", "track")

    @pytest.mark.parametrize(
        "body", ["not xml", "<other/>", "<recent><name>x</name></recent>"]
    )
    def test_rejects_unusable_body(self, marge, body):
        from fastapi.testclient import TestClient

        from opencloudtouch.main import app

        assert TestClient(app).post(self.URL, content=body).status_code == 400
        marge.add_recent.assert_not_awaited()


class TestRecentSource:
    """MargeService.recent_source resolves the sourceid of a reported recent."""

    @staticmethod
    def _service(account_uuid="acct", stored=None):
        devices = AsyncMock()
        devices.get_by_device_id = AsyncMock(
            return_value=MagicMock(marge_account_uuid=account_uuid)
        )
        sources = AsyncMock()
        now = datetime(2026, 11, 18, tzinfo=UTC)
        sources.get_by_id = AsyncMock(
            return_value=stored
            and MediaServerSource(20000001, "acct", stored, "Server", now, now)
        )
        return (
            MargeService(AsyncMock(), AsyncMock(), devices, source_repo=sources),
            sources,
        )

    @pytest.mark.asyncio
    async def test_media_server_id_resolves_to_stored_music_and_account(self):
        service, sources = self._service(stored="4D696E69-0000-0000-0000-00000000000A")

        assert await service.recent_source("AABB", "20000001") == (
            "STORED_MUSIC",
            "4D696E69-0000-0000-0000-00000000000A/0",
        )
        sources.get_by_id.assert_awaited_once_with("acct", 20000001)

    @pytest.mark.asyncio
    @pytest.mark.parametrize(
        "source_id,expected",
        [("11", "LOCAL_INTERNET_RADIO"), ("25", "TUNEIN"), ("50", "STORED_MUSIC")],
    )
    async def test_fixed_ids_use_the_source_type_table(self, source_id, expected):
        service, sources = self._service()

        assert await service.recent_source("AABB", source_id) == (expected, None)
        sources.get_by_id.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_unknown_ids_stay_raw_without_account(self):
        service, _ = self._service(stored=None)

        assert await service.recent_source("AABB", "20000009") == ("20000009", None)
        assert await service.recent_source("AABB", "") == ("", None)


def _with_id(recent):
    recent.id = 7
    return recent


class TestStreamingFullAccountSources:
    """/full appends stored servers and gates provider ids on the migration version."""

    @staticmethod
    def _marge(stored):
        marge = AsyncMock(spec=MargeService)
        marge.resolve_caller = AsyncMock(return_value=("AABB", None))
        marge.get_full_account = AsyncMock(return_value=([], []))
        marge.list_sources = AsyncMock(return_value=stored)
        return marge

    @staticmethod
    def _sources(result):
        return ElementTree.fromstring(result.body.decode()).findall("./sources/source")

    @pytest.mark.asyncio
    async def test_version_one_serves_catalogue_ids_and_stored_sources(self):
        now = datetime(2026, 11, 1, tzinfo=UTC)
        stored = MediaServerSource(20000000, "acc", "udn-1", "NAS", now, now)
        marge = self._marge([stored])
        migrations = AsyncMock()
        migrations.status = AsyncMock(return_value=(1, None))

        result = await streaming_full_account("acc", _request(), marge, migrations)

        sources = self._sources(result)
        aux = next(s for s in sources if s.findtext("name") == "AUX")
        assert (aux.get("id"), aux.findtext("sourceproviderid")) == ("41", "9")
        assert sources[-1].findtext("username") == "udn-1/0"
        marge.list_sources.assert_awaited_once_with("acc")
        migrations.status.assert_awaited_once_with("AABB")

    @pytest.mark.asyncio
    async def test_full_serves_native_dlna_preset_with_stored_source(self):
        from opencloudtouch.presets.models import Preset

        now = datetime(2026, 11, 1, tzinfo=UTC)
        stored = MediaServerSource(20000002, "acc", "udn-1", "NAS", now, now)
        preset = Preset(
            "AABB", 6, "", "Song", "130032 TRACK", None, None, "STORED_MUSIC", "udn-1/0"
        )
        marge = self._marge([stored])
        marge.get_full_account = AsyncMock(return_value=([preset], []))

        result = await streaming_full_account("acc", _request(), marge, None)

        root = ElementTree.fromstring(result.body.decode())
        entry = root.find("./devices/device/presets/preset")
        assert entry.findtext("location") == "130032 TRACK"
        assert entry.find("source").get("id") == "20000002"
        assert entry.find("source").findtext("sourceproviderid") == "50"

    @pytest.mark.asyncio
    async def test_version_zero_and_no_service_keep_old_ids(self):
        zero = AsyncMock()
        zero.status = AsyncMock(return_value=(0, None))
        for migrations in (zero, None):
            result = await streaming_full_account(
                "acc", _request(), self._marge([]), migrations
            )
            aux = next(s for s in self._sources(result) if s.findtext("name") == "AUX")
            assert aux.findtext("sourceproviderid") == "41"
