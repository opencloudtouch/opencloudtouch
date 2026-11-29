"""Search probe result per media server (spec B2a)."""

from datetime import UTC, datetime

from opencloudtouch.core.repository import BaseRepository


class DlnaSearchProbeRepository(BaseRepository):
    """The search fields that answered in time, per server id (UDN)."""

    async def _create_schema(self) -> None:
        # Migrations 800-899 are reserved for DLNA.
        await self._apply_migration(
            version=800,
            description="Create dlna_search_probes table",
            sql="""
                CREATE TABLE IF NOT EXISTS dlna_search_probes (
                    server_id TEXT PRIMARY KEY,
                    fields TEXT NOT NULL,
                    probed_at TEXT NOT NULL
                )
            """,
        )

    async def get(self, server_id: str) -> list[str] | None:
        """Fields that passed the probe; None if the server was never probed."""
        cursor = await self._conn.execute(
            "SELECT fields FROM dlna_search_probes WHERE server_id = ?", (server_id,)
        )
        row = await cursor.fetchone()
        return None if row is None else [f for f in row[0].split(",") if f]

    async def save(self, server_id: str, fields: list[str]) -> None:
        """Store (or replace) the probe result with the current time."""
        await self._conn.execute(
            """
            INSERT INTO dlna_search_probes (server_id, fields, probed_at)
            VALUES (?, ?, ?)
            ON CONFLICT(server_id) DO UPDATE SET
                fields = excluded.fields,
                probed_at = excluded.probed_at
            """,
            (server_id, ",".join(fields), datetime.now(UTC).isoformat()),
        )
        await self._conn.commit()
