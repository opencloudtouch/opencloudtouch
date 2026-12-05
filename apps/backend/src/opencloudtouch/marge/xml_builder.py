"""XML builder functions for marge responses."""

import base64
import json
import logging
from datetime import UTC
from typing import Any
from xml.etree import ElementTree as ET

from defusedxml.ElementTree import fromstring as parse_xml_string

from opencloudtouch.core.config import get_config
from opencloudtouch.core.source_types import BASE_SOURCES
from opencloudtouch.marge.source_repository import MediaServerSource

logger = logging.getLogger(__name__)


_ORION_PATH = "/svc-bmx-adapter-orion/prod/orion/station?data="


def build_orion_location(station_url: str, station_name: str, image_url: str) -> str:
    """Build Orion adapter location URL for LOCAL_INTERNET_RADIO presets.

    Encodes stream data as base64 JSON, matching the format used by
    client_adapter._build_preset_payload(). This ensures the Marge boot-sync
    response produces the same ContentItem location as /storePreset.
    """
    oct_base = get_config().station_descriptor_base_url
    stream_data = {
        "streamUrl": station_url,
        "name": station_name,
        "imageUrl": image_url,
    }
    b64 = base64.urlsafe_b64encode(json.dumps(stream_data).encode()).decode()
    return f"{oct_base}/core02{_ORION_PATH}{b64}"


def build_preset_xml(preset: Any) -> ET.Element:
    """Build XML element for a single preset.

    Supports two preset types:
    - SoundTouch presets (tests/mocks): slot, source, location, name, image_url
    - RadioBrowser presets (real): preset_number, station_name, station_url, station_favicon

    Args:
        preset: Preset model (either SoundTouch or RadioBrowser format)

    Returns:
        XML Element for <preset>
    """
    native_item = getattr(preset, "native_item", None)
    if isinstance(native_item, str) and native_item:
        # A source OCT does not model (SPOTIFY, ...): the speaker's own ContentItem
        # verbatim, so /full never replaces its slot with a radio-shaped item (GAP-36).
        preset_elem = ET.Element("preset")
        preset_elem.set("id", str(preset.preset_number))
        preset_elem.set("createdOn", str(int(preset.created_at.timestamp())))
        preset_elem.set("updatedOn", str(int(preset.updated_at.timestamp())))
        preset_elem.append(parse_xml_string(native_item))
        return preset_elem

    native = getattr(preset, "is_dlna", False) is True
    # Determine preset type and extract attributes
    if native:
        # Native DLNA item exactly as the speaker stored it (T21 4i: an Orion URL
        # in /full overwrote the speaker's slot on every sync).
        preset_id = str(preset.preset_number)
        source = "STORED_MUSIC"
        location = preset.station_url
        name = preset.station_name
        image_url = preset.station_favicon or ""
    elif hasattr(preset, "slot"):
        # SoundTouch preset (mock/test format)
        preset_id = str(preset.slot)
        source = preset.source
        location = preset.location
        name = preset.name
        image_url = getattr(preset, "image_url", "")
    else:
        # RadioBrowser preset (real format)
        preset_id = str(preset.preset_number)
        source = getattr(preset, "source", None) or "LOCAL_INTERNET_RADIO"
        if source not in _sources_by_name():
            # e.g. INTERNET_RADIO imported from a speaker: without a known <source>
            # the speaker drops the preset; the Orion location plays it anyway.
            source = "LOCAL_INTERNET_RADIO"
        name = preset.station_name
        image_url = preset.station_favicon or ""
        # Build Orion adapter URL so the device resolves streams via BMX
        # instead of attempting direct playback of raw stream URLs.
        if source == "TUNEIN":
            location = getattr(preset, "station_url", "") or ""
            if location and not location.startswith("/"):
                logger.warning(
                    "TUNEIN preset %s has non-relative location: %s",
                    preset_id,
                    location[:80],
                )
        elif _ORION_PATH in preset.station_url:
            # Imported preset without stream URL kept its Orion location: no second wrap.
            location = preset.station_url
        else:
            location = build_orion_location(preset.station_url, name, image_url)

    preset_elem = ET.Element("preset")
    preset_elem.set("id", preset_id)
    preset_elem.set("createdOn", str(int(preset.created_at.timestamp())))
    preset_elem.set("updatedOn", str(int(preset.updated_at.timestamp())))

    # ContentItem child element
    content_item = ET.SubElement(preset_elem, "ContentItem")
    content_item.set("source", source)
    if not native:  # the speaker's own STORED_MUSIC items carry no type (T12)
        content_item.set("type", "stationurl")
    content_item.set("location", location)
    content_item.set("sourceAccount", preset.source_account if native else "")
    content_item.set("isPresetable", "true")

    # itemName
    item_name = ET.SubElement(content_item, "itemName")
    item_name.text = name

    # containerArt (if available)
    if image_url:
        container_art = ET.SubElement(content_item, "containerArt")
        container_art.text = image_url

    return preset_elem


def build_presets_xml(presets: list[Any]) -> ET.Element:
    """Build XML element for presets list.

    Args:
        presets: List of preset models

    Returns:
        XML Element for <presets>
    """
    presets_elem = ET.Element("presets")

    for preset in presets:
        preset_xml = build_preset_xml(preset)
        presets_elem.append(preset_xml)

    return presets_elem


def build_recents_xml(recents: list[Any] | None = None) -> ET.Element:
    """Build XML element for recents list.

    Args:
        recents: List of recent items (optional)

    Returns:
        XML Element for <recents>
    """
    recents_elem = ET.Element("recents")

    if recents:
        for recent in recents:
            recent_elem = ET.SubElement(recents_elem, "recent")

            content_item = ET.SubElement(recent_elem, "ContentItem")
            content_item.set("source", recent.source)
            # A DLNA item has no type and needs its account (T22 5c), like presets; any
            # other type the speaker reported (e.g. SPOTIFY's DO_NOT_RESUME) is kept (GAP-36).
            account = getattr(recent, "source_account", None) or ""
            # (OCT's own track/folder marker of a DLNA item never goes to the speaker)
            item_type = getattr(recent, "item_type", None)
            if not isinstance(item_type, str) or recent.source == "STORED_MUSIC":
                item_type = None
            content_item.set("type", item_type or ("" if account else "stationurl"))
            content_item.set("location", recent.location)
            if account:
                content_item.set("sourceAccount", account)

            item_name = ET.SubElement(content_item, "itemName")
            item_name.text = recent.name

    return recents_elem


def build_sources_xml() -> ET.Element:
    """Build XML element for available sources.

    Returns:
        XML Element for <sources>
    """
    sources_elem = ET.Element("sources")

    for src in BASE_SOURCES:
        source_elem = ET.SubElement(sources_elem, "source")
        source_elem.set("source", src.source_type)
        source_elem.set("status", "AVAILABLE")

    return sources_elem


def build_devices_xml(devices: list[Any] | None = None) -> ET.Element:
    """Build XML element for multiroom devices list.

    Args:
        devices: List of devices (optional, for multiroom)

    Returns:
        XML Element for <devices>
    """
    devices_elem = ET.Element("devices")

    # For now, return empty list (multiroom not implemented)
    if devices:
        for device in devices:
            device_elem = ET.SubElement(devices_elem, "device")
            device_elem.set("deviceId", device.device_id)
            device_elem.set("name", device.name)

    return devices_elem


def build_full_account_xml(
    presets: list[Any], recents: list[Any] | None = None
) -> ET.Element:
    """Build XML element for full account sync.

    Args:
        presets: List of preset models
        recents: List of recent items (optional)

    Returns:
        XML Element for <boseAccount>
    """
    account_elem = ET.Element("boseAccount")
    account_elem.set("version", "1.0")

    # Add presets
    presets_xml = build_presets_xml(presets)
    account_elem.append(presets_xml)

    # Add recents
    recents_xml = build_recents_xml(recents)
    account_elem.append(recents_xml)

    # Add sources
    sources_xml = build_sources_xml()
    account_elem.append(sources_xml)

    return account_elem


def _source_element(
    parent: ET.Element, src: Any, catalogue_ids: bool = False
) -> ET.Element:
    source = ET.SubElement(parent, "source", {"id": src.streaming_id, "type": "Audio"})
    ET.SubElement(source, "createdOn").text = src.created_on
    ET.SubElement(source, "credential", {"type": "token"})
    ET.SubElement(source, "name").text = src.source_type
    ET.SubElement(source, "sourceproviderid").text = (
        src.provider_id if catalogue_ids else src.streaming_id
    )
    ET.SubElement(source, "sourcename").text = src.source_type
    ET.SubElement(source, "sourceSettings")
    ET.SubElement(source, "updatedOn").text = src.created_on
    ET.SubElement(source, "username")
    return source


def stored_music_source_element(
    parent: ET.Element, src: MediaServerSource, catalogue_ids: bool = False
) -> None:
    """A media server registered through OCT, with the default STORED_MUSIC provider.

    Version 0 serves the old id 50, the catalogue id 7 only from version 1: a
    provider id missing from the speaker's catalogue makes it INVALID_SOURCE (T20).
    """
    default = _sources_by_name()["STORED_MUSIC"]
    el = ET.SubElement(parent, "source", {"id": str(src.source_id), "type": "Audio"})
    ET.SubElement(el, "createdOn").text = src.created_at.isoformat()
    ET.SubElement(el, "credential", {"type": "token"})
    ET.SubElement(el, "name").text = src.account
    ET.SubElement(el, "sourceproviderid").text = (
        default.provider_id if catalogue_ids else default.streaming_id
    )
    ET.SubElement(el, "sourcename").text = src.display_name
    ET.SubElement(el, "sourceSettings")
    ET.SubElement(el, "updatedOn").text = src.updated_at.isoformat()
    ET.SubElement(el, "username").text = src.account


_EPOCH = "2018-01-01T00:00:00.000+00:00"


def _sources_by_name() -> dict[str, Any]:
    return {src.source_type: src for src in BASE_SOURCES}


def source_name_for_id(streaming_id: str) -> str | None:
    """Source type for the Marge source id a speaker reports (e.g. "25" -> TUNEIN)."""
    for src in BASE_SOURCES:
        if src.streaming_id == streaming_id:
            return src.source_type
    return None


def _format_time(moment: Any) -> str:
    return moment.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.000+00:00")


def build_recent_response_xml(recent: Any) -> ET.Element:
    """Answer of ``POST .../device/{id}/recent``: the stored recent as a flat ``<recent>``."""
    now = _format_time(recent.played_at)
    element = ET.Element("recent", {"id": str(recent.id or 0)})
    ET.SubElement(element, "contentItemType").text = "stationurl"
    ET.SubElement(element, "createdOn").text = now
    ET.SubElement(element, "lastplayedat").text = now
    ET.SubElement(element, "location").text = recent.location
    ET.SubElement(element, "name").text = recent.name
    src = _sources_by_name().get(recent.source)
    if src is not None:
        _source_element(element, src)
    ET.SubElement(element, "sourceid").text = src.streaming_id if src else ""
    ET.SubElement(element, "updatedOn").text = now
    return element


def _item_children(
    parent: ET.Element,
    item: ET.Element,
    now: str,
    stored_sources: list[MediaServerSource] | None = None,
    catalogue_ids: bool = False,
) -> None:
    """Fill the shared preset/recent children from a ``<ContentItem>`` element.

    A STORED_MUSIC item with an account references the account's registered
    media-server source, else the default STORED_MUSIC source carrying the account.
    """
    content = item.find("ContentItem")
    assert content is not None
    ET.SubElement(parent, "containerArt").text = content.findtext("containerArt") or ""
    ET.SubElement(parent, "contentItemType").text = content.get("type", "")
    ET.SubElement(parent, "createdOn").text = now
    ET.SubElement(parent, "location").text = content.get("location", "")
    ET.SubElement(parent, "name").text = content.findtext("itemName") or ""
    account = content.get("sourceAccount", "")
    stored = next(
        (s for s in stored_sources or [] if account and s.account == account), None
    )
    src = _sources_by_name().get(content.get("source", ""))
    if stored is not None:
        stored_music_source_element(parent, stored, catalogue_ids)
    elif src is not None:
        # Radio keeps its old ids; only a native item follows the version (I-1).
        el = _source_element(parent, src, catalogue_ids and bool(account))
        if account:
            # Without the account the speaker stores sourceAccount="" (T22 5c).
            el.find("name").text = account  # type: ignore[union-attr]
            el.find("username").text = account  # type: ignore[union-attr]
    ET.SubElement(parent, "updatedOn").text = now
    ET.SubElement(parent, "username")


def build_preset_response_xml(
    preset: Any,
    stored_sources: list[MediaServerSource] | None = None,
    catalogue_ids: bool = False,
) -> ET.Element:
    """One ``<preset buttonNumber>`` entry as the speaker's Marge calls expect it."""
    element = build_preset_xml(preset)
    entry = ET.Element("preset", {"buttonNumber": element.get("id", "")})
    _item_children(entry, element, _EPOCH, stored_sources, catalogue_ids)
    return entry


def build_recents_response_xml(
    recents: list[Any] | None,
    stored_sources: list[MediaServerSource] | None = None,
    catalogue_ids: bool = False,
) -> ET.Element:
    """``<recents>`` as listed in ``/full`` and answered to ``GET .../recents``."""
    recent_list = ET.Element("recents")
    for stored, recent in zip(recents or [], build_recents_xml(recents)):
        entry = ET.SubElement(recent_list, "recent", {"id": str(stored.id or 0)})
        _item_children(entry, recent, _EPOCH, stored_sources, catalogue_ids)
        ET.SubElement(entry, "lastplayedat").text = _format_time(stored.played_at)
        source = entry.find("source")
        ET.SubElement(entry, "sourceid").text = (
            source.get("id", "") if source is not None else ""
        )
    return recent_list


def build_streaming_account_xml(
    account_id: str,
    device_id: str | None = None,
    presets: list[Any] | None = None,
    recents: list[Any] | None = None,
    stored_sources: list[MediaServerSource] | None = None,
    catalogue_ids: bool = False,
) -> ET.Element:
    """Build the ``<account>`` document the speaker's own Marge sync expects.

    The speaker rejects any other root element ("account expected") and then
    fails its sync, which also breaks group creation (error 5580).
    Shape as the speaker sends and expects it. ``catalogue_ids`` serves the Bose
    provider ids (migration version >= 1); stored media servers follow the defaults.
    """
    now = _EPOCH
    account = ET.Element("account", {"id": account_id})
    ET.SubElement(account, "accountStatus").text = "OK"
    devices = ET.SubElement(account, "devices")
    if device_id:
        device = ET.SubElement(devices, "device", {"deviceid": device_id})
        ET.SubElement(device, "createdOn").text = now
        preset_list = ET.SubElement(device, "presets")
        for preset in presets or []:
            preset_list.append(
                build_preset_response_xml(preset, stored_sources, catalogue_ids)
            )
        device.append(
            build_recents_response_xml(recents, stored_sources, catalogue_ids)
        )
        ET.SubElement(device, "updatedOn").text = now
    ET.SubElement(account, "mode").text = "global"
    ET.SubElement(account, "preferredLanguage").text = "en"
    ET.SubElement(account, "providerSettings")
    sources = ET.SubElement(account, "sources")
    for src in BASE_SOURCES:
        _source_element(sources, src, catalogue_ids)
    for stored in stored_sources or []:
        stored_music_source_element(sources, stored, catalogue_ids)
    return account
