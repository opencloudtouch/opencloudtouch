"""Running sleep timers in the DB, so an OCT restart re-arms them (Milestone 13, task 80)."""

import json
from datetime import datetime

from opencloudtouch.core.repository import BaseRepository


class SleepTimerRepository(BaseRepository):
    async def _create_schema(self) -> None:
        await self._conn.execute("""
            CREATE TABLE IF NOT EXISTS sleep_timers (
                device_id TEXT PRIMARY KEY,
                ends_at TEXT NOT NULL,
                devices TEXT NOT NULL
            )
        """)
        await self._conn.commit()

    async def save(self, device_id: str, ends_at: datetime, devices: list[str]) -> None:
        await self._conn.execute(
            "INSERT OR REPLACE INTO sleep_timers (device_id, ends_at, devices) VALUES (?, ?, ?)",
            (device_id, ends_at.isoformat(), json.dumps(devices)),
        )
        await self._conn.commit()

    async def delete(self, device_id: str) -> None:
        await self._conn.execute(
            "DELETE FROM sleep_timers WHERE device_id = ?", (device_id,)
        )
        await self._conn.commit()

    async def all(self) -> list[tuple[str, datetime, list[str]]]:
        cursor = await self._conn.execute(
            "SELECT device_id, ends_at, devices FROM sleep_timers ORDER BY device_id"
        )
        return [
            (row[0], datetime.fromisoformat(row[1]), json.loads(row[2]))
            for row in await cursor.fetchall()
        ]
