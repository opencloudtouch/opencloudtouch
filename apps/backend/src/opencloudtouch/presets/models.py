"""Domain models for preset management."""

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Literal, Optional

# Preset dialog tab a radio/stream/DLNA preset was saved from (spec B3)
SourceTab = Literal["tunein", "radiobrowser", "stream", "dlna"]


@dataclass(eq=False, repr=False)
class Preset:
    """
    Preset model representing a device preset configuration.

    Each device can have up to 6 presets (numbered 1-6).
    Each preset is mapped to a radio station from RadioBrowser.

    Attributes:
        device_id: Device identifier (from devices table)
        preset_number: Preset slot (1-6)
        station_uuid: RadioBrowser station UUID
        station_name: Human-readable station name
        station_url: Stream URL for playback
        station_homepage: Optional station homepage URL
        station_favicon: Optional station favicon URL
        source: Preset source type (TUNEIN, INTERNET_RADIO, LOCAL_INTERNET_RADIO, etc.)
        source_account: Speaker-reported source account (DLNA: "<UDN>/0")
        station_artist: Optional artist of a DLNA track, shown under the title
        source_tab: Stored dialog tab marker; None for presets saved without one
        created_at: Creation timestamp (now if not given)
        updated_at: Last update timestamp (now if not given)
        id: Database primary key (optional)

    Raises:
        ValueError: If preset_number not in range 1-6
    """

    device_id: str
    preset_number: int
    station_uuid: str
    station_name: str
    station_url: str
    station_homepage: Optional[str] = None
    station_favicon: Optional[str] = None
    source: Optional[str] = None
    source_account: Optional[str] = None
    station_artist: Optional[str] = None
    source_tab: SourceTab | None = None
    # The speaker's own ContentItem XML for a source OCT does not model (SPOTIFY, ...);
    # /full hands it back verbatim (GAP-36)
    native_item: Optional[str] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    id: Optional[int] = None

    def __post_init__(self) -> None:
        if not 1 <= self.preset_number <= 6:
            raise ValueError(
                f"Invalid preset_number: {self.preset_number}. Must be 1-6."
            )
        # Speakers and media servers may report names with surrounding spaces.
        if self.station_name:
            self.station_name = self.station_name.strip()
        self.station_artist = (
            self.station_artist.strip() if self.station_artist else None
        )
        self.created_at = self.created_at or datetime.now(UTC)
        self.updated_at = self.updated_at or datetime.now(UTC)

    def to_dict(self) -> dict[str, Any]:
        """Convert to dictionary for API responses."""
        return {
            "id": self.id,
            "device_id": self.device_id,
            "preset_number": self.preset_number,
            "station_uuid": self.station_uuid,
            "station_name": self.station_name,
            "station_url": self.station_url,
            "station_homepage": self.station_homepage,
            "station_favicon": self.station_favicon,
            "source": self.source,
            "source_account": self.source_account,
            "station_artist": self.station_artist,
            # Unmarked presets: DLNA keeps its tab, everything else opens the stream tab
            "source_tab": self.source_tab
            or ("dlna" if self.source == "STORED_MUSIC" else "stream"),
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "updated_at": self.updated_at.isoformat() if self.updated_at else None,
        }

    @property
    def stream_location(self) -> str:
        """Stream URL for ICY metadata; a TuneIn preset stores only its station id.

        The TuneIn form is the speaker's relative location, which
        ``resolve_tunein_location`` turns into the stream the descriptor plays.
        """
        if self.station_url or self.source_tab != "tunein":
            return self.station_url
        return f"/v1/playback/station/{self.station_uuid}"

    @property
    def is_dlna(self) -> bool:
        """True for a native STORED_MUSIC preset with a speaker source account."""
        return self.source == "STORED_MUSIC" and bool(self.source_account)

    @property
    def is_dlna_directory(self) -> bool:
        """True for a DLNA folder; tracks carry a ' TRACK' suffix in the location."""
        return self.is_dlna and not self.station_url.endswith(" TRACK")

    def __repr__(self) -> str:
        """String representation for debugging."""
        return (
            f"Preset(device_id={self.device_id!r}, "
            f"preset_number={self.preset_number}, "
            f"station_name={self.station_name!r})"
        )
