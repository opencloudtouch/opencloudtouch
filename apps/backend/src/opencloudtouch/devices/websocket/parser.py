"""XML event parser for SoundTouch WebSocket messages.

Parses XML events pushed by Bose SoundTouch devices over WebSocket
and converts them to typed Python dataclasses.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from datetime import UTC, datetime
from enum import Enum
from typing import TYPE_CHECKING, Any
from xml.etree.ElementTree import Element

from defusedxml import ElementTree as ET

from opencloudtouch.devices.client import NowPlayingInfo, VolumeInfo

if TYPE_CHECKING:
    from opencloudtouch.devices.websocket.connection import ConnectionState

logger = logging.getLogger(__name__)


class EventType(str, Enum):
    """WebSocket event types pushed by SoundTouch devices."""

    NOW_PLAYING = "now_playing"
    VOLUME = "volume"
    PRESETS = "presets"
    ZONE = "zone"
    GROUP = "group"
    CONNECTION = "connection"
    BASS = "bass"
    METADATA_ENRICHED = "metadata_enriched"
    SOURCE_ERROR = "source_error"
    UNKNOWN = "unknown"


# Map XML element tag → EventType
_TAG_MAP: dict[str, EventType] = {
    "nowPlayingUpdated": EventType.NOW_PLAYING,
    "volumeUpdated": EventType.VOLUME,
    "presetsUpdated": EventType.PRESETS,
    "zoneUpdated": EventType.ZONE,
    "groupUpdated": EventType.GROUP,
    "connectionStateUpdated": EventType.CONNECTION,
    "bassUpdated": EventType.BASS,
    # Not mapped, so UNKNOWN and not forwarded: recentsUpdated, and nowSelectionUpdated
    # (nowPlayingUpdated follows within 0.6 s, also on a wake; the Bose app ignores it too)
}

# Root elements that are not <updates> but known and harmless
_IGNORED_ROOT_ELEMENTS = frozenset(
    {"SoundTouchSdkInfo", "userActivityUpdate", "userInactivityUpdate"}
)


@dataclass
class DeviceEvent:
    """Parsed device WebSocket event."""

    device_id: str
    event_type: EventType
    now_playing: NowPlayingInfo | None = None
    volume: VolumeInfo | None = None
    connection_state: ConnectionState | None = None
    error_code: int | None = None  # SOURCE_ERROR only
    error_name: str = ""
    error_severity: str = ""
    not_set_up: bool = False  # SOURCE_ERROR: the speaker's margeURL is not this OCT
    presets: list[dict[str, Any]] | None = None  # PRESETS: full list, REST shape
    raw_xml: str = ""
    timestamp: datetime = field(default_factory=lambda: datetime.now(UTC))
    event_id: int = 0  # assigned by DeviceStateManager.publish, increasing per process


def parse_event(xml_string: str) -> DeviceEvent | None:
    """Parse a WebSocket XML message into a DeviceEvent.

    Args:
        xml_string: Raw XML string from WebSocket.

    Returns:
        Parsed DeviceEvent or None if parsing fails.
    """
    if not xml_string or not xml_string.strip():
        logger.debug("Empty XML message received")
        return None

    try:
        root = ET.fromstring(xml_string)
    except ET.ParseError:
        logger.warning("Malformed XML received: %.200s", xml_string)
        return None

    # errorUpdate is what a SoundTouch 10 sends (firmware 27.0.6, 2026-12-14); the
    # firmware's schemas name it errorNotification (GAP-37)
    if root.tag in ("errorNotification", "errorUpdate"):
        return _parse_error_update(root, xml_string)

    if root.tag == "criticalErrorUpdate":
        critical = root.find("criticalError")
        logger.warning(
            "Device %s reports a critical error: %s",
            root.get("deviceID", ""),
            critical.get("type", "") if critical is not None else "",
        )
        return None

    if root.tag != "updates":
        if root.tag in _IGNORED_ROOT_ELEMENTS:
            logger.debug("Ignoring known non-event element: %s", root.tag)
        else:
            logger.warning("Unexpected root element: %s", root.tag)
        return None

    return _parse_updates(root, xml_string)


def _parse_updates(root: Element, xml_string: str) -> DeviceEvent | None:
    """Parse an ``<updates>`` message: the first child decides the event type."""
    device_id = root.get("deviceID", "")
    if not device_id:
        logger.warning("Missing deviceID in updates element")
        return None

    # Find first child element to determine event type
    child = next(iter(root), None)
    if child is None:
        logger.debug("Empty <updates> element for device %s", device_id)
        return DeviceEvent(
            device_id=device_id,
            event_type=EventType.UNKNOWN,
            raw_xml=xml_string,
        )

    if child.tag == "err":  # <updates><err .../></updates> (GAP-37)
        return _parse_error_update(root, xml_string, child)

    event_type = _TAG_MAP.get(child.tag, EventType.UNKNOWN)
    if event_type == EventType.UNKNOWN:
        logger.debug("Device %s unknown event tag: %s", device_id, child.tag)

    event = DeviceEvent(
        device_id=device_id,
        event_type=event_type,
        raw_xml=xml_string,
    )

    if event_type == EventType.NOW_PLAYING:
        event.now_playing = _parse_now_playing(child)
        logger.debug(
            "Device %s parsed now_playing: source=%s state=%s station=%s artist=%s track=%s art=%s",
            device_id,
            event.now_playing.source,
            event.now_playing.state,
            event.now_playing.station_name,
            event.now_playing.artist,
            event.now_playing.track,
            bool(event.now_playing.artwork_url),
        )
    elif event_type == EventType.VOLUME:
        event.volume = _parse_volume(child)
        logger.debug(
            "Device %s parsed volume: actual=%s target=%s muted=%s",
            device_id,
            event.volume.actual,
            event.volume.target,
            event.volume.muted,
        )
    else:
        logger.debug("Device %s parsed event: %s", device_id, event_type.value)

    return event


def _parse_error_update(
    root: Element, xml_string: str, err: Element | None = None
) -> DeviceEvent | None:
    """Parse a device error (``<error>`` or ``<err>``) into a SOURCE_ERROR event."""
    device_id = root.get("deviceID", "")
    if err is None:
        err = root.find("error")
    try:
        code = int(err.get("value", "")) if err is not None else None
    except ValueError:
        code = None
    if not device_id or err is None or code is None:
        logger.warning("Malformed errorUpdate: %.200s", xml_string)
        return None
    # The text stays out of the event (SSE); logged so that a capture can name new codes
    logger.info(
        "Device %s reports error %s %s (%s): %.200s",
        device_id,
        code,
        err.get("name", ""),
        err.get("severity", ""),
        err.text or "",
    )
    return DeviceEvent(
        device_id=device_id,
        event_type=EventType.SOURCE_ERROR,
        error_code=code,
        error_name=err.get("name", ""),
        error_severity=err.get("severity", ""),
        raw_xml=xml_string,
    )


def _parse_now_playing(element: Element) -> NowPlayingInfo:
    """Parse nowPlayingUpdated element into NowPlayingInfo.

    Args:
        element: The <nowPlayingUpdated> XML element.

    Returns:
        NowPlayingInfo with parsed fields.
    """
    # The actual data is nested: <nowPlayingUpdated><nowPlaying source="...">...</nowPlaying>
    np = element.find("nowPlaying")
    if np is None:
        return NowPlayingInfo(source="UNKNOWN", state="STOP_STATE")

    source = np.get("source", "UNKNOWN")

    def _text(tag: str) -> str | None:
        el = np.find(tag)
        return el.text if el is not None and el.text else None

    state = _text("playStatus") or "STOP_STATE"
    artwork_url = None
    art_el = np.find("art")
    if art_el is not None and art_el.text:
        artwork_url = art_el.text
    item = np.find("ContentItem")
    item_attrs = item.attrib if item is not None else {}
    time_el = np.find("time")
    position = duration = None
    if time_el is not None:
        position = _int_or_none(time_el.text)
        duration = _int_or_none(time_el.get("total"))

    return NowPlayingInfo(
        source=source,
        state=state,
        station_name=_text("stationName"),
        artist=_text("artist"),
        track=_text("track"),
        album=_text("album"),
        artwork_url=artwork_url,
        location=item_attrs.get("location"),
        source_account=item_attrs.get("sourceAccount"),
        shuffle_setting=_text("shuffleSetting"),
        repeat_setting=_text("repeatSetting"),
        skip_enabled=np.find("skipEnabled") is not None,
        skip_previous_enabled=np.find("skipPreviousEnabled") is not None,
        position=position,
        duration=duration,
    )


def _int_or_none(text: str | None) -> int | None:
    try:
        return int(text) if text else None
    except ValueError:
        return None


def _parse_volume(element: Element) -> VolumeInfo:
    """Parse volumeUpdated element into VolumeInfo.

    Args:
        element: The <volumeUpdated> XML element.

    Returns:
        VolumeInfo with parsed fields.
    """
    vol = element.find("volume")
    if vol is None:
        return VolumeInfo(actual=0, target=0, muted=False)

    def _int(tag: str, default: int = 0) -> int:
        el = vol.find(tag)
        if el is not None and el.text:
            try:
                return int(el.text)
            except ValueError:
                pass
        return default

    mute_el = vol.find("muteenabled")
    muted = (
        mute_el is not None
        and mute_el.text is not None
        and mute_el.text.lower() == "true"
    )

    return VolumeInfo(
        actual=_int("actualvolume"),
        target=_int("targetvolume"),
        muted=muted,
    )
