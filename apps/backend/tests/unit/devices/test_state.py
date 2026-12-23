"""Tests for DeviceStateManager — centralized state store + event bus."""

from __future__ import annotations

import asyncio
import time
from unittest.mock import ANY, AsyncMock, patch

import pytest

from opencloudtouch.devices.client import NowPlayingInfo, VolumeInfo
from opencloudtouch.devices.state import DeviceState, DeviceStateManager
from opencloudtouch.devices.websocket.connection import ConnectionState
from opencloudtouch.devices.websocket.parser import DeviceEvent, EventType

# ---------------------------------------------------------------------------
# DeviceState dataclass
# ---------------------------------------------------------------------------


class TestDeviceState:
    def test_defaults(self):
        state = DeviceState(device_id="AA")
        assert state.device_id == "AA"
        assert state.now_playing is None
        assert state.volume is None
        assert state.connection_state == ConnectionState.DISCONNECTED
        assert state.last_update > 0
        assert state.playback_generation == 0

    def test_is_fresh_within_max_age(self):
        state = DeviceState(device_id="AA", last_update=time.time())
        assert state.is_fresh(max_age=10.0) is True

    def test_is_fresh_expired(self):
        state = DeviceState(device_id="AA", last_update=time.time() - 20)
        assert state.is_fresh(max_age=10.0) is False

    def test_is_fresh_boundary(self):
        """Exactly at boundary — should be stale."""
        with patch("opencloudtouch.devices.state.time") as mock_time:
            mock_time.time.return_value = 100.0
            state = DeviceState(device_id="AA", last_update=90.0)
            assert state.is_fresh(max_age=10.0) is False

    def test_is_fresh_just_inside(self):
        with patch("opencloudtouch.devices.state.time") as mock_time:
            mock_time.time.return_value = 99.9
            state = DeviceState(device_id="AA", last_update=90.0)
            assert state.is_fresh(max_age=10.0) is True


# ---------------------------------------------------------------------------
# DeviceStateManager — state updates
# ---------------------------------------------------------------------------


class TestStateManagerUpdates:
    def test_update_now_playing(self):
        mgr = DeviceStateManager()
        info = NowPlayingInfo(source="RADIO", state="PLAY_STATE", track="Song")
        mgr.update_now_playing("D1", info)

        state = mgr.get_state("D1")
        assert state is not None
        assert state.now_playing is info
        assert state.is_fresh()

    def test_playback_generation_changes_only_with_playback_context(self):
        mgr = DeviceStateManager()

        mgr.update_now_playing("D1", _radio_info(station_name="WDR 2"))
        state = mgr.get_state("D1")
        assert state is not None
        assert state.playback_generation == 1

        # Metadata-only changes stay within the same playback generation.
        mgr.update_now_playing(
            "D1",
            NowPlayingInfo(
                source="INTERNET_RADIO",
                state="PLAY_STATE",
                station_name="WDR 2",
                artist="Updated Artist",
            ),
        )
        assert state.playback_generation == 1

        mgr.update_now_playing("D1", _radio_info(station_name="SWR3"))
        assert state.playback_generation == 2

        mgr.update_now_playing("D1", _radio_info(station_name="WDR 2"))
        assert state.playback_generation == 3

    def test_update_volume(self):
        mgr = DeviceStateManager()
        vol = VolumeInfo(actual=42, target=42, muted=False)
        mgr.update_volume("D1", vol)

        state = mgr.get_state("D1")
        assert state is not None
        assert state.volume is vol

    def test_update_connection(self):
        mgr = DeviceStateManager()
        mgr.update_connection("D1", ConnectionState.CONNECTED)

        state = mgr.get_state("D1")
        assert state is not None
        assert state.connection_state == ConnectionState.CONNECTED

    def test_get_state_missing(self):
        mgr = DeviceStateManager()
        assert mgr.get_state("NONEXISTENT") is None

    def test_get_all_states(self):
        mgr = DeviceStateManager()
        mgr.update_volume("D1", VolumeInfo(10, 10, False))
        mgr.update_volume("D2", VolumeInfo(20, 20, True))

        all_states = mgr.get_all_states()
        assert len(all_states) == 2
        assert "D1" in all_states
        assert "D2" in all_states

    def test_get_all_states_returns_copy(self):
        mgr = DeviceStateManager()
        mgr.update_volume("D1", VolumeInfo(10, 10, False))

        snapshot = mgr.get_all_states()
        snapshot["D1"] = None  # Mutate copy
        assert mgr.get_state("D1") is not None  # Original unchanged

    def test_concurrent_updates_same_device(self):
        mgr = DeviceStateManager()
        mgr.update_now_playing("D1", NowPlayingInfo(source="AUX", state="PLAY_STATE"))
        mgr.update_volume("D1", VolumeInfo(50, 50, False))
        mgr.update_connection("D1", ConnectionState.CONNECTED)

        state = mgr.get_state("D1")
        assert state.now_playing.source == "AUX"
        assert state.volume.actual == 50
        assert state.connection_state == ConnectionState.CONNECTED


# ---------------------------------------------------------------------------
# DeviceStateManager — subscribe / unsubscribe / publish
# ---------------------------------------------------------------------------


class TestStateManagerPubSub:
    @pytest.mark.asyncio
    async def test_subscribe_returns_queue(self):
        mgr = DeviceStateManager()
        queue = mgr.subscribe()
        assert isinstance(queue, asyncio.Queue)

    @pytest.mark.asyncio
    async def test_unsubscribe_removes_queue(self):
        mgr = DeviceStateManager()
        queue = mgr.subscribe()
        mgr.unsubscribe(queue)
        assert queue not in mgr._subscribers

    @pytest.mark.asyncio
    async def test_unsubscribe_nonexistent(self):
        """Unsubscribing unknown queue should not raise."""
        mgr = DeviceStateManager()
        unknown = asyncio.Queue()
        mgr.unsubscribe(unknown)  # No error

    @pytest.mark.asyncio
    async def test_publish_to_multiple_subscribers(self):
        mgr = DeviceStateManager()
        q1 = mgr.subscribe()
        q2 = mgr.subscribe()

        event = DeviceEvent(
            device_id="D1",
            event_type=EventType.VOLUME,
            volume=VolumeInfo(30, 30, False),
        )
        await mgr.publish(event)

        assert not q1.empty()
        assert not q2.empty()
        assert (await q1.get()) is event
        assert (await q2.get()) is event

    @pytest.mark.asyncio
    async def test_publish_no_subscribers(self):
        """Publishing with no subscribers should not raise."""
        mgr = DeviceStateManager()
        event = DeviceEvent(device_id="D1", event_type=EventType.VOLUME)
        await mgr.publish(event)  # No error

    @pytest.mark.asyncio
    async def test_dead_subscriber_pruned(self):
        """Failing subscriber should be removed during publish."""
        mgr = DeviceStateManager()
        good_queue = mgr.subscribe()

        # Create a broken queue that raises on put_nowait
        bad_queue = asyncio.Queue()
        bad_queue.put_nowait = _raise_on_put_nowait
        mgr._subscribers.append(bad_queue)

        event = DeviceEvent(device_id="D1", event_type=EventType.VOLUME)
        await mgr.publish(event)

        assert good_queue in mgr._subscribers
        assert bad_queue not in mgr._subscribers
        assert not good_queue.empty()

    @pytest.mark.asyncio
    async def test_max_subscriber_cap(self):
        mgr = DeviceStateManager()
        for _ in range(DeviceStateManager.MAX_SUBSCRIBERS):
            mgr.subscribe()

        assert len(mgr._subscribers) == DeviceStateManager.MAX_SUBSCRIBERS

        # Next subscribe triggers prune + adds new queue
        new_queue = mgr.subscribe()
        assert len(mgr._subscribers) == 1
        assert mgr._subscribers[0] is new_queue


def _raise_on_put_nowait(item):
    raise RuntimeError("dead queue")


# ---------------------------------------------------------------------------
# DeviceStateManager — on_event (WebSocket integration)
# ---------------------------------------------------------------------------


class TestStateManagerOnEvent:
    @pytest.mark.asyncio
    async def test_on_event_updates_now_playing(self):
        mgr = DeviceStateManager()
        np = NowPlayingInfo(source="RADIO", state="PLAY_STATE", track="Hello")
        event = DeviceEvent(
            device_id="D1", event_type=EventType.NOW_PLAYING, now_playing=np
        )
        await mgr.on_event(event)

        state = mgr.get_state("D1")
        assert state.now_playing is np

    @pytest.mark.asyncio
    async def test_on_event_updates_volume(self):
        mgr = DeviceStateManager()
        vol = VolumeInfo(actual=55, target=55, muted=True)
        event = DeviceEvent(device_id="D1", event_type=EventType.VOLUME, volume=vol)
        await mgr.on_event(event)

        state = mgr.get_state("D1")
        assert state.volume is vol

    @pytest.mark.asyncio
    async def test_on_event_publishes_to_subscribers(self):
        mgr = DeviceStateManager()
        queue = mgr.subscribe()

        event = DeviceEvent(
            device_id="D1",
            event_type=EventType.VOLUME,
            volume=VolumeInfo(10, 10, False),
        )
        await mgr.on_event(event)

        received = await queue.get()
        assert received is event

    @pytest.mark.asyncio
    async def test_on_event_unhandled_type_still_publishes(self):
        """Event types without state (e.g. zone) are still published."""
        mgr = DeviceStateManager()
        queue = mgr.subscribe()

        event = DeviceEvent(device_id="D1", event_type=EventType.ZONE)
        await mgr.on_event(event)

        received = await queue.get()
        assert received.event_type == EventType.ZONE

    @pytest.mark.asyncio
    async def test_presets_event_goes_to_the_handler_not_to_sse(self):
        """The handler imports the list and publishes it with its payload (T2)."""
        mgr = DeviceStateManager()
        queue = mgr.subscribe()
        handler = AsyncMock()
        mgr.set_presets_callback(handler)

        await mgr.on_event(
            DeviceEvent(device_id="D1", event_type=EventType.PRESETS, raw_xml="<x/>")
        )
        await asyncio.gather(*mgr._background_tasks)

        handler.assert_awaited_once_with("D1", "<x/>")
        assert queue.empty()

    @pytest.mark.asyncio
    async def test_failing_presets_handler_is_logged(self, caplog):
        mgr = DeviceStateManager()
        mgr.set_presets_callback(AsyncMock(side_effect=RuntimeError("db")))

        await mgr.on_event(DeviceEvent(device_id="D1", event_type=EventType.PRESETS))
        await asyncio.gather(*mgr._background_tasks)

        assert "presets event for d1 not applied" in caplog.text.lower()

    @pytest.mark.asyncio
    async def test_source_error_does_not_touch_now_playing_state(self):
        mgr = DeviceStateManager()
        np = NowPlayingInfo(source="STORED_MUSIC", state="PLAY_STATE", track="T")
        mgr.update_now_playing("D1", np)
        queue = mgr.subscribe()

        event = DeviceEvent(
            device_id="D1", event_type=EventType.SOURCE_ERROR, error_code=1604
        )
        await mgr.on_event(event)

        assert await queue.get() is event
        assert mgr.get_state("D1").now_playing is np

    @staticmethod
    async def _press(mgr, source, state="STOP_STATE"):
        np = NowPlayingInfo(source=source, state=state)
        await mgr.on_event(
            DeviceEvent(
                device_id="D1", event_type=EventType.NOW_PLAYING, now_playing=np
            )
        )

    @staticmethod
    def _source_errors(mgr, queue):
        events = []
        while not queue.empty():
            events.append(queue.get_nowait())
        return [e for e in events if e.event_type == EventType.SOURCE_ERROR]

    @pytest.mark.asyncio
    async def test_transition_to_invalid_source_publishes_one_source_error(self):
        """T23: a native preset whose server is gone ends silently in INVALID_SOURCE."""
        mgr = DeviceStateManager()
        await self._press(mgr, "AUX", "PLAY_STATE")  # T24: the wake source plays
        queue = mgr.subscribe()

        await self._press(mgr, "INVALID_SOURCE")

        errors = self._source_errors(mgr, queue)
        assert len(errors) == 1
        assert errors[0].device_id == "D1"
        assert errors[0].error_code == 0
        assert errors[0].error_name == "INVALID_SOURCE"
        assert errors[0].error_severity == ""
        assert mgr.get_state("D1").now_playing.source == "INVALID_SOURCE"

    @pytest.mark.asyncio
    @pytest.mark.parametrize("not_set_up", [True, False])
    async def test_invalid_source_error_tells_whether_the_speaker_is_set_up(
        self, not_set_up
    ):
        mgr = DeviceStateManager()
        check = AsyncMock(return_value=not_set_up)
        mgr.set_not_set_up_callback(check)
        await self._press(mgr, "AUX", "PLAY_STATE")
        check.assert_not_awaited()  # normal playback reads nothing
        queue = mgr.subscribe()

        await self._press(mgr, "INVALID_SOURCE")

        errors = self._source_errors(mgr, queue)
        assert [e.not_set_up for e in errors] == [not_set_up]
        check.assert_awaited_once_with("D1")

    @pytest.mark.asyncio
    async def test_speaker_error_update_tells_the_speaker_is_not_set_up(self):
        mgr = DeviceStateManager()
        mgr.set_not_set_up_callback(AsyncMock(return_value=True))
        queue = mgr.subscribe()

        await mgr.on_event(
            DeviceEvent(
                device_id="D1", event_type=EventType.SOURCE_ERROR, error_code=1005
            )
        )

        assert (await queue.get()).not_set_up is True

    @pytest.mark.asyncio
    async def test_failing_not_set_up_check_keeps_the_plain_error(self, caplog):
        mgr = DeviceStateManager()
        mgr.set_not_set_up_callback(AsyncMock(side_effect=RuntimeError("db")))
        queue = mgr.subscribe()

        await mgr.on_event(
            DeviceEvent(
                device_id="D1", event_type=EventType.SOURCE_ERROR, error_code=1005
            )
        )

        assert (await queue.get()).not_set_up is False

    @pytest.mark.asyncio
    async def test_end_of_queue_publishes_no_source_error(self):
        """A finished queue goes STOP_STATE, then INVALID_SOURCE: not a failed press."""
        mgr = DeviceStateManager()
        await self._press(mgr, "STORED_MUSIC")  # _press sends STOP_STATE
        queue = mgr.subscribe()

        await self._press(mgr, "INVALID_SOURCE")

        assert self._source_errors(mgr, queue) == []

    @staticmethod
    async def _track(mgr, state, position=None, duration=None):
        np = NowPlayingInfo(
            source="STORED_MUSIC", state=state, position=position, duration=duration
        )
        await mgr.on_event(
            DeviceEvent(
                device_id="D1", event_type=EventType.NOW_PLAYING, now_playing=np
            )
        )

    @pytest.mark.asyncio
    async def test_media_server_lost_while_playing_publishes_source_error(self):
        """W11: the speaker retries ~20 s, then STOP_STATE and INVALID_SOURCE, no error.

        Captured on a SoundTouch 10 (2026-12-14): a 200 s track stopped after 40 s.
        """
        mgr = DeviceStateManager()
        now = [1000.0]
        mgr._clock = lambda: now[0]
        await self._track(mgr, "BUFFERING_STATE")
        await self._track(mgr, "PLAY_STATE", position=0, duration=200)
        queue = mgr.subscribe()

        now[0] += 40.0  # 20 s of music, then four retries 5 s apart
        await self._track(mgr, "STOP_STATE", position=0, duration=200)
        await self._press(mgr, "INVALID_SOURCE")

        errors = self._source_errors(mgr, queue)
        assert [(e.error_code, e.error_name) for e in errors] == [
            (0, "MEDIA_SERVER_LOST")
        ]

    @pytest.mark.asyncio
    async def test_end_of_last_track_stays_silent(self):
        """A queue that played to the end goes the same STOP, INVALID_SOURCE way."""
        mgr = DeviceStateManager()
        now = [1000.0]
        mgr._clock = lambda: now[0]
        await self._track(mgr, "PLAY_STATE", position=150, duration=200)
        queue = mgr.subscribe()

        now[0] += 49.0
        await self._track(mgr, "STOP_STATE")
        await self._press(mgr, "INVALID_SOURCE")

        assert self._source_errors(mgr, queue) == []

    @pytest.mark.asyncio
    async def test_stop_without_known_duration_stays_silent(self):
        mgr = DeviceStateManager()
        now = [1000.0]
        mgr._clock = lambda: now[0]
        await self._track(mgr, "PLAY_STATE")
        queue = mgr.subscribe()

        now[0] += 5.0
        await self._track(mgr, "STOP_STATE")
        await self._press(mgr, "INVALID_SOURCE")

        assert self._source_errors(mgr, queue) == []

    @pytest.mark.asyncio
    async def test_resumed_track_counts_from_the_new_position(self):
        """A pause sends a new PLAY_STATE with its position on resume."""
        mgr = DeviceStateManager()
        now = [1000.0]
        mgr._clock = lambda: now[0]
        await self._track(mgr, "PLAY_STATE", position=0, duration=200)
        now[0] += 100.0
        await self._track(mgr, "PAUSE_STATE", position=100, duration=200)
        now[0] += 600.0
        await self._track(mgr, "PLAY_STATE", position=100, duration=200)
        queue = mgr.subscribe()

        now[0] += 30.0
        await self._track(mgr, "STOP_STATE")
        await self._press(mgr, "INVALID_SOURCE")

        assert len(self._source_errors(mgr, queue)) == 1

    @pytest.mark.asyncio
    async def test_repeated_invalid_source_publishes_no_further_error(self):
        mgr = DeviceStateManager()
        await self._press(mgr, "AUX", "PLAY_STATE")  # T24: the wake source plays
        await self._press(mgr, "INVALID_SOURCE")
        queue = mgr.subscribe()

        await self._press(mgr, "INVALID_SOURCE")

        assert self._source_errors(mgr, queue) == []

    @pytest.mark.asyncio
    async def test_normal_transitions_and_first_state_publish_no_source_error(self):
        mgr = DeviceStateManager()
        queue = mgr.subscribe()

        await self._press(mgr, "INVALID_SOURCE")  # first known state, no transition
        await self._press(mgr, "AUX")
        await self._press(mgr, "STORED_MUSIC")
        await self._press(mgr, "STANDBY")

        assert self._source_errors(mgr, queue) == []

    @pytest.mark.asyncio
    async def test_on_event_ignores_now_playing_without_data(self):
        """NOW_PLAYING event with now_playing=None should not crash."""
        mgr = DeviceStateManager()
        event = DeviceEvent(
            device_id="D1", event_type=EventType.NOW_PLAYING, now_playing=None
        )
        await mgr.on_event(event)

        state = mgr.get_state("D1")
        # State not created because no data to store
        assert state is None

    @pytest.mark.asyncio
    async def test_on_event_metadata_enriched_updates_now_playing(self):
        """METADATA_ENRICHED event should update now_playing state."""
        mgr = DeviceStateManager()
        queue = mgr.subscribe()

        enriched_info = NowPlayingInfo(
            source="INTERNET_RADIO",
            state="PLAY_STATE",
            station_name="WDR 2",
            artwork_url="https://cdn.example.com/logo.png",
            artist="Enriched Artist",
        )
        event = DeviceEvent(
            device_id="D1",
            event_type=EventType.METADATA_ENRICHED,
            now_playing=enriched_info,
        )
        await mgr.on_event(event)

        state = mgr.get_state("D1")
        assert state is not None
        assert state.now_playing is enriched_info
        assert state.now_playing.artwork_url == "https://cdn.example.com/logo.png"

        received = await queue.get()
        assert received.event_type == EventType.METADATA_ENRICHED

    @pytest.mark.asyncio
    async def test_on_event_metadata_enriched_without_data_no_crash(self):
        """METADATA_ENRICHED event with now_playing=None should not crash."""
        mgr = DeviceStateManager()
        event = DeviceEvent(
            device_id="D1", event_type=EventType.METADATA_ENRICHED, now_playing=None
        )
        await mgr.on_event(event)
        state = mgr.get_state("D1")
        assert state is None


class _SlowIcyWorker:
    """Controllable ICY worker for stale-result race tests."""

    def __init__(self):
        self.started = asyncio.Event()
        self.release = asyncio.Event()

    async def _probe(self, event):
        self.started.set()
        await self.release.wait()

        info = event.now_playing
        assert info is not None
        return DeviceEvent(
            device_id=event.device_id,
            event_type=EventType.METADATA_ENRICHED,
            now_playing=NowPlayingInfo(
                source=info.source,
                state=info.state,
                station_name=info.station_name,
                artist="Late Artist",
                track="Late Track",
            ),
        )

    async def on_event(self, event):
        info = event.now_playing
        if info is None or info.state != "PLAY_STATE":
            return None
        return await self._probe(event)

    async def poll_stream(self, event):
        return await self._probe(event)


def _radio_info(
    *, state: str = "PLAY_STATE", station_name: str = "Test Radio"
) -> NowPlayingInfo:
    return NowPlayingInfo(
        source="INTERNET_RADIO",
        state=state,
        station_name=station_name,
    )


async def _wait_for_background_tasks(mgr: DeviceStateManager) -> None:
    if mgr._background_tasks:
        await asyncio.gather(*list(mgr._background_tasks), return_exceptions=True)


class TestDeviceStateManagerIcyIntegration:
    """Tests for ICY worker integration in DeviceStateManager."""

    @pytest.mark.asyncio
    async def test_set_icy_worker(self):
        """set_icy_worker should attach worker."""
        from unittest.mock import MagicMock

        mgr = DeviceStateManager()
        worker = MagicMock()
        mgr.set_icy_worker(worker)
        assert mgr._icy_worker is worker

    @pytest.mark.asyncio
    async def test_icy_probe_publishes_enriched_event(self):
        """ICY worker success should publish metadata_enriched event."""
        from unittest.mock import AsyncMock

        enriched_info = NowPlayingInfo(
            source="INTERNET_RADIO",
            state="PLAY_STATE",
            station_name="WDR 2",
            artwork_url="https://cdn.example.com/icy.png",
        )
        enriched_event = DeviceEvent(
            device_id="D1",
            event_type=EventType.METADATA_ENRICHED,
            now_playing=enriched_info,
        )

        worker = AsyncMock()
        worker.on_event = AsyncMock(return_value=enriched_event)

        mgr = DeviceStateManager()
        mgr.set_icy_worker(worker)
        queue = mgr.subscribe()

        # Trigger with a now_playing event
        np_event = DeviceEvent(
            device_id="D1",
            event_type=EventType.NOW_PLAYING,
            now_playing=NowPlayingInfo(
                source="INTERNET_RADIO", state="PLAY_STATE", station_name="WDR 2"
            ),
        )
        await mgr.on_event(np_event)

        # Wait for background task
        await asyncio.sleep(0.05)

        # Should have received: now_playing + metadata_enriched
        events = []
        while not queue.empty():
            events.append(await queue.get())

        types = [e.event_type for e in events]
        assert EventType.NOW_PLAYING in types
        assert EventType.METADATA_ENRICHED in types

        # State should be updated to enriched version
        state = mgr.get_state("D1")
        assert state is not None
        assert state.now_playing is not None
        assert state.now_playing.artwork_url == "https://cdn.example.com/icy.png"

    @pytest.mark.asyncio
    async def test_icy_probe_failure_does_not_block(self):
        """ICY worker exception should not break the event pipeline."""
        from unittest.mock import AsyncMock

        worker = AsyncMock()
        worker.on_event = AsyncMock(side_effect=RuntimeError("probe crash"))

        mgr = DeviceStateManager()
        mgr.set_icy_worker(worker)
        queue = mgr.subscribe()

        np_event = DeviceEvent(
            device_id="D1",
            event_type=EventType.NOW_PLAYING,
            now_playing=NowPlayingInfo(
                source="INTERNET_RADIO", state="PLAY_STATE", station_name="WDR 2"
            ),
        )
        # Should not raise
        await mgr.on_event(np_event)
        await asyncio.sleep(0.05)

        # Original event should still have been published
        received = await queue.get()
        assert received.event_type == EventType.NOW_PLAYING

    @pytest.mark.asyncio
    async def test_no_icy_probe_for_non_radio(self):
        """ICY worker should not be called for non-radio events."""
        from unittest.mock import AsyncMock

        worker = AsyncMock()
        worker.on_event = AsyncMock(return_value=None)

        mgr = DeviceStateManager()
        mgr.set_icy_worker(worker)

        vol_event = DeviceEvent(
            device_id="D1",
            event_type=EventType.VOLUME,
            volume=VolumeInfo(actual=50, target=50, muted=False),
        )
        await mgr.on_event(vol_event)
        await asyncio.sleep(0.05)

        # Worker should not have been called for volume events
        worker.on_event.assert_not_called()

    @pytest.mark.asyncio
    async def test_late_icy_event_probe_does_not_restore_play_after_stop(self):
        """Late event-driven ICY metadata must not overwrite a newer STOP_STATE."""
        mgr = DeviceStateManager()
        worker = _SlowIcyWorker()
        mgr.set_icy_worker(worker)

        await mgr.on_event(
            DeviceEvent(
                device_id="D1",
                event_type=EventType.NOW_PLAYING,
                now_playing=_radio_info(),
            )
        )
        await worker.started.wait()

        await mgr.on_event(
            DeviceEvent(
                device_id="D1",
                event_type=EventType.NOW_PLAYING,
                now_playing=_radio_info(state="STOP_STATE"),
            )
        )

        worker.release.set()
        await _wait_for_background_tasks(mgr)

        final_state = mgr.get_state("D1")
        assert final_state is not None
        assert final_state.now_playing is not None
        assert final_state.now_playing.state == "STOP_STATE"

    @pytest.mark.asyncio
    async def test_late_icy_poll_does_not_restore_play_after_stop(self):
        """Late ICY metadata must not overwrite a newer STOP_STATE."""
        mgr = DeviceStateManager()
        worker = _SlowIcyWorker()
        mgr.set_icy_worker(worker)
        mgr.update_now_playing("D1", _radio_info())

        state = mgr.get_state("D1")
        assert state is not None
        poll_task = asyncio.create_task(
            mgr._icy_poll_device("D1", state, {"INTERNET_RADIO"})
        )
        await worker.started.wait()

        await mgr.on_event(
            DeviceEvent(
                device_id="D1",
                event_type=EventType.NOW_PLAYING,
                now_playing=_radio_info(state="STOP_STATE"),
            )
        )

        worker.release.set()
        await poll_task

        final_state = mgr.get_state("D1")
        assert final_state is not None
        assert final_state.now_playing is not None
        assert final_state.now_playing.state == "STOP_STATE"

        await _wait_for_background_tasks(mgr)

    @pytest.mark.asyncio
    async def test_late_icy_poll_does_not_overwrite_new_station(self):
        """Late ICY metadata must not overwrite a newer station."""
        mgr = DeviceStateManager()
        worker = _SlowIcyWorker()
        mgr.set_icy_worker(worker)
        mgr.update_now_playing("D1", _radio_info(station_name="WDR 2"))

        state = mgr.get_state("D1")
        assert state is not None
        poll_task = asyncio.create_task(
            mgr._icy_poll_device("D1", state, {"INTERNET_RADIO"})
        )
        await worker.started.wait()

        await mgr.on_event(
            DeviceEvent(
                device_id="D1",
                event_type=EventType.NOW_PLAYING,
                now_playing=_radio_info(station_name="SWR3"),
            )
        )

        worker.release.set()
        await poll_task

        final_state = mgr.get_state("D1")
        assert final_state is not None
        assert final_state.now_playing is not None
        assert final_state.now_playing.station_name == "SWR3"

        await _wait_for_background_tasks(mgr)

    @pytest.mark.asyncio
    async def test_late_icy_event_probe_rejected_after_switch_away_and_back(self):
        """A late A probe must not survive an A -> B -> A playback cycle."""
        mgr = DeviceStateManager()
        worker = _SlowIcyWorker()
        mgr.set_icy_worker(worker)

        await mgr.on_event(
            DeviceEvent(
                device_id="D1",
                event_type=EventType.NOW_PLAYING,
                now_playing=_radio_info(station_name="WDR 2"),
            )
        )
        await worker.started.wait()

        mgr.update_now_playing("D1", _radio_info(station_name="SWR3"))
        mgr.update_now_playing("D1", _radio_info(station_name="WDR 2"))

        worker.release.set()
        await _wait_for_background_tasks(mgr)

        final_state = mgr.get_state("D1")
        assert final_state is not None
        assert final_state.now_playing is not None
        assert final_state.now_playing.station_name == "WDR 2"
        assert final_state.now_playing.artist is None
        assert final_state.now_playing.track is None

    @pytest.mark.asyncio
    async def test_late_icy_poll_rejected_after_switch_away_and_back(self):
        """A late poll result must not survive an A -> B -> A playback cycle."""
        mgr = DeviceStateManager()
        worker = _SlowIcyWorker()
        mgr.set_icy_worker(worker)
        mgr.update_now_playing("D1", _radio_info(station_name="WDR 2"))

        state = mgr.get_state("D1")
        assert state is not None
        poll_task = asyncio.create_task(
            mgr._icy_poll_device("D1", state, {"INTERNET_RADIO"})
        )
        await worker.started.wait()

        mgr.update_now_playing("D1", _radio_info(station_name="SWR3"))
        mgr.update_now_playing("D1", _radio_info(station_name="WDR 2"))

        worker.release.set()
        await poll_task

        final_state = mgr.get_state("D1")
        assert final_state is not None
        assert final_state.now_playing is not None
        assert final_state.now_playing.station_name == "WDR 2"
        assert final_state.now_playing.artist is None
        assert final_state.now_playing.track is None


class TestDeviceStateManagerBackgroundTasks:
    """Tests for _background_tasks cleanup and mark_device_offline."""

    @pytest.mark.asyncio
    async def test_background_task_added_and_cleaned_up(self):
        """ICY probe task should be added to _background_tasks and auto-cleaned."""
        from unittest.mock import AsyncMock

        worker = AsyncMock()
        worker.on_event = AsyncMock(return_value=None)

        mgr = DeviceStateManager()
        mgr.set_icy_worker(worker)

        np_event = DeviceEvent(
            device_id="D1",
            event_type=EventType.NOW_PLAYING,
            now_playing=NowPlayingInfo(
                source="INTERNET_RADIO", state="PLAY_STATE", station_name="WDR 2"
            ),
        )
        await mgr.on_event(np_event)

        # Task was created
        assert len(mgr._background_tasks) >= 0  # may already have completed

        # Wait for task to complete and get cleaned up
        await asyncio.sleep(0.1)
        assert len(mgr._background_tasks) == 0

    @pytest.mark.asyncio
    async def test_mark_device_offline(self):
        mgr = DeviceStateManager()
        queue = mgr.subscribe()

        await mgr.mark_device_offline("D1")

        state = mgr.get_state("D1")
        assert state is not None
        assert state.connection_state == ConnectionState.FAILED

        received = await queue.get()
        assert received.event_type == EventType.CONNECTION
        assert received.connection_state == ConnectionState.FAILED
        assert received.device_id == "D1"

    @pytest.mark.asyncio
    async def test_start_icy_polling_idempotent(self):
        mgr = DeviceStateManager()
        mgr.start_icy_polling()
        task1 = mgr._icy_poll_task
        mgr.start_icy_polling()
        task2 = mgr._icy_poll_task
        assert task1 is task2
        await mgr.stop_icy_polling()

    @pytest.mark.asyncio
    async def test_stop_icy_polling(self):
        mgr = DeviceStateManager()
        mgr.start_icy_polling()
        assert mgr._icy_poll_task is not None

        await mgr.stop_icy_polling()
        assert mgr._icy_poll_task is None

    @pytest.mark.asyncio
    async def test_stop_icy_polling_when_not_started(self):
        mgr = DeviceStateManager()
        await mgr.stop_icy_polling()  # should not raise

    @pytest.mark.asyncio
    async def test_on_event_now_playing_without_data_falls_to_else(self):
        """NOW_PLAYING with now_playing=None goes to else branch."""
        mgr = DeviceStateManager()
        event = DeviceEvent(
            device_id="D1", event_type=EventType.NOW_PLAYING, now_playing=None
        )
        await mgr.on_event(event)
        # Falls into else branch (unhandled), no state created
        assert mgr.get_state("D1") is None

    @pytest.mark.asyncio
    async def test_on_event_volume_without_data_falls_to_else(self):
        """VOLUME with volume=None goes to else branch."""
        mgr = DeviceStateManager()
        event = DeviceEvent(device_id="D1", event_type=EventType.VOLUME, volume=None)
        await mgr.on_event(event)
        assert mgr.get_state("D1") is None


# ---------------------------------------------------------------------------
# DeviceStateManager — preset-favicon enrichment
# ---------------------------------------------------------------------------


class TestPresetFaviconEnrichment:
    """Tests for preset-favicon enrichment in the SSE pipeline."""

    @pytest.mark.asyncio
    async def test_favicon_enrichment_publishes_metadata_enriched(self):
        """Radio event without artwork should trigger favicon lookup."""
        from unittest.mock import AsyncMock

        favicon_cb = AsyncMock(return_value="https://cdn.example.com/logo.png")

        mgr = DeviceStateManager()
        mgr.set_preset_favicon_callback(favicon_cb)
        queue = mgr.subscribe()

        np_event = DeviceEvent(
            device_id="D1",
            event_type=EventType.NOW_PLAYING,
            now_playing=NowPlayingInfo(
                source="INTERNET_RADIO",
                state="PLAY_STATE",
                station_name="WDR 2",
            ),
        )
        await mgr.on_event(np_event)
        await asyncio.sleep(0.1)

        events = []
        while not queue.empty():
            events.append(await queue.get())

        types = [e.event_type for e in events]
        assert EventType.NOW_PLAYING in types
        assert EventType.METADATA_ENRICHED in types

        enriched = [e for e in events if e.event_type == EventType.METADATA_ENRICHED]
        assert enriched[0].now_playing.artwork_url == "https://cdn.example.com/logo.png"

        favicon_cb.assert_called_once_with("D1", "WDR 2", ANY)

    @pytest.mark.asyncio
    async def test_favicon_skipped_when_artwork_already_present(self):
        """Radio event with artwork should NOT trigger favicon lookup."""
        from unittest.mock import AsyncMock

        favicon_cb = AsyncMock(return_value="https://cdn.example.com/logo.png")

        mgr = DeviceStateManager()
        mgr.set_preset_favicon_callback(favicon_cb)

        np_event = DeviceEvent(
            device_id="D1",
            event_type=EventType.NOW_PLAYING,
            now_playing=NowPlayingInfo(
                source="INTERNET_RADIO",
                state="PLAY_STATE",
                station_name="WDR 2",
                artwork_url="https://existing-art.png",
            ),
        )
        await mgr.on_event(np_event)
        await asyncio.sleep(0.1)

        favicon_cb.assert_not_called()

    @pytest.mark.asyncio
    async def test_favicon_skipped_for_non_radio_source(self):
        """Non-radio source should NOT trigger favicon lookup."""
        from unittest.mock import AsyncMock

        favicon_cb = AsyncMock(return_value="https://cdn.example.com/logo.png")

        mgr = DeviceStateManager()
        mgr.set_preset_favicon_callback(favicon_cb)

        np_event = DeviceEvent(
            device_id="D1",
            event_type=EventType.NOW_PLAYING,
            now_playing=NowPlayingInfo(
                source="SPOTIFY",
                state="PLAY_STATE",
                station_name="My Playlist",
            ),
        )
        await mgr.on_event(np_event)
        await asyncio.sleep(0.1)

        favicon_cb.assert_not_called()

    @pytest.mark.asyncio
    async def test_favicon_not_found_no_enrichment(self):
        """Favicon callback returning None should not publish enrichment."""
        from unittest.mock import AsyncMock

        favicon_cb = AsyncMock(return_value=None)

        mgr = DeviceStateManager()
        mgr.set_preset_favicon_callback(favicon_cb)
        queue = mgr.subscribe()

        np_event = DeviceEvent(
            device_id="D1",
            event_type=EventType.NOW_PLAYING,
            now_playing=NowPlayingInfo(
                source="INTERNET_RADIO",
                state="PLAY_STATE",
                station_name="Unknown Station",
            ),
        )
        await mgr.on_event(np_event)
        await asyncio.sleep(0.1)

        events = []
        while not queue.empty():
            events.append(await queue.get())

        types = [e.event_type for e in events]
        assert EventType.METADATA_ENRICHED not in types

    @pytest.mark.asyncio
    async def test_favicon_callback_exception_does_not_block(self):
        """Favicon callback exception should not break the pipeline."""
        from unittest.mock import AsyncMock

        favicon_cb = AsyncMock(side_effect=RuntimeError("DB down"))

        mgr = DeviceStateManager()
        mgr.set_preset_favicon_callback(favicon_cb)
        queue = mgr.subscribe()

        np_event = DeviceEvent(
            device_id="D1",
            event_type=EventType.NOW_PLAYING,
            now_playing=NowPlayingInfo(
                source="INTERNET_RADIO",
                state="PLAY_STATE",
                station_name="WDR 2",
            ),
        )
        await mgr.on_event(np_event)
        await asyncio.sleep(0.1)

        # Original event should still have been published
        received = await queue.get()
        assert received.event_type == EventType.NOW_PLAYING

    @pytest.mark.asyncio
    async def test_favicon_and_icy_both_run(self):
        """Both favicon enrichment and ICY probe should run for radio events."""
        from unittest.mock import AsyncMock

        favicon_cb = AsyncMock(return_value="https://cdn.example.com/favicon.png")

        icy_enriched = NowPlayingInfo(
            source="INTERNET_RADIO",
            state="PLAY_STATE",
            station_name="WDR 2",
            artwork_url="https://cdn.example.com/icy.png",
            artist="ICY Artist",
        )
        icy_event = DeviceEvent(
            device_id="D1",
            event_type=EventType.METADATA_ENRICHED,
            now_playing=icy_enriched,
        )

        worker = AsyncMock()
        worker.on_event = AsyncMock(return_value=icy_event)

        mgr = DeviceStateManager()
        mgr.set_preset_favicon_callback(favicon_cb)
        mgr.set_icy_worker(worker)
        queue = mgr.subscribe()

        np_event = DeviceEvent(
            device_id="D1",
            event_type=EventType.NOW_PLAYING,
            now_playing=NowPlayingInfo(
                source="INTERNET_RADIO",
                state="PLAY_STATE",
                station_name="WDR 2",
            ),
        )
        await mgr.on_event(np_event)
        await asyncio.sleep(0.2)

        events = []
        while not queue.empty():
            events.append(await queue.get())

        types = [e.event_type for e in events]
        assert EventType.NOW_PLAYING in types
        assert EventType.METADATA_ENRICHED in types

        # Both callbacks were invoked
        favicon_cb.assert_called_once_with("D1", "WDR 2", ANY)
        worker.on_event.assert_called_once()

    @pytest.mark.asyncio
    async def test_no_favicon_callback_set(self):
        """Without favicon callback, enrichment pipeline still works."""
        from unittest.mock import AsyncMock

        worker = AsyncMock()
        worker.on_event = AsyncMock(return_value=None)

        mgr = DeviceStateManager()
        mgr.set_icy_worker(worker)

        np_event = DeviceEvent(
            device_id="D1",
            event_type=EventType.NOW_PLAYING,
            now_playing=NowPlayingInfo(
                source="INTERNET_RADIO",
                state="PLAY_STATE",
                station_name="WDR 2",
            ),
        )
        # Should not raise
        await mgr.on_event(np_event)
        await asyncio.sleep(0.1)


class TestStateManagerCopyKeepsSettings:
    @pytest.mark.asyncio
    async def test_state_manager_copy_keeps_settings(self):
        from unittest.mock import AsyncMock

        manager = DeviceStateManager()
        manager.set_preset_favicon_callback(
            AsyncMock(return_value="https://x/logo.png")
        )
        published = []
        manager.on_event = AsyncMock(side_effect=published.append)
        info = NowPlayingInfo(
            source="INTERNET_RADIO",
            state="PLAY_STATE",
            station_name="R",
            shuffle_setting="SHUFFLE_ON",
            repeat_setting="REPEAT_ONE",
        )
        await manager._run_preset_favicon_enrichment(
            DeviceEvent(
                device_id="D1", event_type=EventType.NOW_PLAYING, now_playing=info
            )
        )

        assert published[0].now_playing.shuffle_setting == "SHUFFLE_ON"
        assert published[0].now_playing.repeat_setting == "REPEAT_ONE"


class TestEventIdsAndConnectionState:
    """Milestone 2, task 9: ordered event ids and the speaker's live connection state."""

    @pytest.mark.asyncio
    async def test_publish_numbers_events_even_without_subscribers(self):
        mgr = DeviceStateManager()
        first = DeviceEvent(device_id="D1", event_type=EventType.VOLUME)
        second = DeviceEvent(device_id="D1", event_type=EventType.VOLUME)

        await mgr.publish(first)  # nobody listening
        queue = mgr.subscribe()
        await mgr.publish(second)

        assert (first.event_id, second.event_id) == (1, 2)
        assert mgr.last_event_id == 2
        assert queue.get_nowait() is second

    @pytest.mark.asyncio
    async def test_connection_change_is_stored_and_published_once(self):
        mgr = DeviceStateManager()
        queue = mgr.subscribe()

        await mgr.set_connection_state("D1", ConnectionState.RECONNECTING)
        await mgr.set_connection_state("D1", ConnectionState.RECONNECTING)  # no change

        assert mgr.get_state("D1").connection_state == ConnectionState.RECONNECTING
        event = queue.get_nowait()
        assert event.event_type == EventType.CONNECTION
        assert event.connection_state == ConnectionState.RECONNECTING
        assert queue.empty()


class TestMultiroomEvents:
    """GAP-33 (Milestone 5, task 23): a zone/group event reconciles OCT's DB before browsers
    are told, so their refetch reads the fresh state."""

    @pytest.mark.asyncio
    async def test_reconcile_runs_before_the_event_is_published(self):
        mgr = DeviceStateManager()
        order: list[str] = []
        queue = mgr.subscribe()

        async def reconcile(device_id: str) -> None:
            order.append(f"reconcile:{device_id}")

        mgr.set_multiroom_callback(reconcile)
        await mgr.on_event(DeviceEvent(device_id="D1", event_type=EventType.ZONE))
        await asyncio.gather(*mgr._background_tasks)

        event = queue.get_nowait()
        order.append(f"published:{event.event_type.value}")
        assert order == ["reconcile:D1", "published:zone"]

    @pytest.mark.asyncio
    async def test_a_failing_reconcile_still_publishes(self):
        mgr = DeviceStateManager()
        queue = mgr.subscribe()
        mgr.set_multiroom_callback(AsyncMock(side_effect=RuntimeError("db")))

        await mgr.on_event(DeviceEvent(device_id="D1", event_type=EventType.GROUP))
        await asyncio.gather(*mgr._background_tasks)

        assert queue.get_nowait().event_type == EventType.GROUP


class TestOnEventNotForwarded:
    """PRESETS/UNKNOWN never reach subscribers directly."""

    @pytest.mark.asyncio
    @pytest.mark.parametrize("event_type", [EventType.PRESETS, EventType.UNKNOWN])
    async def test_not_published_without_handler(self, event_type):
        mgr = DeviceStateManager()
        queue = mgr.subscribe()

        await mgr.on_event(DeviceEvent(device_id="DEV1", event_type=event_type))
        await _wait_for_background_tasks(mgr)

        assert queue.empty()
        assert mgr.get_state("DEV1") is None
