"""An alarms table from before the model change (volume, fade_in) is migrated in place."""

import json
import sqlite3

from opencloudtouch.alarms.repository import AlarmRepository


def _legacy_db(path):
    conn = sqlite3.connect(path)
    conn.execute("""
        CREATE TABLE alarms (
            id INTEGER PRIMARY KEY AUTOINCREMENT, device_id TEXT NOT NULL, time TEXT NOT NULL,
            days TEXT NOT NULL, preset INTEGER NOT NULL, volume INTEGER NOT NULL,
            fade_in INTEGER NOT NULL, enabled INTEGER NOT NULL, last_run_at TEXT, last_result TEXT
        )""")
    rows = [
        ("A", "07:00", json.dumps([0, 1]), 2, 25, 60, 1),
        ("A", "08:00", json.dumps([]), 3, 40, 0, 0),
    ]
    conn.executemany(
        "INSERT INTO alarms (device_id, time, days, preset, volume, fade_in, enabled)"
        " VALUES (?, ?, ?, ?, ?, ?, ?)",
        rows,
    )
    conn.commit()
    conn.close()


async def test_old_alarms_keep_their_settings_and_lose_volume_and_fade(tmp_path):
    db = tmp_path / "oct.db"
    _legacy_db(db)
    repo = AlarmRepository(db)
    await repo.initialize()
    try:
        fade, no_fade = await repo.all()
        assert fade.raise_volume is True
        assert no_fade.raise_volume is False
        assert (
            fade.time_zone is None
        )  # rings in the server's time until it is saved again
        assert fade.duration is None
        assert fade.days == [0, 1]
        assert fade.enabled
        assert not no_fade.enabled
        assert no_fade.preset == 3
        columns = {
            row[1] for row in sqlite3.connect(db).execute("PRAGMA table_info(alarms)")
        }
        assert "volume" not in columns
        assert "fade_in" not in columns
    finally:
        await repo.close()


async def test_initialising_twice_changes_nothing(tmp_path):
    db = tmp_path / "oct.db"
    _legacy_db(db)
    for _ in range(2):
        repo = AlarmRepository(db)
        await repo.initialize()
        assert len(await repo.all()) == 2
        await repo.close()
