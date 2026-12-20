"""Speaker settings: what a speaker supports (probed once, stored) and its current values.

The support is read once per speaker from its local API (port 8090) and kept in the OCT
database; the settings page shows only what a speaker supports. The values are read live.
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

# Firmware sysLanguage codes (bosesoundtouchapi LanguageCodes); 0 = "not set up" is never written.
LANGUAGE_CODES: frozenset[int] = frozenset(range(1, 26)) - {14}

ClockFormat = Literal["12", "24"]
LevelControl = Literal[
    "bass", "balance", "treble", "tone_bass", "center_level", "surround_level"
]
LEVEL_CONTROLS: tuple[LevelControl, ...] = (
    "bass",
    "balance",
    "treble",
    "tone_bass",
    "center_level",
    "surround_level",
)


class LevelRange(BaseModel):
    """Range of a level control as the speaker reports it."""

    minimum: int
    maximum: int
    step: int = 1
    default: int | None = None

    def accepts(self, value: int) -> bool:
        """True if *value* is inside the range and on a step."""
        if value < self.minimum or value > self.maximum:
            return False
        return (value - self.minimum) % max(self.step, 1) == 0


class SettingsSupport(BaseModel):
    """The settings a speaker supports; anything False/None/empty is not shown."""

    language: bool = False
    clock_display: bool = False
    clock_time: bool = False
    auto_standby: bool = False
    bass: LevelRange | None = None
    balance: LevelRange | None = None
    treble: LevelRange | None = None
    tone_bass: LevelRange | None = None
    center_level: LevelRange | None = None
    surround_level: LevelRange | None = None
    audio_modes: list[str] = Field(default_factory=list)
    bluetooth: bool = False

    def level(self, control: LevelControl) -> LevelRange | None:
        """Range of a level control, None when the speaker does not have it."""
        result: LevelRange | None = getattr(self, control)
        return result


class SettingsValues(BaseModel):
    """Current values read from the speaker; None = not supported or not readable now."""

    language: int | None = None
    clock_display: bool | None = None
    clock_format: ClockFormat | None = None
    clock_time: str | None = Field(
        default=None, description="The speaker's local clock, ISO 8601 without zone"
    )
    auto_standby: bool | None = None
    bass: int | None = None
    balance: int | None = None
    treble: int | None = None
    tone_bass: int | None = None
    center_level: int | None = None
    surround_level: int | None = None
    audio_mode: str | None = None


class SpeakerSettings(BaseModel):
    """GET /api/devices/{id}/settings: stored support plus live values."""

    device_id: str
    reachable: bool = Field(
        description="False when the speaker did not answer; values are then all null"
    )
    probed_at: datetime
    support: SettingsSupport
    values: SettingsValues


class LanguageIn(BaseModel):
    value: int = Field(description="Firmware sysLanguage code (1-25)")


class ClockDisplayIn(BaseModel):
    enabled: bool | None = None
    format: ClockFormat | None = None


class ClockTimeIn(BaseModel):
    local_time: datetime = Field(
        description=(
            "Date and time for the speaker's clock, ISO 8601. Without a zone it is the "
            "wall-clock time OCT uses (its local time); with a zone it is that instant"
        ),
        examples=["2026-12-24T18:30:00"],
    )


class AutoStandbyIn(BaseModel):
    enabled: bool


class LevelIn(BaseModel):
    value: int


class AudioModeIn(BaseModel):
    mode: str = Field(min_length=1, max_length=64)


class BluetoothActionResponse(BaseModel):
    device_id: str
    action: Literal["pairing", "cleared"]


class StoredSupport(BaseModel):
    """A row of the speaker_settings_support table."""

    device_id: str
    support: SettingsSupport
    probed_at: datetime
