"""Alarm data: what the user sets and what OCT records after a run."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator


class AlarmIn(BaseModel):
    device_id: str = Field(
        min_length=1, description="Speaker (a zone master plays to its zone)"
    )
    time: str = Field(
        pattern=r"^([01]\d|2[0-3]):[0-5]\d$",
        description="HH:MM in the OCT server's local time",
    )
    days: list[int] = Field(
        default_factory=list,
        description="Weekdays 0 (Monday) to 6 (Sunday); empty: once, then it switches itself off",
    )
    preset: int = Field(ge=1, le=6, description="Preset slot the speaker plays")
    volume: int = Field(
        default=20, ge=1, le=100, description="Volume at the end of the fade-in"
    )
    fade_in: int = Field(
        default=60, ge=0, le=600, description="Seconds from volume 1 to the target"
    )
    enabled: bool = True

    @field_validator("days")
    @classmethod
    def _weekdays(cls, days: list[int]) -> list[int]:
        if any(not 0 <= d <= 6 for d in days):
            raise ValueError("weekdays are 0 (Monday) to 6 (Sunday)")
        return sorted(set(days))


class Alarm(AlarmIn):
    id: int
    last_run_at: datetime | None = None
    last_result: Literal["played", "no_playback", "failed"] | None = Field(
        default=None,
        description="played; no_playback: the speaker played nothing (empty slot); failed",
    )


class AlarmList(BaseModel):
    server_time: datetime = Field(description="The OCT server's local time")
    time_zone: str = Field(description="Name of the OCT server's time zone")
    alarms: list[Alarm]
