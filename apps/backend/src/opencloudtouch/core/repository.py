"""Base repository class for SQLite persistence.

Provides common database connection, lifecycle management, and schema
migration support for all repositories.
"""

import asyncio
import logging
import sqlite3
from collections.abc import Iterable
from pathlib import Path
from typing import Any, Optional

import aiosqlite
from aiosqlite.context import contextmanager

logger = logging.getLogger(__name__)


class _ReadResult:
    """Rows of a statement that SQLite has already run to completion."""

    def __init__(self, rows: list[Any], rowcount: int, lastrowid: int | None):
        self._rows = iter(rows)
        self.rowcount = rowcount
        self.lastrowid = lastrowid

    # async keeps the aiosqlite cursor interface that callers await.
    async def fetchone(self) -> Any:  # NOSONAR
        return next(self._rows, None)

    async def fetchall(self) -> list[Any]:  # NOSONAR
        return list(self._rows)

    async def close(self) -> None:
        """Nothing to release; the statement is already finished."""


class _Connection:
    """aiosqlite connection that finishes every statement before others run.

    Repositories await between execute() and fetch*(). A commit queued in that gap
    while a write statement (e.g. INSERT ... RETURNING) was still open failed with
    "cannot commit transaction - SQL statements in progress".
    """

    def __init__(self, conn: aiosqlite.Connection) -> None:
        self._raw = conn
        self._lock = asyncio.Lock()

    @property
    def row_factory(self) -> Any:
        return self._raw.row_factory

    @row_factory.setter
    def row_factory(self, factory: Any) -> None:
        self._raw.row_factory = factory

    @contextmanager
    async def execute(
        self, sql: str, parameters: Iterable[Any] | None = None
    ) -> _ReadResult:
        async with self._lock, self._raw.execute(sql, parameters) as cursor:
            rows = list(await cursor.fetchall())
            return _ReadResult(rows, cursor.rowcount, cursor.lastrowid)

    @contextmanager
    async def executemany(
        self, sql: str, parameters: Iterable[Iterable[Any]]
    ) -> _ReadResult:
        async with self._lock, self._raw.executemany(sql, parameters) as cursor:
            return _ReadResult([], cursor.rowcount, cursor.lastrowid)

    @contextmanager
    async def execute_fetchall(
        self, sql: str, parameters: Iterable[Any] | None = None
    ) -> Iterable[sqlite3.Row]:
        async with self._lock:
            return await self._raw.execute_fetchall(sql, parameters)

    async def commit(self) -> None:
        async with self._lock:
            await self._raw.commit()

    async def rollback(self) -> None:
        async with self._lock:
            await self._raw.rollback()

    async def close(self) -> None:
        await self._raw.close()


class BaseRepository:
    """Base class for all SQLite repositories.

    Provides common patterns for database initialization, connection management,
    schema migrations, and cleanup.
    Subclasses must implement ``_create_schema()`` to define tables.
    """

    def __init__(self, db_path: str | Path):
        """Initialize base repository.

        Args:
            db_path: Path to SQLite database file
        """
        self.db_path = Path(db_path) if isinstance(db_path, str) else db_path
        self._db: Optional[_Connection] = None

    async def initialize(self) -> None:
        """Initialize database connection and create schema.

        Subclasses should override `_create_schema()` to define tables/indexes.
        """
        # Ensure directory exists
        self.db_path.parent.mkdir(parents=True, exist_ok=True)

        # Connect to database
        self._db = _Connection(await aiosqlite.connect(str(self.db_path)))

        # Enable WAL journal mode for concurrent read/write access
        await self._db.execute("PRAGMA journal_mode=WAL")
        await self._db.execute("PRAGMA busy_timeout=5000")
        await self._db.execute("PRAGMA wal_autocheckpoint=1000")
        await self._db.commit()

        # Global schema_versions table (shared across all repos in the same DB)
        await self._db.execute("""
            CREATE TABLE IF NOT EXISTS schema_versions (
                version     INTEGER PRIMARY KEY,
                applied_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                description TEXT
            )
        """)
        await self._db.commit()

        # Create schema (implemented by subclasses)
        await self._create_schema()

        logger.info("Database initialized: %s", self.db_path)

    async def _create_schema(self) -> None:
        """Create database schema (tables, indexes).

        Subclasses MUST implement this method to define their schema.
        """
        raise NotImplementedError(
            "Subclasses must implement _create_schema()"
        )  # pragma: no cover

    async def _apply_migration(self, version: int, description: str, sql: str) -> None:
        """Apply a single schema migration idempotently.

        Checks ``schema_versions`` first; skips if already applied.
        On success, records the version so the migration is never repeated.

        Migration numbers are **global** across all repositories sharing a DB
        file.  Use ranges to avoid collisions (e.g. 1–99 presets, 100–199
        devices, 200–299 settings).

        Args:
            version:     Monotonically increasing migration number.
            description: Human-readable description for the audit log.
            sql:         DDL statement to execute (e.g. ``ALTER TABLE …``).
        """
        cursor = await self._conn.execute(
            "SELECT version FROM schema_versions WHERE version = ?",
            (version,),
        )
        if await cursor.fetchone():
            return  # Already applied — idempotent

        try:
            await self._conn.execute(sql)
        except Exception as e:  # noqa: BLE001
            # Treat "duplicate column name" as idempotent: the column was added
            # directly in the base DDL before migration tracking was introduced.
            if "duplicate column name" in str(e).lower():
                logger.info(
                    "Migration v%d: column already exists, marking as applied",
                    version,
                )
            else:
                raise

        await self._conn.execute(
            "INSERT INTO schema_versions (version, description) VALUES (?, ?)",
            (version, description),
        )
        await self._conn.commit()
        logger.info("Applied schema migration v%d: %s", version, description)

    async def close(self) -> None:
        """Close database connection."""
        if self._db:
            await self._db.close()
            self._db = None

    def _ensure_initialized(self) -> _Connection:
        """Ensure database is initialized and return connection.

        Returns:
            Active database connection

        Raises:
            RuntimeError: If database not initialized
        """
        if not self._db:
            raise RuntimeError("Database not initialized. Call initialize() first.")
        return self._db

    @property
    def _conn(self) -> _Connection:
        """Return active database connection, raising if not initialized.

        Use in _create_schema() and other internal methods that run post-init.
        """
        return self._ensure_initialized()
