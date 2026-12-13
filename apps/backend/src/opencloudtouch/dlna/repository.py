"""Search probe result and library search setting per media server (spec B2a, round 3)."""

from datetime import UTC, datetime
from typing import cast

from opencloudtouch.core.repository import BaseRepository
from opencloudtouch.dlna.search_state import (
    ProbeRecord,
    ProbeResult,
    SearchSetting,
    UserChoice,
)


def _now() -> str:
    return datetime.now(UTC).isoformat()


class DlnaSearchProbeRepository(BaseRepository):
    """The search fields that answered in time, per server id (UDN), and the user's choice."""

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
        await self._apply_migration(
            version=801,
            description="Add the probe result (passed/slow/error/unsupported)",
            sql="ALTER TABLE dlna_search_probes ADD COLUMN result TEXT",
        )
        await self._apply_migration(
            version=802,
            description="Add the UPnP error code of a failed probe",
            sql="ALTER TABLE dlna_search_probes ADD COLUMN error_code TEXT",
        )
        await self._apply_migration(
            version=803,
            description="Create dlna_search_settings table",
            sql="""
                CREATE TABLE IF NOT EXISTS dlna_search_settings (
                    server_id TEXT PRIMARY KEY,
                    user_choice TEXT,
                    runtime_failed_at TEXT
                )
            """,
        )
        await self._apply_migration(
            version=804,
            description="Add hidden (media server not offered in the source dialog)",
            sql="ALTER TABLE dlna_search_settings ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0",
        )

    async def get(self, server_id: str) -> list[str] | None:
        """Fields that passed the probe; None if the server was never probed."""
        record = await self.get_record(server_id)
        return None if record is None else record.fields

    async def get_record(self, server_id: str) -> ProbeRecord | None:
        cursor = await self._conn.execute(
            "SELECT fields, result, error_code, probed_at FROM dlna_search_probes"
            " WHERE server_id = ?",
            (server_id,),
        )
        row = await cursor.fetchone()
        if row is None:
            return None
        fields = [f for f in row[0].split(",") if f]
        # Rows from before migration 801 only know their fields.
        result = row[1] or ("passed" if "dc:title" in fields else "slow")
        return ProbeRecord(fields, cast(ProbeResult, result), row[2], row[3])

    async def save(
        self,
        server_id: str,
        fields: list[str],
        result: ProbeResult | None = None,
        error_code: str | None = None,
    ) -> None:
        """Store (or replace) the probe result with the current time."""
        if result is None:
            result = "passed" if "dc:title" in fields else "slow"
        await self._conn.execute(
            """
            INSERT INTO dlna_search_probes (server_id, fields, probed_at, result, error_code)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(server_id) DO UPDATE SET
                fields = excluded.fields,
                probed_at = excluded.probed_at,
                result = excluded.result,
                error_code = excluded.error_code
            """,
            (server_id, ",".join(fields), _now(), result, error_code),
        )
        await self._conn.commit()

    async def get_setting(self, server_id: str) -> SearchSetting:
        cursor = await self._conn.execute(
            "SELECT user_choice, runtime_failed_at FROM dlna_search_settings"
            " WHERE server_id = ?",
            (server_id,),
        )
        row = await cursor.fetchone()
        if row is None:
            return SearchSetting()
        return SearchSetting(cast(UserChoice | None, row[0]), row[1])

    async def set_user_choice(self, server_id: str, choice: UserChoice) -> None:
        await self._upsert_setting(
            """
            INSERT INTO dlna_search_settings (server_id, user_choice) VALUES (?, ?)
            ON CONFLICT(server_id) DO UPDATE SET user_choice = excluded.user_choice
            """,
            server_id,
            choice,
        )

    async def is_hidden(self, server_id: str) -> bool:
        """True if the user hid this server from the source dialog."""
        cursor = await self._conn.execute(
            "SELECT hidden FROM dlna_search_settings WHERE server_id = ?", (server_id,)
        )
        row = await cursor.fetchone()
        return bool(row and row[0])

    async def set_hidden(self, server_id: str, hidden: bool) -> None:
        await self._upsert_setting(
            """
            INSERT INTO dlna_search_settings (server_id, hidden) VALUES (?, ?)
            ON CONFLICT(server_id) DO UPDATE SET hidden = excluded.hidden
            """,
            server_id,
            int(hidden),
        )

    async def set_runtime_failure(self, server_id: str, at: str | None) -> None:
        """Remember (or forget, with None) that a library search failed while in use."""
        await self._upsert_setting(
            """
            INSERT INTO dlna_search_settings (server_id, runtime_failed_at)
            VALUES (?, ?)
            ON CONFLICT(server_id)
            DO UPDATE SET runtime_failed_at = excluded.runtime_failed_at
            """,
            server_id,
            at,
        )

    async def _upsert_setting(
        self, sql: str, server_id: str, value: str | int | None
    ) -> None:
        await self._conn.execute(sql, (server_id, value))
        await self._conn.commit()
