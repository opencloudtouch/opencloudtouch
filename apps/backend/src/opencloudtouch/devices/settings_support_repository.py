"""Stored settings support per speaker: probed once, re-probed only on request.

New table, created on start: existing databases get it without a migration step.
"""

from datetime import datetime

from opencloudtouch.core.repository import BaseRepository
from opencloudtouch.devices.settings_models import SettingsSupport, StoredSupport


class SpeakerSettingsSupportRepository(BaseRepository):
    async def _create_schema(self) -> None:
        await self._conn.execute("""
            CREATE TABLE IF NOT EXISTS speaker_settings_support (
                device_id TEXT PRIMARY KEY,
                support TEXT NOT NULL,
                probed_at TEXT NOT NULL
            )
        """)
        await self._conn.commit()

    async def get(self, device_id: str) -> StoredSupport | None:
        cursor = await self._conn.execute(
            "SELECT support, probed_at FROM speaker_settings_support WHERE device_id = ?",
            (device_id,),
        )
        row = await cursor.fetchone()
        if row is None:
            return None
        return StoredSupport(
            device_id=device_id,
            support=SettingsSupport.model_validate_json(row[0]),
            probed_at=datetime.fromisoformat(row[1]),
        )

    async def save(self, stored: StoredSupport) -> None:
        await self._conn.execute(
            "INSERT OR REPLACE INTO speaker_settings_support (device_id, support, probed_at) "
            "VALUES (?, ?, ?)",
            (
                stored.device_id,
                stored.support.model_dump_json(),
                stored.probed_at.isoformat(),
            ),
        )
        await self._conn.commit()

    async def delete(self, device_id: str) -> None:
        await self._conn.execute(
            "DELETE FROM speaker_settings_support WHERE device_id = ?", (device_id,)
        )
        await self._conn.commit()
