"""DLNA application service."""

import asyncio
import logging
import time
from collections.abc import Callable
from dataclasses import replace
from datetime import UTC, datetime
from typing import Literal
from urllib.parse import urlsplit

from opencloudtouch.dlna.client import (
    DlnaBrowseError,
    DlnaClient,
    DlnaSearchUnsupportedError,
    DlnaTimeoutError,
)
from opencloudtouch.dlna.discovery import DlnaDiscovery
from opencloudtouch.dlna.models import (
    BrowsePage,
    DlnaItem,
    DlnaServer,
    ObjectPath,
    SearchPage,
    is_audio_item,
    is_unsupported_flac,
)
from opencloudtouch.dlna.repository import DlnaSearchProbeRepository
from opencloudtouch.dlna.search_state import (
    ProbeResult,
    ProbeStep,
    RetestOutcome,
    RetestResult,
    SearchStatus,
    derive_state,
)

MAX_PATH_DEPTH = 16
ALBUM_SEARCH_MAX_CALLS = 20
ALBUM_SEARCH_MAX_DEPTH = 3
ALBUM_CLASS = "object.container.album.musicAlbum"
# Gerbera lists each file ~11x (virtual folders); 200 raw hits leave ~20 distinct (0.5 s).
SEARCH_PAGE_SIZE = 200
SEARCH_FIELD_TIMEOUT = 3.0  # seconds per field query; slower fields are skipped

SearchKind = Literal["all", "tracks", "folders"]
# Album rows: "unplayable" = audio, all of it FLAC the speaker cannot play.
Playability = Literal["playable", "unplayable", "unknown"]
# Why a DLNA start failed, read once the speaker gave up (it reports no cause).
StartFailureCause = Literal["unreadable_listing", "unsupported_flac", "unknown"]
PLAYABILITY_READ_COUNT = 200  # direct children read per folder (albums are small)
PLAYABILITY_TTL = 600.0  # seconds: scrolling back does not browse again
# Gerbera's thread pool stalls under parallel browses: at most two folders at a time.
PLAYABILITY_CONCURRENCY = 2
PLAYABILITY_CACHE_PRUNE_AT = 1024  # cache size at which expired verdicts are dropped
_TITLE = "dc:title"
_SEARCH_FIELDS = (_TITLE, "upnp:artist", "upnp:album")
# Staggered probe (B2a): each field only after the previous one answered in time.
_PROBE_FIELDS = (_TITLE, "upnp:album", "upnp:artist")
_PROBE_TERM = "e"  # frequent and language-neutral
_KIND_CLASS = {"tracks": "object.item.audioItem", "folders": "object.container"}
# UPnP errors for an optional action the server does not implement.
_NO_ACTION_ERRORS = ("401", "602")

logger = logging.getLogger(__name__)


def _listed(prop: str, caps: list[str]) -> bool:
    return "*" in caps or prop in caps


def _content_key(item: DlnaItem) -> tuple[object, ...] | None:
    """Metadata identity of a copy without refID or shared URL; None if incomplete.

    Servers list one file in several virtual folders with their own ids/URLs; only
    complete, equal metadata collapses, because hiding an existing hit is worse.
    """
    if item.is_container:
        values: tuple[object, ...] = (
            item.title,
            item.artist or item.creator,
            item.media_class,
            item.child_count,
        )
        if any(v is None or v == "" for v in values):
            return None
    elif not (item.title and item.duration and item.size is not None):
        return None
    else:
        values = (item.title, item.artist, item.album, item.duration, item.size)
    return tuple(v.casefold() if isinstance(v, str) else v for v in values)


def build_search_criteria(field: str, q: str, kind: str, caps: list[str]) -> str:
    """Single-field UPnP SearchCriteria; kind only if upnp:class is searchable.

    One field per query: Gerbera answers an OR over three fields ~40x slower.
    """
    term = q.replace("\\", "\\\\").replace('"', '\\"')
    criteria = f'{field} contains "{term}"'
    if kind in _KIND_CLASS and _listed("upnp:class", caps):
        criteria += f' and upnp:class derivedfrom "{_KIND_CLASS[kind]}"'
    return criteria


class DlnaService:
    """Discover and browse DLNA media servers."""

    def __init__(
        self,
        discovery: DlnaDiscovery | None = None,
        client: DlnaClient | None = None,
        cache_ttl: float = 60.0,
        missing_ttl: float = 3.0,
        clock: Callable[[], float] = time.monotonic,
        probe_repo: DlnaSearchProbeRepository | None = None,
    ):
        self.discovery = discovery or DlnaDiscovery()
        self.client = client or DlnaClient()
        self.cache_ttl = cache_ttl
        self.missing_ttl = missing_ttl
        self._clock = clock
        self._servers: dict[str, DlnaServer] = {}
        self._last_seen: dict[str, float] = {}
        self._stale_ttl = max(3 * cache_ttl, cache_ttl + missing_ttl)
        self._cache_expires_at = 0.0
        self._last_discovery_empty = False
        self._discovery_lock = asyncio.Lock()
        self._missing_ids: dict[str, float] = {}
        self._refresh_task: asyncio.Task[None] | None = None
        self._search_caps: dict[str, tuple[float, list[str]]] = {}
        # Without a repository every listed field is searched (no probe).
        self._probe_repo = probe_repo
        # One probe per server at a time; its fields are queried one after another.
        self._probe_locks: dict[str, asyncio.Lock] = {}
        self._probe_tasks: set[asyncio.Task[None]] = set()
        self._playability: dict[tuple[str, str], tuple[float, Playability]] = {}
        self._playability_slots = asyncio.Semaphore(PLAYABILITY_CONCURRENCY)

    async def get_servers(self) -> list[DlnaServer]:
        """Explicitly refresh the list of available DLNA media servers."""
        async with self._discovery_lock:
            return await self._discover_servers()

    def known_servers(self) -> list[DlnaServer]:
        """Servers found by earlier discoveries; no network access."""
        return list(self._servers.values())

    async def _discover_servers(self) -> list[DlnaServer]:
        """Merge SSDP results without evicting servers missed by UDP discovery."""
        servers = await self.discovery.discover()
        now = self._clock()
        self._last_discovery_empty = not servers
        # Expired unknown IDs must not accumulate across refreshes.
        self._missing_ids = {
            sid: exp for sid, exp in self._missing_ids.items() if now < exp
        }
        for server in servers:
            self._servers[server.id] = server
            self._last_seen[server.id] = now
            self._missing_ids.pop(server.id, None)

        # One missed UDP response must not evict a previously found server.
        # Yet old entries must eventually disappear, even if scans stay empty.
        stale = [
            sid
            for sid, seen in self._last_seen.items()
            if now - seen >= self._stale_ttl
        ]
        for server_id in stale:
            self._servers.pop(server_id, None)
            del self._last_seen[server_id]

        # Do not retry every incoming request after a failed/empty scan.
        self._cache_expires_at = now + (self.cache_ttl if servers else self.missing_ttl)
        return list(self._servers.values())

    async def resolve(self, server_id: str) -> DlnaServer:
        """Find a server, refreshing discovery only when necessary.

        A known server is returned at once, even from an expired cache: SSDP takes
        seconds, so the refresh then runs in the background (stale-while-revalidate).
        """
        known = self._servers.get(server_id)
        if known is not None:
            if self._clock() >= self._cache_expires_at:
                self.refresh_in_background()
            return known
        async with self._discovery_lock:
            missing_until = self._missing_ids.get(server_id, 0.0)
            if self._clock() >= self._cache_expires_at or (
                self._servers
                and not self._last_discovery_empty
                and server_id not in self._servers
                and self._clock() >= missing_until
            ):
                await self._discover_servers()
                # Briefly cache misses after a refresh, including empty scans.
                if (
                    server_id not in self._servers
                    and self._cache_expires_at > self._clock()
                ):
                    self._missing_ids[server_id] = self._clock() + self.missing_ttl
            server = self._servers.get(server_id)

        if server is None:
            raise LookupError(f"DLNA server not found: {server_id}")

        return server

    def refresh_in_background(self) -> None:
        """Start one background discovery; at most one is in flight."""
        if self._refresh_task is None or self._refresh_task.done():
            self._refresh_task = asyncio.create_task(self._background_refresh())

    async def _background_refresh(self) -> None:
        try:
            async with self._discovery_lock:
                # Another caller may have refreshed while this task waited.
                if self._clock() >= self._cache_expires_at:
                    await self._discover_servers()
        except Exception as exc:  # a failed refresh keeps the cached servers
            logger.warning("Background DLNA discovery failed: %s", type(exc).__name__)

    async def browse_page(
        self,
        server_id: str,
        object_id: str = "0",
        starting_index: int = 0,
        requested_count: int = 50,
    ) -> BrowsePage:
        """Browse live (no browse cache); keep folders and audio only."""
        server = await self.resolve(server_id)
        page = await self.client.browse(
            server, object_id, starting_index, requested_count
        )
        return self._playable_page(server, page, "all")

    async def search_page(
        self,
        server_id: str,
        q: str,
        kind: SearchKind = "all",
        container_id: str = "0",
    ) -> SearchPage:
        """First page per searchable field, queried in parallel and merged.

        Live, no cache and no deep paging. Hits are ordered title, artist, album.
        """
        server = await self.resolve(server_id)
        caps = await self._search_caps_for(server)
        if not _listed(_TITLE, caps):
            raise DlnaSearchUnsupportedError("Media server cannot search by title")
        fields = await self._probed_fields(server, caps)
        if _TITLE not in fields:
            raise DlnaSearchUnsupportedError("Media server library search is off")
        results = await asyncio.gather(
            *(
                self._search_field(
                    server, container_id, build_search_criteria(f, q, kind, caps)
                )
                for f in _SEARCH_FIELDS
                if f in fields
            ),
            return_exceptions=True,
        )
        pages = [r for r in results if isinstance(r, BrowsePage)]
        errors = [r for r in results if isinstance(r, BaseException)]
        for error in errors:
            if not isinstance(error, DlnaBrowseError):
                raise error
        if not pages:
            if self._probe_repo is not None and all(
                isinstance(e, DlnaTimeoutError) or getattr(e, "error_code", None)
                for e in errors
            ):
                # The search failed while in use: switched off with a visible reason.
                await self._probe_repo.set_runtime_failure(
                    server.id, datetime.now(UTC).isoformat()
                )
            raise errors[0]
        seen: set[tuple[str, object]] = set()
        merged = []
        for item in (i for p in pages for i in p.items):
            keys = {
                ("id", item.id),
                ("id", item.ref_id),
                ("url", item.resource_url),
                ("meta", _content_key(item)),
            }
            keys = {k for k in keys if k[1]}
            if keys.isdisjoint(seen):
                seen |= keys
                merged.append(item)
        more_hits = any(
            (
                p.total_matches > p.number_returned
                if p.total_matches is not None
                else p.number_returned >= SEARCH_PAGE_SIZE
            )
            for p in pages
        )
        page = self._playable_page(
            server, BrowsePage(merged, len(merged), len(merged)), kind
        )
        return SearchPage(
            page.items,
            page.number_returned,
            page.total_matches,
            more_hits=more_hits,
            partial=bool(errors),
        )

    async def _search_field(
        self,
        server: DlnaServer,
        container_id: str,
        criteria: str,
        count: int = SEARCH_PAGE_SIZE,
    ) -> BrowsePage:
        try:
            return await asyncio.wait_for(
                self.client.search(server, container_id, criteria, 0, count),
                SEARCH_FIELD_TIMEOUT,
            )
        except TimeoutError as exc:
            raise DlnaTimeoutError("DLNA search timed out") from exc

    async def _probed_fields(self, server: DlnaServer, caps: list[str]) -> list[str]:
        """Fields to search: the user's choice first, else the stored probe (probing once)."""
        listed = [f for f in _SEARCH_FIELDS if _listed(f, caps)]
        if self._probe_repo is None:
            return listed
        setting = await self._probe_repo.get_setting(server.id)
        if setting.user_choice == "off":
            return []
        if setting.user_choice == "on":
            return listed
        record = await self._probe_repo.get_record(server.id)
        if record is None:
            async with self._probe_locks.setdefault(server.id, asyncio.Lock()):
                record = await self._probe_repo.get_record(
                    server.id
                )  # probed meanwhile?
                if record is None:
                    await self._probe(server, caps)
                    record = await self._probe_repo.get_record(server.id)
        if derive_state(record, setting)[0] == "runtime":
            return []
        return record.fields if record is not None else listed

    async def _probe_fields(
        self, server: DlnaServer, caps: list[str]
    ) -> tuple[list[ProbeStep], ProbeResult, str | None]:
        """Query the probe fields in order; stop at the first failing one."""
        if not _listed(_TITLE, caps):
            return [], "unsupported", None
        steps: list[ProbeStep] = []
        for field in _PROBE_FIELDS:
            if not _listed(field, caps):
                continue
            step, error = await self._probe_field(server, field, caps)
            steps.append(step)
            if error is not None:
                if field == _TITLE:
                    return steps, step.result, error.error_code
                break
        return steps, "passed", None

    async def _probe_field(
        self, server: DlnaServer, field: str, caps: list[str]
    ) -> tuple[ProbeStep, DlnaBrowseError | None]:
        """One probe query; a timeout or UPnP error is returned, anything else raised."""
        criteria = build_search_criteria(field, _PROBE_TERM, "all", caps)
        start = time.monotonic()
        try:
            await self._search_field(server, "0", criteria, 1)
        except DlnaBrowseError as exc:
            if not (isinstance(exc, DlnaTimeoutError) or exc.error_code):
                raise
            failed: Literal["slow", "error"] = (
                "slow" if isinstance(exc, DlnaTimeoutError) else "error"
            )
            return ProbeStep(field, failed, _since(start)), exc
        return ProbeStep(field, "passed", _since(start)), None

    async def _probe(self, server: DlnaServer, caps: list[str]) -> list[ProbeStep]:
        """Sequential probe that stops at the first failing field; stores the result.

        Only a timeout or a UPnP error counts as failing: an unreachable server
        raises and stores nothing, so the next search probes again.
        """
        steps, result, code = await self._probe_fields(server, caps)
        passed = [s.field for s in steps if s.result == "passed"]
        logger.info("DLNA search probe of %s: %s", server.id, passed or result)
        if self._probe_repo is not None:
            await self._probe_repo.save(server.id, passed, result, code)
            if result == "passed":
                await self._probe_repo.set_runtime_failure(server.id, None)
        return steps

    async def probe_search(self, server: DlnaServer) -> list[ProbeStep]:
        """Probe the server's search again and store the result."""
        caps = await self._search_caps_for(server)
        async with self._probe_locks.setdefault(server.id, asyncio.Lock()):
            return await self._probe(server, caps)

    async def search_status(self, server_id: str) -> SearchStatus:
        """State of the library search for the UI (Settings and the DLNA tab)."""
        if self._probe_repo is None:
            return SearchStatus(server_id, "untested", True, None, None, None, None)
        record = await self._probe_repo.get_record(server_id)
        setting = await self._probe_repo.get_setting(server_id)
        state, enabled = derive_state(record, setting)
        return SearchStatus(
            server_id,
            state,
            enabled,
            setting.user_choice,
            record.probed_at if record else None,
            record.error_code if record else None,
            setting.runtime_failed_at,
        )

    async def set_search_choice(self, server_id: str, *, enabled: bool) -> SearchStatus:
        """The user switches the library search on or off; saved at once."""
        if self._probe_repo is not None:
            await self._probe_repo.set_user_choice(
                server_id, "on" if enabled else "off"
            )
        return await self.search_status(server_id)

    async def is_hidden(self, server_id: str) -> bool:
        """True if the user hid this server from the source dialog."""
        return self._probe_repo is not None and await self._probe_repo.is_hidden(
            server_id
        )

    async def set_hidden(self, server_id: str, *, hidden: bool) -> None:
        """The user hides a server from the source dialog or shows it again."""
        if self._probe_repo is not None:
            await self._probe_repo.set_hidden(server_id, hidden)

    async def retest_search(self, server: DlnaServer) -> RetestResult:
        """Probe again; a pass switches back on only what OCT switched off itself."""
        before = await self.search_status(server.id)
        steps = await self.probe_search(server)
        status = await self.search_status(server.id)
        outcome: RetestOutcome
        if before.user_choice is not None:
            outcome = "kept"
        elif status.state != "ok":
            outcome = "failed"
        elif before.state in ("ok", "untested"):
            outcome = "unchanged"
        else:
            outcome = "switched_on"
        return RetestResult(steps, outcome, status)

    def probe_in_background(self, server: DlnaServer) -> None:
        """Re-probe after a new setup without delaying the setup answer."""
        if self._probe_repo is None:
            return
        task = asyncio.create_task(self._background_probe(server))
        self._probe_tasks.add(task)  # keeps the task referenced until it ends
        task.add_done_callback(self._probe_tasks.discard)

    async def _background_probe(self, server: DlnaServer) -> None:
        try:
            await self.probe_search(server)
        except Exception as exc:  # the stored result stays
            logger.warning("DLNA search probe failed: %s", type(exc).__name__)

    async def _search_caps_for(self, server: DlnaServer) -> list[str]:
        """Search capabilities, cached per server for the discovery TTL."""
        cached = self._search_caps.get(server.id)
        if cached is not None and self._clock() < cached[0]:
            return cached[1]
        try:
            caps = await self.client.get_search_capabilities(server)
        except DlnaBrowseError as exc:
            if exc.error_code not in _NO_ACTION_ERRORS:
                raise
            caps = []
        self._search_caps[server.id] = (self._clock() + self.cache_ttl, caps)
        return caps

    @staticmethod
    def _playable_page(
        server: DlnaServer, page: BrowsePage, kind: SearchKind
    ) -> BrowsePage:
        """Keep folders and audio (narrowed by kind); drop foreign cover URLs."""
        host = urlsplit(server.control_url).hostname
        items = []
        for item in page.items:
            if not (item.is_container or is_audio_item(item)):
                continue
            # Also applied locally: servers without searchable upnp:class ignore kind.
            if (kind == "tracks" and item.is_container) or (
                kind == "folders" and not item.is_container
            ):
                continue
            art = urlsplit(item.album_art_url or "")
            # A cover from another host would make the browser fetch foreign URLs.
            if item.album_art_url and not (
                art.scheme in ("http", "https") and art.hostname == host
            ):
                item = replace(item, album_art_url=None)
            items.append(item)
        return BrowsePage(items, page.number_returned, page.total_matches)

    async def first_child(self, server_id: str, container_id: str) -> DlnaItem | None:
        """First child of the container, None when it is empty."""
        server = await self.resolve(server_id)
        page = await self.client.browse(server, container_id, 0, 1)
        return page.items[0] if page.items else None

    async def first_child_is_audio(self, server_id: str, container_id: str) -> bool:
        """True if the first child of the container is an audio item."""
        first = await self.first_child(server_id, container_id)
        return first is not None and is_audio_item(first)

    async def folder_playability(
        self, server_id: str, object_ids: list[str]
    ) -> dict[str, Playability]:
        """Per folder: playable, unplayable (only unsupported FLAC) or unknown.

        Direct children only; folders are read one after another (at most two at a
        time across requests) and the verdict is cached per folder for a while.
        """
        server = await self.resolve(server_id)
        result: dict[str, Playability] = {}
        for object_id in dict.fromkeys(object_ids):
            result[object_id] = await self._folder_playability(server, object_id)
        return result

    async def _folder_playability(
        self, server: DlnaServer, object_id: str
    ) -> Playability:
        key = (server.id, object_id)
        cached = self._playability.get(key)
        if cached is not None and self._clock() < cached[0]:
            return cached[1]
        try:
            async with self._playability_slots:
                page = await self.client.browse(
                    server, object_id, 0, PLAYABILITY_READ_COUNT
                )
        except DlnaBrowseError as exc:  # not cached: the next request tries again
            logger.debug("DLNA playability check failed: %s", type(exc).__name__)
            return "unknown"
        verdict = _playability_of(page)
        now = self._clock()
        if len(self._playability) >= PLAYABILITY_CACHE_PRUNE_AT:
            # Expired entries must not accumulate over a long session.
            self._playability = {
                k: v for k, v in self._playability.items() if now < v[0]
            }
        self._playability[key] = (now + PLAYABILITY_TTL, verdict)
        return verdict

    async def start_failure_cause(
        self, server_id: str, object_id: str, is_container: bool
    ) -> StartFailureCause:
        """Why the speaker could not start a folder or track, as far as OCT can tell.

        unreadable_listing: the server answers the speaker's own read of the folder
        with XML that is not well-formed (the speaker fails with error 1621, which
        it does not report); unsupported_flac: only FLAC the speaker cannot play.
        A track is checked by its folder's listing (assumption: the speaker reads
        the folder of a track it starts) and by its own format.
        """
        server = await self.resolve(server_id)
        folder: str | None = object_id
        flac = False
        try:
            if is_container:
                flac = await self._folder_playability(server, object_id) == "unplayable"
            else:
                item = await self.client.get_object(server, object_id)
                flac = is_unsupported_flac(item)
                folder = item.parent_id if item.parent_id not in ("", "-1") else None
            if folder is not None and not await self.client.speaker_listing_parses(
                server, folder
            ):
                return "unreadable_listing"
        except DlnaBrowseError as exc:
            logger.debug("DLNA start failure check failed: %s", type(exc).__name__)
        return "unsupported_flac" if flac else "unknown"

    async def get_object_path(self, server_id: str, object_id: str) -> ObjectPath:
        """Object plus its ancestors, read live."""
        server = await self.resolve(server_id)
        if object_id == "0":
            return ObjectPath(server.name, DlnaItem("0", "-1", server.name, True), [])
        item = await self.client.get_object(server, object_id)
        seen = {object_id}
        ancestors: list[DlnaItem] = []
        parent_id = item.parent_id
        while parent_id not in ("0", "-1"):
            if not parent_id or parent_id in seen or len(ancestors) >= MAX_PATH_DEPTH:
                raise DlnaBrowseError("DLNA object path is not resolvable")
            seen.add(parent_id)
            parent = await self.client.get_object(server, parent_id)
            ancestors.append(parent)
            parent_id = parent.parent_id
        ancestors.reverse()
        return ObjectPath(server.name, item, ancestors)

    async def find_album_root(self, server_id: str) -> str | None:
        """First container (breadth-first) directly holding music albums, or None."""
        server = await self.resolve(server_id)
        queue = [("0", 0)]
        calls = 0
        while queue and calls < ALBUM_SEARCH_MAX_CALLS:
            object_id, depth = queue.pop(0)
            calls += 1
            page = await self.client.browse(server, object_id, 0, 200)
            containers = [i for i in page.items if i.is_container]
            if any(i.media_class == ALBUM_CLASS for i in containers):
                return object_id
            if depth < ALBUM_SEARCH_MAX_DEPTH:
                queue.extend((i.id, depth + 1) for i in containers)
        return None


def _playability_of(page: BrowsePage) -> Playability:
    """Verdict of one read of a folder's direct children."""
    audio = [i for i in page.items if is_audio_item(i)]
    if not audio:
        return "unknown"
    if not all(is_unsupported_flac(i) for i in audio):
        return "playable"
    complete = (
        page.total_matches <= page.number_returned
        if page.total_matches is not None
        else page.number_returned < PLAYABILITY_READ_COUNT
    )
    return "unplayable" if complete else "unknown"


def _since(start: float) -> float:
    return round(time.monotonic() - start, 1)
