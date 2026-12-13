"""Alarm API (Milestone 13): alarms are kept by OCT, the speaker has none."""

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends

from opencloudtouch.alarms.models import Alarm, AlarmIn, AlarmList
from opencloudtouch.alarms.service import AlarmService
from opencloudtouch.core import error_codes
from opencloudtouch.core.dependencies import get_alarm_service
from opencloudtouch.core.exceptions import DeviceNotFoundError, raise_coded

router = APIRouter(prefix="/api/alarms", tags=["Alarms"])

Alarms = Annotated[AlarmService, Depends(get_alarm_service)]
_NOT_FOUND = {404: {"description": "Alarm or speaker not found"}}


def _alarm_not_found(alarm_id: int):
    raise_coded(404, error_codes.NOT_FOUND, f"Alarm not found: {alarm_id}")


@router.get("", response_model=AlarmList)
async def list_alarms(alarms: Alarms) -> AlarmList:
    """All alarms, with the OCT server's local time for alarms without a time zone."""
    now = datetime.now().astimezone()
    return AlarmList(
        server_time=now, time_zone=now.tzname() or "", alarms=await alarms.list()
    )


@router.post("", response_model=Alarm, status_code=201, responses=_NOT_FOUND)
async def create_alarm(body: AlarmIn, alarms: Alarms) -> Alarm:
    """Add an alarm: at the time the speaker wakes on the preset and fades in to the volume."""
    try:
        return await alarms.create(body)
    except LookupError as exc:
        raise DeviceNotFoundError(body.device_id) from exc


@router.put("/{alarm_id}", response_model=Alarm, responses=_NOT_FOUND)
async def update_alarm(alarm_id: int, body: AlarmIn, alarms: Alarms) -> Alarm:
    """Change an alarm (also to switch it on or off)."""
    try:
        alarm = await alarms.update(alarm_id, body)
    except LookupError as exc:
        raise DeviceNotFoundError(body.device_id) from exc
    if alarm is None:
        _alarm_not_found(alarm_id)
    return alarm


@router.delete("/{alarm_id}", status_code=204, responses=_NOT_FOUND)
async def delete_alarm(alarm_id: int, alarms: Alarms) -> None:
    """Remove an alarm."""
    if not await alarms.delete(alarm_id):
        _alarm_not_found(alarm_id)
