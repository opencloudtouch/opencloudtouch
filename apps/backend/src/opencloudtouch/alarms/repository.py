"""Alarms in the DB: they survive an OCT restart."""

import json
from datetime import datetime

from opencloudtouch.alarms.models import Alarm, AlarmIn
from opencloudtouch.core.repository import BaseRepository

_COLUMNS = "id, device_id, time, days, preset, volume, fade_in, enabled, last_run_at, last_result"


def _row(row) -> Alarm:
    return Alarm(
        id=row[0],
        device_id=row[1],
        time=row[2],
        days=json.loads(row[3]),
        preset=row[4],
        volume=row[5],
        fade_in=row[6],
        enabled=bool(row[7]),
        last_run_at=datetime.fromisoformat(row[8]) if row[8] else None,
        last_result=row[9],
    )


class AlarmRepository(BaseRepository):
    async def _create_schema(self) -> None:
        await self._conn.execute("""
            CREATE TABLE IF NOT EXISTS alarms (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                device_id TEXT NOT NULL,
                time TEXT NOT NULL,
                days TEXT NOT NULL,
                preset INTEGER NOT NULL,
                volume INTEGER NOT NULL,
                fade_in INTEGER NOT NULL,
                enabled INTEGER NOT NULL,
                last_run_at TEXT,
                last_result TEXT
            )
        """)
        await self._conn.commit()

    async def all(self) -> list[Alarm]:
        cursor = await self._conn.execute(
            f"SELECT {_COLUMNS} FROM alarms ORDER BY time, id"
        )
        return [_row(r) for r in await cursor.fetchall()]

    async def get(self, alarm_id: int) -> Alarm | None:
        cursor = await self._conn.execute(
            f"SELECT {_COLUMNS} FROM alarms WHERE id = ?",
            (alarm_id,),
        )
        row = await cursor.fetchone()
        return _row(row) if row else None

    async def add(self, data: AlarmIn) -> Alarm:
        cursor = await self._conn.execute(
            "INSERT INTO alarms (device_id, time, days, preset, volume, fade_in, enabled)"
            " VALUES (?, ?, ?, ?, ?, ?, ?)",
            (
                data.device_id,
                data.time,
                json.dumps(data.days),
                data.preset,
                data.volume,
                data.fade_in,
                int(data.enabled),
            ),
        )
        await self._conn.commit()
        return Alarm(id=cursor.lastrowid, **data.model_dump())

    async def update(self, alarm_id: int, data: AlarmIn) -> bool:
        cursor = await self._conn.execute(
            "UPDATE alarms SET device_id = ?, time = ?, days = ?, preset = ?, volume = ?,"
            " fade_in = ?, enabled = ? WHERE id = ?",
            (
                data.device_id,
                data.time,
                json.dumps(data.days),
                data.preset,
                data.volume,
                data.fade_in,
                int(data.enabled),
                alarm_id,
            ),
        )
        await self._conn.commit()
        return cursor.rowcount > 0

    async def record_run(
        self, alarm_id: int, at: datetime, result: str | None, enabled: bool
    ) -> None:
        await self._conn.execute(
            "UPDATE alarms SET last_run_at = ?, last_result = ?, enabled = ? WHERE id = ?",
            (at.isoformat(), result, int(enabled), alarm_id),
        )
        await self._conn.commit()

    async def delete(self, alarm_id: int) -> bool:
        cursor = await self._conn.execute(
            "DELETE FROM alarms WHERE id = ?", (alarm_id,)
        )
        await self._conn.commit()
        return cursor.rowcount > 0
