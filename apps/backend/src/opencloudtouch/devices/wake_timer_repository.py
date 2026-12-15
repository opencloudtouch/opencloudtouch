"""Running wake timers in the DB, so an OCT restart re-arms them."""

from datetime import datetime

from opencloudtouch.core.repository import BaseRepository


class WakeTimerRepository(BaseRepository):
    async def _create_schema(self) -> None:
        await self._conn.execute("""
            CREATE TABLE IF NOT EXISTS wake_timers (
                device_id TEXT PRIMARY KEY,
                wakes_at TEXT NOT NULL
            )
        """)
        await self._conn.commit()

    async def save(self, device_id: str, wakes_at: datetime) -> None:
        await self._conn.execute(
            "INSERT OR REPLACE INTO wake_timers (device_id, wakes_at) VALUES (?, ?)",
            (device_id, wakes_at.isoformat()),
        )
        await self._conn.commit()

    async def delete(self, device_id: str) -> None:
        await self._conn.execute(
            "DELETE FROM wake_timers WHERE device_id = ?", (device_id,)
        )
        await self._conn.commit()

    async def all(self) -> list[tuple[str, datetime]]:
        cursor = await self._conn.execute(
            "SELECT device_id, wakes_at FROM wake_timers ORDER BY device_id"
        )
        return [
            (row[0], datetime.fromisoformat(row[1])) for row in await cursor.fetchall()
        ]
