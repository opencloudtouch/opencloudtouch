"""Centralized device state store fed by WebSocket push events.

Provides DeviceState (per-device cache) and DeviceStateManager (event bus +
state store). Routes read from the state manager before falling back to
direct HTTP queries.
"""

from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass, field, replace
from typing import TYPE_CHECKING, Any, Awaitable, Callable, Coroutine, TypeAlias

from opencloudtouch.devices.client import NowPlayingInfo, VolumeInfo
from opencloudtouch.devices.websocket.connection import ConnectionState
from opencloudtouch.devices.websocket.parser import DeviceEvent, EventType
from opencloudtouch.devices.websocket.throttle import EventThrottle

if TYPE_CHECKING:
    from opencloudtouch.devices.websocket.icy_worker import IcyWorker

logger = logging.getLogger(__name__)

_ICY_POLL_INTERVAL = 3.0  # seconds
_INVALID_SOURCE = "INVALID_SOURCE"
_MEDIA_SERVER_LOST = "MEDIA_SERVER_LOST"  # OCT's name: the speaker sends no error (W11)
# A stop this many seconds before the track's end is not the end of the queue
_END_OF_TRACK_MARGIN = 10.0
_NOT_FORWARDED_EVENTS = frozenset({EventType.PRESETS, EventType.UNKNOWN})


@dataclass
class DeviceState:
    """Cached state for a single device."""

    device_id: str
    now_playing: NowPlayingInfo | None = None
    volume: VolumeInfo | None = None
    connection_state: ConnectionState = ConnectionState.DISCONNECTED
    last_update: float = field(default_factory=time.time)
    playback_generation: int = 0
    # W11: (clock, position, duration) of the playing media server track
    play_mark: tuple[float, int, int] | None = None
    stopped_early: bool = False

    def is_fresh(self, max_age: float = 10.0) -> bool:
        """Return True if state was updated within *max_age* seconds."""
        return (time.time() - self.last_update) < max_age


class DeviceStateManager:
    """In-memory state store with pub/sub event bus.

    Mirrors the ``DiscoveryEventBus`` pattern from ``devices/events.py``.
    Subscribers receive ``DeviceEvent`` objects via ``asyncio.Queue``.
    """

    MAX_SUBSCRIBERS = 20

    # Callback type: (device_id, station_name) -> favicon_url | None
    get_preset_favicon_type: TypeAlias = Callable[..., Awaitable[str | None]]

    def __init__(self) -> None:
        self._states: dict[str, DeviceState] = {}
        self._subscribers: list[asyncio.Queue[DeviceEvent | None]] = []
        self._last_event_id = 0
        self._icy_worker: IcyWorker | None = None
        self._icy_poll_task: asyncio.Task | None = None
        self._background_tasks: set[asyncio.Task[None]] = set()
        self._throttle = EventThrottle(publish=self.publish)
        self._get_preset_favicon: DeviceStateManager.get_preset_favicon_type | None = (
            None
        )
        self._on_presets: Callable[[str, str], Awaitable[None]] | None = None
        self._last_errors: dict[str, DeviceEvent] = {}  # firmware-reported, per device
        self._on_multiroom: Callable[[str], Awaitable[None]] | None = None
        self._not_set_up: Callable[[str], Awaitable[bool]] | None = None
        self._clock: Callable[[], float] = time.monotonic

    def set_icy_worker(self, worker: IcyWorker) -> None:
        """Attach an ICY metadata worker for radio enrichment."""
        self._icy_worker = worker

    def set_preset_favicon_callback(self, callback: get_preset_favicon_type) -> None:
        """Set callback for resolving preset favicon URLs."""
        self._get_preset_favicon = callback

    def set_presets_callback(
        self, callback: Callable[[str, str], Awaitable[None]]
    ) -> None:
        """Set the handler (device_id, raw_xml) for a speaker's presetsUpdated event."""
        self._on_presets = callback

    def set_not_set_up_callback(
        self, callback: Callable[[str], Awaitable[bool]]
    ) -> None:
        """Set the check (device_id) whether a speaker's margeURL is not this OCT."""
        self._not_set_up = callback

    async def _mark_not_set_up(self, event: DeviceEvent) -> None:
        """Read once, on a source error only, whether the speaker is set up; never raises."""
        if self._not_set_up is None:
            return
        try:
            event.not_set_up = await self._not_set_up(event.device_id)
        except Exception:
            logger.warning("Set-up check for %s failed", event.device_id, exc_info=True)

    def set_multiroom_callback(
        self, callback: Callable[[str], Awaitable[None]]
    ) -> None:
        """Set the reconcile (device_id) run on a zoneUpdated/groupUpdated event (GAP-33)."""
        self._on_multiroom = callback

    def start_icy_polling(self) -> None:
        """Start periodic ICY metadata polling for radio-playing devices."""
        if self._icy_poll_task is not None:
            return
        self._icy_poll_task = asyncio.create_task(self._icy_poll_loop())
        logger.info("ICY periodic polling started (%.0fs interval)", _ICY_POLL_INTERVAL)

    async def stop_icy_polling(self) -> None:
        """Stop periodic ICY metadata polling."""
        self._throttle.stop()
        if self._icy_poll_task is not None:
            self._icy_poll_task.cancel()
            await asyncio.gather(self._icy_poll_task, return_exceptions=True)
            self._icy_poll_task = None
            logger.info("ICY periodic polling stopped")

    # -- State updates -------------------------------------------------------

    def update_now_playing(self, device_id: str, info: NowPlayingInfo | None) -> None:
        """Update now-playing state for *device_id*."""
        state = self._ensure_state(device_id)
        previous = state.now_playing
        previous_context = (
            (previous.source, previous.state, previous.station_name)
            if previous
            else None
        )
        current_context = (info.source, info.state, info.station_name) if info else None
        if current_context != previous_context:
            state.playback_generation += 1

        state.now_playing = info
        state.last_update = time.time()

    def update_volume(self, device_id: str, info: VolumeInfo) -> None:
        """Update volume state for *device_id*."""
        state = self._ensure_state(device_id)
        state.volume = info
        state.last_update = time.time()

    def update_connection(
        self, device_id: str, connection_state: ConnectionState
    ) -> None:
        """Update connection state for *device_id*."""
        state = self._ensure_state(device_id)
        state.connection_state = connection_state
        state.last_update = time.time()

    async def set_connection_state(
        self, device_id: str, connection_state: ConnectionState
    ) -> None:
        """Store the speaker's WebSocket state and tell browsers when it changed."""
        state = self.get_state(device_id)
        if state is not None and state.connection_state == connection_state:
            return
        self.update_connection(device_id, connection_state)
        await self.publish(
            DeviceEvent(
                device_id=device_id,
                event_type=EventType.CONNECTION,
                connection_state=connection_state,
            )
        )

    @property
    def last_event_id(self) -> int:
        """Id of the most recently published event (0 before the first)."""
        return self._last_event_id

    # -- State reads ---------------------------------------------------------

    def last_error(self, device_id: str) -> DeviceEvent | None:
        """The last error the speaker itself reported over its WebSocket."""
        return self._last_errors.get(device_id)

    def get_state(self, device_id: str) -> DeviceState | None:
        """Return cached state for *device_id*, or ``None``."""
        return self._states.get(device_id)

    def get_all_states(self) -> dict[str, DeviceState]:
        """Return a snapshot of all device states."""
        return dict(self._states)

    def cleanup_stale_states(self, max_age_seconds: float = 86400.0) -> int:
        """Remove device states that haven't been updated in max_age_seconds.

        Args:
            max_age_seconds: Max age before eviction (default: 24 hours)

        Returns:
            Number of states removed

        Note:
            Memory leak fix (#366). Called periodically to prevent unbounded
            growth of the _states dict as devices come and go.
        """
        now = time.time()
        stale_keys = [
            device_id
            for device_id, state in self._states.items()
            if (now - state.last_update) > max_age_seconds
        ]
        for key in stale_keys:
            del self._states[key]
        if stale_keys:
            logger.info(
                "Cleaned up %d stale device states (>%.0fh old)",
                len(stale_keys),
                max_age_seconds / 3600,
            )
        return len(stale_keys)

    # -- Pub/Sub -------------------------------------------------------------

    def subscribe(self) -> asyncio.Queue[DeviceEvent | None]:
        """Subscribe to device events.

        Returns a queue that will receive ``DeviceEvent`` objects.
        Caps at ``MAX_SUBSCRIBERS``; exceeding the cap prunes all queues
        (identical behaviour to ``DiscoveryEventBus``).
        """
        if len(self._subscribers) >= self.MAX_SUBSCRIBERS:
            logger.warning(
                "Max subscribers (%d) reached — pruning all queues",
                self.MAX_SUBSCRIBERS,
            )
            self._subscribers.clear()

        queue: asyncio.Queue[DeviceEvent | None] = asyncio.Queue(maxsize=200)
        self._subscribers.append(queue)
        logger.debug(
            "Client subscribed to device events (total: %d)",
            len(self._subscribers),
        )
        return queue

    def unsubscribe(self, queue: asyncio.Queue[DeviceEvent | None]) -> None:
        """Remove *queue* from subscribers."""
        if queue in self._subscribers:
            self._subscribers.remove(queue)
            logger.debug("Client unsubscribed (remaining: %d)", len(self._subscribers))

    async def publish(self, event: DeviceEvent) -> None:
        """Number *event* and broadcast it to all subscribers, pruning dead queues.

        Ids are assigned even without subscribers so they stay increasing for the
        process lifetime; a snapshot's ``last_event_id`` refers to the same sequence.
        """
        self._last_event_id += 1
        event.event_id = self._last_event_id
        if not self._subscribers:
            logger.debug(
                "sse.dropped %s %s — no subscribers",
                event.device_id,
                event.event_type.value,
                extra={
                    "device_id": event.device_id,
                    "event_type": event.event_type.value,
                },
            )
            return

        logger.debug(
            "sse.publish %s %s to %d subscriber(s)",
            event.device_id,
            event.event_type.value,
            len(self._subscribers),
            extra={
                "device_id": event.device_id,
                "event_type": event.event_type.value,
                "subscribers": len(self._subscribers),
            },
        )
        for queue in self._subscribers[:]:  # iterate over copy
            try:
                queue.put_nowait(event)
            except asyncio.QueueFull:
                # A browser that fell behind must not silently keep a stale view: end its
                # stream (None marker); EventSource reconnects and resyncs from a snapshot.
                logger.warning(
                    "SSE subscriber fell behind on %s: ending its stream for a resync",
                    event.device_id,
                )
                self._subscribers.remove(queue)
                while not queue.empty():
                    queue.get_nowait()
                queue.put_nowait(None)
            except Exception:
                logger.exception("Failed to publish event to subscriber")
                self._subscribers.remove(queue)

    # -- WebSocket integration -----------------------------------------------

    async def on_event(self, event: DeviceEvent) -> None:
        """Callback wired to ``WebSocketManager.event_callback``.

        Updates local state *and* publishes to subscribers.
        For ``now_playing`` radio events, fires ICY probe in background.
        """
        invalid_source: str | None = None
        if event.event_type == EventType.NOW_PLAYING and event.now_playing:
            invalid_source = self._apply_now_playing(event, event.now_playing)
        elif event.event_type == EventType.VOLUME and event.volume:
            self._apply_volume(event, event.volume)
        elif event.event_type == EventType.METADATA_ENRICHED and event.now_playing:
            self._apply_metadata_enriched(event, event.now_playing)
        elif event.event_type in _NOT_FORWARDED_EVENTS:
            self._handle_not_forwarded(event)
            return
        elif event.event_type in (EventType.ZONE, EventType.GROUP):
            if self._on_multiroom is not None:
                # Reconcile OCT's zones/pairs first, so a browser's refetch reads fresh state
                self._spawn(self._handle_multiroom(event))
                return
        elif event.event_type == EventType.SOURCE_ERROR:
            self._last_errors[event.device_id] = event  # for the diagnosis
        else:
            logger.debug(
                "Device %s unhandled event type: %s",
                event.device_id,
                event.event_type.value,
            )

        await self._publish_handled(event, invalid_source)

    async def _publish_handled(
        self, event: DeviceEvent, invalid_source: str | None
    ) -> None:
        if event.event_type == EventType.SOURCE_ERROR:
            await self._mark_not_set_up(event)
        await self._throttle.submit(event)

        if invalid_source:
            await self._publish_invalid_source(event.device_id, invalid_source)

        # Fire preset-favicon + ICY probe in background for radio events
        if event.event_type == EventType.NOW_PLAYING and event.now_playing:
            state = self.get_state(event.device_id)
            generation = state.playback_generation if state else 0
            self._spawn(self._run_enrichment_pipeline(event, generation))

    async def _handle_multiroom(self, event: DeviceEvent) -> None:
        try:
            if self._on_multiroom is not None:
                await self._on_multiroom(event.device_id)
        except Exception as exc:
            logger.warning(
                "Multiroom reconcile after %s failed: %s", event.event_type.value, exc
            )
        await self.publish(event)

    def _apply_now_playing(
        self, event: DeviceEvent, np: NowPlayingInfo
    ) -> str | None:
        """Log and store a now_playing event; the error name when it failed silently."""
        logger.debug(
            "ws.now_playing %s source=%s station=%s artist=%s track=%s state=%s",
            event.device_id,
            np.source,
            np.station_name,
            np.artist,
            np.track,
            np.state,
            extra={
                "device_id": event.device_id,
                "source": np.source,
                "station": np.station_name,
                "artist": np.artist,
                "track": np.track,
                "play_state": np.state,
            },
        )
        previous = self.get_state(event.device_id)
        previous_np = previous.now_playing if previous else None
        # T23: a preset whose server is gone fails silently (no errorUpdate).
        # A finished queue also ends in INVALID_SOURCE, but after STOP_STATE.
        entered_invalid_source = (
            np.source == _INVALID_SOURCE
            and previous_np is not None
            and previous_np.source != _INVALID_SOURCE
            and previous_np.state != "STOP_STATE"
        )
        server_lost = self._track_stopped_early(event.device_id, np, previous_np)
        self.update_now_playing(event.device_id, np)
        if server_lost:
            return _MEDIA_SERVER_LOST
        return _INVALID_SOURCE if entered_invalid_source else None

    def _track_stopped_early(
        self, device_id: str, np: NowPlayingInfo, previous_np: NowPlayingInfo | None
    ) -> bool:
        """W11: True when INVALID_SOURCE follows a media server track stopped early.

        A lost server and the end of a queue both send STOP_STATE, then INVALID_SOURCE;
        only the estimated position at the stop tells them apart.
        """
        state = self._ensure_state(device_id)
        if np.source != "STORED_MUSIC":
            lost = (
                np.source == _INVALID_SOURCE
                and state.stopped_early
                and previous_np is not None
                and previous_np.is_dlna
                and previous_np.state == "STOP_STATE"
            )
            state.play_mark, state.stopped_early = None, False
            return lost
        if np.state == "PLAY_STATE":
            state.stopped_early = False
            state.play_mark = (
                (self._clock(), np.position or 0, np.duration) if np.duration else None
            )
        elif np.state == "STOP_STATE" and state.play_mark is not None:
            started, position, duration = state.play_mark
            state.play_mark = None
            # shortcut: the ~20 s of retries count as played, so a server lost in the
            # last ~30 s of a track stays silent; upgrade if the speaker sends progress
            played = position + self._clock() - started
            state.stopped_early = played < duration - _END_OF_TRACK_MARGIN
        return False

    def _apply_volume(self, event: DeviceEvent, volume: VolumeInfo) -> None:
        logger.debug(
            "ws.volume %s actual=%d target=%d muted=%s",
            event.device_id,
            volume.actual,
            volume.target,
            volume.muted,
            extra={
                "device_id": event.device_id,
                "actual": volume.actual,
                "target": volume.target,
                "muted": volume.muted,
            },
        )
        self.update_volume(event.device_id, volume)

    def _apply_metadata_enriched(self, event: DeviceEvent, np: NowPlayingInfo) -> None:
        logger.debug(
            "ws.metadata_enriched %s artist=%s track=%s art=%s",
            event.device_id,
            np.artist,
            np.track,
            bool(np.artwork_url),
            extra={
                "device_id": event.device_id,
                "artist": np.artist,
                "track": np.track,
                "has_artwork": bool(np.artwork_url),
            },
        )
        self.update_now_playing(event.device_id, np)

    def _handle_not_forwarded(self, event: DeviceEvent) -> None:
        """Events handled by their own task or dropped; never published directly."""
        if event.event_type == EventType.PRESETS:
            # The handler imports the list and publishes it with the payload
            if self._on_presets is not None:
                self._spawn(self._handle_presets(event))
        else:
            logger.debug(
                "Device %s dropping unknown event (not forwarded to SSE)",
                event.device_id,
            )

    async def _publish_invalid_source(self, device_id: str, name: str) -> None:
        error = DeviceEvent(
            device_id=device_id,
            event_type=EventType.SOURCE_ERROR,
            error_code=0,
            error_name=name,
        )
        await self._mark_not_set_up(error)
        await self.publish(error)

    def _spawn(self, coro: Coroutine[Any, Any, None]) -> None:
        """Run *coro* in the background, keeping a reference until it ends."""
        task = asyncio.create_task(coro)
        self._background_tasks.add(task)
        task.add_done_callback(self._background_tasks.discard)

    async def _handle_presets(self, event: DeviceEvent) -> None:
        """Hand a presetsUpdated event to the preset handler; never raises."""
        assert self._on_presets is not None
        try:
            await self._on_presets(event.device_id, event.raw_xml)
        except Exception:
            logger.warning(
                "Presets event for %s not applied", event.device_id, exc_info=True
            )

    async def _run_enrichment_pipeline(
        self, event: DeviceEvent, generation: int
    ) -> None:
        """Run preset-favicon lookup then ICY probe for radio events."""
        assert event.now_playing is not None

        # Step 1: Preset-favicon enrichment (fast, DB lookup)
        await self._run_preset_favicon_enrichment(event)

        # Step 2: ICY metadata probe (slow, network)
        if self._icy_worker:
            await self._run_icy_probe(event, generation)

    async def _run_preset_favicon_enrichment(self, event: DeviceEvent) -> None:
        """Look up preset favicon from DB and publish enriched event."""
        from opencloudtouch.devices.websocket.icy_worker import RADIO_SOURCES

        if self._get_preset_favicon is None:
            return

        info = event.now_playing
        if not info or info.source not in RADIO_SOURCES:
            return
        if info.artwork_url:
            return  # Already has artwork
        if not info.station_name:
            return

        try:
            favicon_url = await self._get_preset_favicon(
                event.device_id, info.station_name, info
            )
        except Exception:
            logger.debug(
                "Preset favicon lookup failed for %s", event.device_id, exc_info=True
            )
            return

        if not favicon_url:
            return

        logger.debug(
            "Preset favicon enrichment for %s: %s → %s",
            event.device_id,
            info.station_name,
            favicon_url,
        )

        enriched = replace(info, artwork_url=favicon_url)
        enriched_event = DeviceEvent(
            device_id=event.device_id,
            event_type=EventType.METADATA_ENRICHED,
            now_playing=enriched,
        )
        await self.on_event(enriched_event)

    async def _run_icy_probe(self, event: DeviceEvent, generation: int) -> None:
        """Run ICY probe and publish enriched event if successful."""
        assert self._icy_worker is not None
        try:
            enriched = await self._icy_worker.on_event(event)
            if enriched:
                original = event.now_playing
                current_state = self.get_state(event.device_id)
                current = current_state.now_playing if current_state else None

                if (
                    original is None
                    or current_state is None
                    or current is None
                    or current_state.playback_generation != generation
                    or current.state != "PLAY_STATE"
                    or current.source != original.source
                    or current.station_name != original.station_name
                ):
                    logger.debug(
                        "Discarding stale ICY event result for %s", event.device_id
                    )
                    return

                await self.on_event(enriched)
        except Exception:
            logger.debug("ICY probe background task failed", exc_info=True)

    async def _icy_poll_loop(self) -> None:
        """Periodically re-probe ICY metadata for radio-playing devices.

        Also cleans up stale device states every 60 minutes.
        """
        from opencloudtouch.devices.websocket.icy_worker import RADIO_SOURCES

        cleanup_interval = 3600.0  # 1 hour
        last_cleanup = time.time()

        while True:
            await asyncio.sleep(_ICY_POLL_INTERVAL)

            # Cleanup stale states periodically
            now = time.time()
            if (now - last_cleanup) >= cleanup_interval:
                self.cleanup_stale_states(max_age_seconds=86400.0)  # 24h
                last_cleanup = now

            if not self._icy_worker:
                continue
            for device_id, state in self._states.items():
                await self._icy_poll_device(device_id, state, RADIO_SOURCES)

    async def mark_device_offline(self, device_id: str) -> None:
        """Mark a device as offline and publish connection event via SSE."""
        self.update_connection(device_id, ConnectionState.FAILED)
        event = DeviceEvent(
            device_id=device_id,
            event_type=EventType.CONNECTION,
            connection_state=ConnectionState.FAILED,
        )
        await self.publish(event)

    async def _icy_poll_device(
        self,
        device_id: str,
        state: DeviceState,
        radio_sources: frozenset[str] | set[str],
    ) -> None:
        """Probe a single device for ICY metadata updates."""
        if not state.now_playing:
            return
        if state.now_playing.source not in radio_sources:
            return
        if state.now_playing.state != "PLAY_STATE":
            return
        if not self._icy_worker:
            return
        try:
            original = state.now_playing
            if original is None:
                return
            generation = state.playback_generation

            event = DeviceEvent(
                device_id=device_id,
                event_type=EventType.NOW_PLAYING,
                now_playing=original,
            )
            enriched = await self._icy_worker.poll_stream(event)
            if enriched:
                # The ICY request may have been in flight while playback
                # changed. Reject results from an older playback generation,
                # including a quick switch away from and back to the same station.
                current_state = self.get_state(device_id)
                current = current_state.now_playing if current_state else None

                if (
                    current_state is None
                    or current is None
                    or current_state.playback_generation != generation
                    or current.state != "PLAY_STATE"
                    or current.source != original.source
                    or current.station_name != original.station_name
                ):
                    logger.debug("Discarding stale ICY poll result for %s", device_id)
                    return

                await self.on_event(enriched)
        except Exception:
            logger.debug("ICY poll failed for %s", device_id, exc_info=True)

    # -- Internals -----------------------------------------------------------

    def _ensure_state(self, device_id: str) -> DeviceState:
        """Get or create ``DeviceState`` for *device_id*."""
        if device_id not in self._states:
            self._states[device_id] = DeviceState(device_id=device_id)
        return self._states[device_id]
