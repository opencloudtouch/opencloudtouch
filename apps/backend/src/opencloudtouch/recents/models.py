"""Domain model for recently played items."""

from datetime import UTC, datetime
from typing import Optional


class RecentPlay:
    """A recently played item for a device.

    Attributes:
        device_id: Device MAC address
        source: Source type (TUNEIN, LOCAL_INTERNET_RADIO, etc.)
        location: Stream location path
        name: Display name
        image_url: Optional artwork URL
        played_at: When the item was played
        id: Database primary key
        source_account: ContentItem sourceAccount (STORED_MUSIC: ``<server_id>/0``)
        item_type: ``stationurl``, ``track`` or ``folder``; None if unknown
    """

    def __init__(
        self,
        device_id: str,
        source: str,
        location: str,
        name: str,
        image_url: Optional[str] = None,
        played_at: Optional[datetime] = None,
        id: Optional[int] = None,
        source_account: str | None = None,
        item_type: str | None = None,
    ):
        self.id = id
        self.device_id = device_id
        self.source = source
        self.location = location
        self.name = name
        self.image_url = image_url
        self.played_at = played_at or datetime.now(UTC)
        self.source_account = source_account
        self.item_type = item_type


def recent_item_type(source: str, location: str, content_item_type: str) -> str | None:
    """Item type of a reported recent: a DLNA track is marked by its " TRACK" suffix."""
    if source == "STORED_MUSIC":
        return "track" if location.endswith(" TRACK") else "folder"
    return content_item_type or None
