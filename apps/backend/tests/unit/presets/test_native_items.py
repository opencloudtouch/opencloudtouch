"""GAP-36 (Milestone 5, task 20): presets and recents of sources OCT does not model itself
(SPOTIFY and others) come back to the speaker exactly as it reported them.

Live shape of a SPOTIFY preset (2026-12-05, pkg-05 B.3): type DO_NOT_RESUME, a non-empty
sourceAccount, isPresetable="false" and a /playback/container/... location. OCT used to send it
back as a radio item (type stationurl, empty account, Orion-wrapped location), and the speaker
replaced its slot with that.
"""

from __future__ import annotations

import sqlite3
from types import SimpleNamespace

import pytest
from defusedxml import ElementTree as ET

from opencloudtouch.marge.xml_builder import build_preset_xml, build_recents_xml
from opencloudtouch.presets.parser import DevicePresetParser
from opencloudtouch.presets.repository import PresetRepository

_SPOTIFY = (
    '<preset id="3" createdOn="1" updatedOn="1">'
    '<ContentItem source="SPOTIFY" type="DO_NOT_RESUME" '
    'location="/playback/container/c3BvdGlmeTpwbGF5bGlzdDox" '
    'sourceAccount="SpotifyConnectUserName" isPresetable="false">'
    "<itemName>My Mix</itemName><containerArt>http://art/1.jpg</containerArt>"
    "</ContentItem></preset>"
)


def _item_attrs(elem) -> dict:
    item = elem.find("ContentItem")
    return {**item.attrib, "itemName": item.findtext("itemName")}


def test_a_spotify_preset_keeps_its_own_content_item():
    preset = DevicePresetParser().parse_element(ET.fromstring(_SPOTIFY), "D1")

    assert preset is not None
    assert preset.source == "SPOTIFY"
    assert preset.native_item is not None
    assert 'type="DO_NOT_RESUME"' in preset.native_item
    assert 'isPresetable="false"' in preset.native_item


def test_full_hands_the_speakers_item_back_unchanged():
    preset = DevicePresetParser().parse_element(ET.fromstring(_SPOTIFY), "D1")

    built = build_preset_xml(preset)

    assert built.get("id") == "3"
    assert _item_attrs(built) == _item_attrs(ET.fromstring(_SPOTIFY))
    assert built.find("ContentItem").findtext("containerArt") == "http://art/1.jpg"


def test_radio_presets_are_not_stored_verbatim():
    radio = (
        '<preset id="1"><ContentItem source="INTERNET_RADIO" location="http://r/1">'
        "<itemName>R</itemName></ContentItem></preset>"
    )
    preset = DevicePresetParser().parse_element(ET.fromstring(radio), "D1")

    assert preset.native_item is None


@pytest.mark.asyncio
async def test_native_item_survives_the_database(tmp_path):
    repo = PresetRepository(tmp_path / "p.db")
    await repo.initialize()
    preset = DevicePresetParser().parse_element(ET.fromstring(_SPOTIFY), "D1")

    await repo.set_preset(preset)
    stored = await repo.get_preset("D1", 3)
    await repo.close()

    assert stored.native_item == preset.native_item


@pytest.mark.asyncio
async def test_upgrade_from_the_previous_schema_keeps_existing_presets(tmp_path):
    db = tmp_path / "old.db"
    first = PresetRepository(db)
    await first.initialize()
    await first.close()
    # Simulate the previous release: same table without the new column
    con = sqlite3.connect(db)
    con.execute(
        "INSERT INTO presets (device_id, preset_number, station_uuid, station_name, "
        "station_url, created_at, updated_at) VALUES "
        "('D1', 1, 'u', 'Old', 'http://old', '2026-01-01T00:00:00', '2026-01-01T00:00:00')"
    )
    con.execute("ALTER TABLE presets DROP COLUMN native_item")
    con.execute("DELETE FROM schema_versions WHERE version = 5")
    con.commit()
    con.close()

    upgraded = PresetRepository(db)
    await upgraded.initialize()
    kept = await upgraded.get_preset("D1", 1)
    await upgraded.close()

    assert kept.station_name == "Old"
    assert kept.native_item is None


def test_recents_keep_the_speakers_item_type():
    recent = SimpleNamespace(
        source="SPOTIFY",
        location="/playback/container/c3BvdGlmeTpwbGF5bGlzdDox",
        name="My Mix",
        source_account="SpotifyConnectUserName",
        item_type="DO_NOT_RESUME",
    )

    item = build_recents_xml([recent]).find("recent/ContentItem")

    assert item.get("type") == "DO_NOT_RESUME"
    assert item.get("sourceAccount") == "SpotifyConnectUserName"


def test_dlna_recents_still_carry_no_type():
    """T22 5c: the speaker's DLNA items have no type; OCT's track/folder marker stays internal."""
    recent = SimpleNamespace(
        source="STORED_MUSIC",
        location="1$4 TRACK",
        name="Song",
        source_account="uuid:server/0",
        item_type="track",
    )

    item = build_recents_xml([recent]).find("recent/ContentItem")

    assert item.get("type") == ""
