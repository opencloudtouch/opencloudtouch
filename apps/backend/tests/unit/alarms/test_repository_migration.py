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
        # one speaker becomes a list with one entry (data model O2)
        assert fade.device_ids == ["A"]
        assert no_fade.device_ids == ["A"]
        assert fade.last_results == []
        columns = {
            row[1] for row in sqlite3.connect(db).execute("PRAGMA table_info(alarms)")
        }
        assert "volume" not in columns
        assert "fade_in" not in columns
        assert "device_id" not in columns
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


async def test_a_migrated_alarm_can_be_saved_with_several_speakers(tmp_path):
    from opencloudtouch.alarms.models import AlarmIn

    db = tmp_path / "oct.db"
    _legacy_db(db)
    repo = AlarmRepository(db)
    await repo.initialize()
    try:
        first = (await repo.all())[0]
        data = AlarmIn(device_ids=["A", "B"], time="07:00", preset=2)
        assert await repo.update(first.id, data)
        assert (await repo.get(first.id)).device_ids == ["A", "B"]
        added = await repo.add(data)
        assert (await repo.get(added.id)).device_ids == ["A", "B"]
    finally:
        await repo.close()
