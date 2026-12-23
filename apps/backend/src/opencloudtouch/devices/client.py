"""
Device HTTP Client Interface
Abstract base for device communication
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import TYPE_CHECKING, Optional

if TYPE_CHECKING:
    from opencloudtouch.zones.models import ZoneMemberInfo, ZoneStatus


@dataclass
class DeviceInfo:
    """Device information from /info endpoint."""

    device_id: str
    name: str
    type: str  # Device model/type identifier
    mac_address: str
    ip_address: str
    firmware_version: str
    module_type: Optional[str] = None
    variant: Optional[str] = None
    variant_mode: Optional[str] = None


@dataclass
class NowPlayingInfo:
    """Information about currently playing content."""

    source: str  # e.g., "INTERNET_RADIO", "BLUETOOTH", "AUX"
    state: str  # "PLAY_STATE", "PAUSE_STATE", "STOP_STATE"
    station_name: Optional[str] = None
    artist: Optional[str] = None
    track: Optional[str] = None
    album: Optional[str] = None
    artwork_url: Optional[str] = None
    location: Optional[str] = None  # ContentItem location (DLNA preset match)
    source_account: Optional[str] = None  # ContentItem sourceAccount
    shuffle_setting: Optional[str] = None  # SHUFFLE_ON/OFF; None if not supported
    repeat_setting: Optional[str] = None  # REPEAT_OFF/ALL/ONE; None if not supported
    skip_enabled: bool = False  # <skipEnabled /> marker: Next is possible
    skip_previous_enabled: bool = False  # <skipPreviousEnabled /> marker
    position: Optional[int] = None  # <time>: seconds into the track (WebSocket only)
    duration: Optional[int] = None  # <time total="…">: track length in seconds

    @property
    def is_dlna(self) -> bool:
        """The one now-playing DLNA rule for REST and SSE: source is STORED_MUSIC."""
        return self.source == "STORED_MUSIC"

    @property
    def dlna_location(self) -> Optional[str]:
        """Location of a playing DLNA item; radio ones may carry stream URLs."""
        return self.location if self.is_dlna else None


# Keys whose result the speaker reports back as shuffle/repeat setting
SHUFFLE_REPEAT_KEYS = (
    "SHUFFLE_ON",
    "SHUFFLE_OFF",
    "REPEAT_OFF",
    "REPEAT_ALL",
    "REPEAT_ONE",
)

# Keys that only the master of a stereo pair obeys; the other speaker ignores them (HTTP 200)
TRANSPORT_KEYS = (
    "PLAY",
    "PAUSE",
    "PLAY_PAUSE",
    "STOP",
    "NEXT_TRACK",
    "PREV_TRACK",
    *SHUFFLE_REPEAT_KEYS,
)
PRESET_KEYS = {f"PRESET_{slot}": slot for slot in range(1, 7)}


@dataclass
class VolumeInfo:
    """Device volume state."""

    actual: int  # Current volume level (0-100)
    target: int  # Target volume level (0-100)
    muted: bool  # Whether device is muted


@dataclass
class BassInfo:
    """Device bass state."""

    actual: int
    target: int


@dataclass
class BassCapabilities:
    """Device bass capabilities."""

    available: bool
    minimum: int
    maximum: int
    default: int


@dataclass
class SpeakerSource:
    """One source and its current status as reported by the speaker's /sources."""

    source: str
    account: str
    status: str
    display_name: str


@dataclass
class StoredMusicItem:
    """One /navigate entry; ContentItem attributes exactly as the speaker returned them."""

    name: str
    is_directory: bool
    source: str
    location: str
    source_account: str
    item_name: str


@dataclass
class StoredMusicBrowse:
    """/navigate result; error_code is the speaker's error value when it answered one."""

    items: list[StoredMusicItem]
    error_code: int | None = None
    total: int | None = None  # <totalItems> of the browsed folder, if reported


@dataclass
class ContentItem:
    """A ContentItem for the speaker's /select, attributes as the speaker expects them."""

    source: str
    location: str
    source_account: str
    name: str
    item_type: str = ""


class DeviceClient(ABC):
    """Abstract client for device HTTP API."""

    @abstractmethod
    async def get_info(self) -> DeviceInfo:
        """
        Get device information from /info endpoint.

        Returns:
            DeviceInfo object with device details

        Raises:
            ConnectionError: If device is unreachable
            ValueError: If response cannot be parsed
        """
        pass

    @abstractmethod
    async def get_now_playing(self) -> NowPlayingInfo:
        """
        Get current playback status from /now_playing endpoint.

        Returns:
            NowPlayingInfo object with playback details

        Raises:
            ConnectionError: If device is unreachable
            ValueError: If response cannot be parsed
        """
        pass

    @abstractmethod
    async def press_key(self, key: str, state: str = "both") -> None:
        """
        Simulate a key press on the device.

        Args:
            key: Key name (e.g., "PRESET_1", "PRESET_2", ...)
            state: Key state ("press", "release", or "both")

        Raises:
            ConnectionError: If device is unreachable
            ValueError: If key or state is invalid
        """
        pass

    @abstractmethod
    async def select_source(self, source: str) -> None:
        """
        Switch the device to an input source (BLUETOOTH, AUX, AIRPLAY).

        Raises:
            ConnectionError: If device is unreachable
            ValueError: If the source is not selectable
        """
        pass

    @abstractmethod
    async def select_content_item(self, item: ContentItem) -> None:
        """
        Play a ContentItem via POST /select.

        Raises:
            DeviceCommandRejectedError: If the speaker answers with an error
            DeviceConnectionError: On timeout or connection failure
        """

    @abstractmethod
    async def get_volume(self) -> "VolumeInfo":
        """Get current volume state."""
        pass

    @abstractmethod
    async def set_volume(self, level: int) -> None:
        """Set volume level (0-100)."""
        pass

    @abstractmethod
    async def set_mute(self, muted: bool) -> None:
        """Set mute state."""
        pass

    @abstractmethod
    async def get_bass(self) -> BassInfo:
        """Get current bass state."""
        pass

    @abstractmethod
    async def get_bass_capabilities(self) -> BassCapabilities:
        """Get supported bass capabilities."""
        pass

    @abstractmethod
    async def set_bass(self, level: int) -> None:
        """Set bass level."""
        pass

    @abstractmethod
    async def set_name(self, name: str) -> None:
        """
        Set device name via REST API.

        Args:
            name: New device name (1-30 chars, will be XML-escaped)

        Raises:
            ConnectionError: If device is unreachable
            ValueError: If name validation fails
        """
        pass

    @abstractmethod
    async def close(self) -> None:
        """Close client connections."""
        pass

    @abstractmethod
    async def store_preset(
        self,
        device_id: str,
        preset_number: int,
        station_url: str,
        station_name: str,
        oct_backend_url: str,
        station_image_url: str = "",
        station_uuid: str = "",
    ) -> None:
        """
        Store a preset on the Bose device.

        Args:
            device_id: Bose device identifier
            preset_number: Preset slot (1-6)
            station_url: RadioBrowser stream URL
            station_name: Station display name
            oct_backend_url: OCT backend base URL
            station_image_url: Optional station logo URL
            station_uuid: Optional station ID (used for TuneIn dynamic resolution)
        """
        pass

    @abstractmethod
    async def remove_preset(self, preset_number: int) -> None:
        """Clear a preset slot on the Bose device."""
        pass

    # ---- Zone Methods ----

    @abstractmethod
    async def get_zone_status(self) -> ZoneStatus | None:
        """Get current zone status. Returns None if not in a zone."""
        pass

    @abstractmethod
    async def create_zone(
        self, master_ip: str, members: list[ZoneMemberInfo]
    ) -> ZoneStatus:
        """Create a new multi-room zone with this device as master."""
        pass

    @abstractmethod
    async def add_zone_members(self, members: list[ZoneMemberInfo]) -> None:
        """Add members to existing zone (must be called on master)."""
        pass

    @abstractmethod
    async def remove_zone_members(self, members: list[ZoneMemberInfo]) -> None:
        """Remove members from existing zone (must be called on master)."""
        pass

    @abstractmethod
    async def remove_zone(self) -> None:
        """Dissolve entire zone (must be called on master)."""
        pass

    @abstractmethod
    async def reboot(self) -> None:
        """Reboot the device via TCP telnet interface (port 17000)."""
        pass

    # ---- DLNA / STORED_MUSIC Methods ----

    @abstractmethod
    async def list_media_servers(self) -> list[str]:
        """Media server ids from GET /listMediaServers, exactly as the speaker lists them."""

    @abstractmethod
    async def browse_stored_music(
        self,
        source_account: str,
        location: str | None = None,
        start_item: int = 1,
        num_items: int = 1000,
    ) -> StoredMusicBrowse:
        """Browse a server (`<UDN>/0`) through the speaker's /navigate; root if no location."""

    @abstractmethod
    async def get_source_list(self) -> list[SpeakerSource]:
        """Read the speaker's current sources via GET /sources."""

    @abstractmethod
    async def get_preset_item(self, preset_number: int) -> ContentItem | None:
        """The ContentItem the speaker stores in a preset slot, None for an empty slot."""

    @abstractmethod
    async def register_media_server(self, server_udn: str, name: str) -> None:
        """Register a server (`<UDN>/0`) via the speaker's setMusicServiceAccount."""

    @abstractmethod
    async def remove_media_server(self, server_udn: str) -> None:
        """Remove a server via the speaker's removeMusicServiceAccount."""

    @abstractmethod
    async def notify_sources_updated(self, device_id: str) -> None:
        """Best-effort sourcesUpdated push to the speaker; never raises."""

    @abstractmethod
    async def store_native_preset(
        self, preset_number: int, item: StoredMusicItem, artwork_url: str = ""
    ) -> None:
        """Store the speaker's own STORED_MUSIC ContentItem in slot 1-6."""
