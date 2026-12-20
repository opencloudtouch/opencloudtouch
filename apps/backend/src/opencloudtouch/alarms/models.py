"""Alarm data: what the user sets and what OCT records after a run."""

from datetime import datetime
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, Field, field_validator

Result = Literal["played", "no_playback", "failed"]


class AlarmIn(BaseModel):
    device_ids: list[Annotated[str, Field(min_length=1)]] = Field(
        min_length=1,
        description="Speakers that play at the alarm time, each its own preset of the slot"
        " (a zone master plays to its zone); duplicates are dropped",
    )
    time: str = Field(
        pattern=r"^([01]\d|2[0-3]):[0-5]\d$",
        description="HH:MM in the alarm's time zone",
    )
    time_zone: str | None = Field(
        default=None,
        description="IANA time zone of time and days, e.g. Europe/Berlin; null: the OCT server's",
    )
    days: list[int] = Field(
        default_factory=list,
        description="Weekdays 0 (Monday) to 6 (Sunday); empty: once, then it switches itself off",
    )
    preset: int = Field(
        ge=1,
        le=6,
        description="Preset slot: every speaker plays its own preset of this number",
    )
    duration: Literal[15, 30, 60, 90] | None = Field(
        default=None,
        description="Minutes the speaker plays before it goes into standby; null: until switched off",
    )
    raise_volume: bool = Field(
        default=False,
        description="Start quietly and raise the volume to the speaker's own volume (the one it keeps in standby)",
    )
    enabled: bool = True

    @field_validator("time_zone")
    @classmethod
    def _known_zone(cls, zone: str | None) -> str | None:
        if zone is None:
            return None
        try:
            ZoneInfo(zone)
        except (KeyError, ValueError, OSError) as exc:
            raise ValueError("unknown time zone") from exc
        return zone

    @field_validator("device_ids")
    @classmethod
    def _unique(cls, device_ids: list[str]) -> list[str]:
        return list(dict.fromkeys(device_ids))

    @field_validator("days")
    @classmethod
    def _weekdays(cls, days: list[int]) -> list[int]:
        if any(not 0 <= d <= 6 for d in days):
            raise ValueError("weekdays are 0 (Monday) to 6 (Sunday)")
        return sorted(set(days))


class AlarmDeviceResult(BaseModel):
    device_id: str
    result: Result = Field(
        description="played; no_playback: the speaker played nothing (empty slot);"
        " failed: not reachable or an error"
    )


class Alarm(AlarmIn):
    id: int
    next_run_at: datetime | None = Field(
        default=None,
        description="Next ringing with the offset of the alarm's time zone (else the server's);"
        " whether the alarm is enabled does not matter",
    )
    last_run_at: datetime | None = None
    last_result: Literal["played", "partial", "no_playback", "failed"] | None = Field(
        default=None,
        description="Of the last run: played (every speaker); partial (some played);"
        " no_playback: none played, at least one had nothing to play (empty slot); failed;"
        " null while it runs or before the first run",
    )
    last_results: list[AlarmDeviceResult] = Field(
        default_factory=list,
        description="Result of the last run per speaker; empty while it runs",
    )


class AlarmList(BaseModel):
    server_time: datetime = Field(description="The OCT server's local time")
    time_zone: str = Field(description="Name of the OCT server's time zone")
    alarms: list[Alarm]
