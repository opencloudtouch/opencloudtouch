"""Recents in Marge answers carry a DLNA item's account like presets do."""

from datetime import UTC, datetime

from opencloudtouch.marge.source_repository import MediaServerSource
from opencloudtouch.marge.xml_builder import build_recents_response_xml
from opencloudtouch.recents.models import RecentPlay

NOW = datetime(2026, 1, 1, tzinfo=UTC)
SERVER = "00000000-0000-0000-0000-000000000001"


def _stored() -> MediaServerSource:
    return MediaServerSource(20000001, "1234567", SERVER, "NAS", NOW, NOW)


def _dlna_recent() -> RecentPlay:
    return RecentPlay(
        device_id="AABBCCDDEEFF",
        source="STORED_MUSIC",
        location="148352 TRACK",
        name="Song",
        played_at=NOW,
        id=7,
        source_account=f"{SERVER}/0",
        item_type="track",
    )


def test_dlna_recent_references_its_registered_source_with_the_account():
    recent = build_recents_response_xml([_dlna_recent()], [_stored()]).find("recent")

    source = recent.find("source")
    assert source.get("id") == "20000001"
    assert source.findtext("username") == f"{SERVER}/0"
    assert recent.findtext("sourceid") == "20000001"
    assert recent.findtext("contentItemType") == ""


def test_dlna_recent_without_a_registered_source_keeps_the_account():
    recent = build_recents_response_xml([_dlna_recent()]).find("recent")

    assert recent.find("source").findtext("username") == f"{SERVER}/0"


def test_radio_recent_is_unchanged():
    radio = RecentPlay(
        device_id="AABBCCDDEEFF",
        source="LOCAL_INTERNET_RADIO",
        location="http://oct/orion/station?data=x",
        name="Radio",
        played_at=NOW,
        id=8,
        item_type="stationurl",
    )

    recent = build_recents_response_xml([radio]).find("recent")

    assert recent.findtext("contentItemType") == "stationurl"
    assert recent.findtext("sourceid") == "11"
    assert not recent.find("source").findtext("username")
