"""Alarms in the DB: they survive an OCT restart."""

import json
from datetime import datetime

from opencloudtouch.alarms.models import Alarm, AlarmDeviceResult, AlarmIn
from opencloudtouch.core.repository import BaseRepository

_COLUMNS = (
    "id, device_ids, time, days, preset, duration, raise_volume, enabled, last_run_at,"
    " last_result, time_zone, last_results"
)


def _row(row) -> Alarm:
    return Alarm(
        id=row[0],
        device_ids=json.loads(row[1]),
        time=row[2],
        days=json.loads(row[3]),
        preset=row[4],
        duration=row[5],
        raise_volume=bool(row[6]),
        enabled=bool(row[7]),
        last_run_at=datetime.fromisoformat(row[8]) if row[8] else None,
        last_result=row[9],
        time_zone=row[10],
        last_results=[AlarmDeviceResult(**r) for r in json.loads(row[11] or "[]")],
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
        # Migrations 900-999 are reserved for alarms. The model dropped the target volume and
        # the fade seconds: an alarm keeps the speaker's own volume, a fade-in is a switch.
        await self._apply_migration(
            version=900,
            description="Add duration to alarms",
            sql="ALTER TABLE alarms ADD COLUMN duration INTEGER",
        )
        await self._apply_migration(
            version=901,
            description="Add raise_volume to alarms",
            sql="ALTER TABLE alarms ADD COLUMN raise_volume INTEGER NOT NULL DEFAULT 0",
        )
        await self._apply_migration(
            version=902,
            description="Alarms with a fade-in raise the volume slowly",
            sql="UPDATE alarms SET raise_volume = CASE WHEN fade_in > 0 THEN 1 ELSE 0 END",
        )
        await self._apply_migration(
            version=903,
            description="Drop alarms.volume",
            sql="ALTER TABLE alarms DROP COLUMN volume",
        )
        await self._apply_migration(
            version=904,
            description="Drop alarms.fade_in",
            sql="ALTER TABLE alarms DROP COLUMN fade_in",
        )
        await self._apply_migration(
            version=905,
            description="Add time_zone to alarms",
            sql="ALTER TABLE alarms ADD COLUMN time_zone TEXT",
        )
        # One alarm plays on several speakers (data model O2): the speaker becomes a JSON list
        await self._apply_migration(
            version=906,
            description="Add device_ids to alarms",
            sql="ALTER TABLE alarms ADD COLUMN device_ids TEXT",
        )
        await self._apply_migration(
            version=907,
            description="An alarm's speaker becomes a list with one entry",
            sql="UPDATE alarms SET device_ids = json_array(device_id) WHERE device_ids IS NULL",
        )
        await self._apply_migration(
            version=908,
            description="Drop alarms.device_id",
            sql="ALTER TABLE alarms DROP COLUMN device_id",
        )
        await self._apply_migration(
            version=909,
            description="Add the result per speaker to alarms",
            sql="ALTER TABLE alarms ADD COLUMN last_results TEXT",
        )

    async def all(self) -> list[Alarm]:
        cursor = await self._conn.execute(
            f"SELECT {_COLUMNS} FROM alarms ORDER BY time, id"  # nosec B608 - _COLUMNS is a module constant
        )
        return [_row(r) for r in await cursor.fetchall()]

    async def get(self, alarm_id: int) -> Alarm | None:
        cursor = await self._conn.execute(
            f"SELECT {_COLUMNS} FROM alarms WHERE id = ?",  # nosec B608 - _COLUMNS is a module constant
            (alarm_id,),
        )
        row = await cursor.fetchone()
        return _row(row) if row else None

    async def add(self, data: AlarmIn) -> Alarm:
        cursor = await self._conn.execute(
            "INSERT INTO alarms (device_ids, time, days, preset, duration, raise_volume, enabled,"
            " time_zone) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (
                json.dumps(data.device_ids),
                data.time,
                json.dumps(data.days),
                data.preset,
                data.duration,
                int(data.raise_volume),
                int(data.enabled),
                data.time_zone,
            ),
        )
        await self._conn.commit()
        assert cursor.lastrowid is not None  # set by the INSERT above
        return Alarm(id=cursor.lastrowid, **data.model_dump())

    async def update(self, alarm_id: int, data: AlarmIn) -> bool:
        cursor = await self._conn.execute(
            "UPDATE alarms SET device_ids = ?, time = ?, days = ?, preset = ?, duration = ?,"
            " raise_volume = ?, enabled = ?, time_zone = ? WHERE id = ?",
            (
                json.dumps(data.device_ids),
                data.time,
                json.dumps(data.days),
                data.preset,
                data.duration,
                int(data.raise_volume),
                int(data.enabled),
                data.time_zone,
                alarm_id,
            ),
        )
        await self._conn.commit()
        return cursor.rowcount > 0

    async def record_run(
        self,
        alarm_id: int,
        at: datetime,
        result: str | None,
        enabled: bool,
        results: list[AlarmDeviceResult] | None = None,
    ) -> None:
        """*result* and *results* are None and empty while the alarm runs."""
        await self._conn.execute(
            "UPDATE alarms SET last_run_at = ?, last_result = ?, enabled = ?, last_results = ?"
            " WHERE id = ?",
            (
                at.isoformat(),
                result,
                int(enabled),
                json.dumps([r.model_dump() for r in results or []]),
                alarm_id,
            ),
        )
        await self._conn.commit()

    async def delete(self, alarm_id: int) -> bool:
        cursor = await self._conn.execute(
            "DELETE FROM alarms WHERE id = ?", (alarm_id,)
        )
        await self._conn.commit()
        return cursor.rowcount > 0
