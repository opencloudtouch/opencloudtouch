"""Domain service for preset management.

This service encapsulates the business logic for managing preset mappings.
It separates concerns: Routes handle HTTP, Service handles business logic,
Repository handles data persistence.
"""

import asyncio
import ipaddress
import logging
import os
import socket
import time
from typing import TYPE_CHECKING, Any, Awaitable, Callable, List, Optional
from urllib.parse import SplitResult, urljoin, urlsplit, urlunsplit

import httpx
from defusedxml.ElementTree import fromstring as parse_xml_string

from opencloudtouch.core import error_codes
from opencloudtouch.core.exceptions import (
    DeviceConnectionError,
    DeviceNotFoundError,
    raise_coded,
)
from opencloudtouch.core.logging import clip_for_log
from opencloudtouch.devices.client import StoredMusicItem
from opencloudtouch.devices.marge_url import fetch_device_marge_url, points_at_this_oct
from opencloudtouch.devices.repository import DeviceRepository
from opencloudtouch.devices.websocket.connection import ConnectionState
from opencloudtouch.discovery import SOUNDTOUCH_HTTP_PORT
from opencloudtouch.presets.models import Preset, SourceTab
from opencloudtouch.presets.parser import (
    DevicePresetParser,
    oct_station_uuid,
    orion_station,
)
from opencloudtouch.presets.repository import PresetRepository

# Small /navigate pages: one 1000-item request of a 1447-item parent took > 15 s
# and blocked the speaker's next /navigate (T22 2a/2b).
_BROWSE_PAGE = 50
_BROWSE_BUDGET = 60.0  # seconds for all pages of one save
_INDEX_SLACK = 5  # the speaker may hide items, so an index hint starts a bit earlier

if TYPE_CHECKING:
    from opencloudtouch.devices.client import NowPlayingInfo
    from opencloudtouch.dlna.service import DlnaService
    from opencloudtouch.recents.models import RecentPlay

logger = logging.getLogger(__name__)

_UNREACHABLE_MSG = "Stream URL is not reachable"

# Receives the device id and its full preset list (the GET /api/presets shape)
PresetsListener = Callable[[str, list[dict[str, Any]]], Awaitable[None]]


def preset_payload(preset: Preset) -> dict[str, Any]:
    """One preset in the shape GET /api/presets/{device_id} returns."""
    return {**preset.to_dict(), "dlna": preset.is_dlna}


def _content(presets: List[Preset]) -> list[dict[str, Any]]:
    """Preset payloads without the timestamps every import rewrites."""
    stamps = ("created_at", "updated_at")
    return [
        {k: v for k, v in preset_payload(p).items() if k not in stamps} for p in presets
    ]


async def fetch_device_presets(device_ip: str) -> bytes:
    """Fetch a speaker's /presets XML.

    Raises:
        DeviceConnectionError: If the device is unreachable
    """
    device_url = f"http://{device_ip}:{SOUNDTOUCH_HTTP_PORT}/presets"  # NOSONAR — Bose devices only support HTTP
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.get(device_url)
            response.raise_for_status()
    except httpx.HTTPError as e:
        raise DeviceConnectionError(device_ip, str(e)) from e
    return response.content


class PresetService:
    """Service for managing preset mappings.

    This service provides business logic for preset operations,
    ensuring separation between HTTP layer (routes) and data layer (repository).
    """

    def __init__(
        self,
        repository: PresetRepository,
        device_repository: DeviceRepository,
        dlna_service: "DlnaService | None" = None,
    ):
        """Initialize the preset service.

        Args:
            repository: PresetRepository instance for preset data persistence
            device_repository: DeviceRepository instance for device lookups
            dlna_service: DlnaService for native DLNA presets (folder check, cover)
        """
        self.repository = repository
        self.device_repository = device_repository
        self.dlna_service = dlna_service
        self._parser = DevicePresetParser()
        # Set at startup: pushes a changed preset list to the SSE device stream
        self.on_presets_changed: PresetsListener | None = None
        self._refreshing: set[str] = set()

    @staticmethod
    async def _validate_stream_url(
        url: str,
    ) -> list[ipaddress.IPv4Address | ipaddress.IPv6Address]:
        """Validate HTTP(S) URL and return all safe DNS targets without fetching audio."""
        try:
            parsed = urlsplit(url.strip())
            hostname = parsed.hostname
            port = parsed.port
        except ValueError as exc:
            raise ValueError("Invalid stream URL") from exc

        if (
            parsed.scheme not in {"http", "https"}
            or not hostname
            or parsed.username is not None
            or parsed.password is not None
            or port == 0
        ):
            raise ValueError("Stream URL must use HTTP or HTTPS")

        if port is None:
            port = 443 if parsed.scheme == "https" else 80
        try:
            addresses = await asyncio.wait_for(
                asyncio.get_running_loop().getaddrinfo(
                    hostname, port, type=socket.SOCK_STREAM
                ),
                timeout=3.0,
            )
        except OSError as exc:
            raise ValueError(_UNREACHABLE_MSG) from exc

        ips = [ipaddress.ip_address(address[4][0]) for address in addresses]
        if not ips or any(not ip.is_global or ip.is_multicast for ip in ips):
            raise ValueError("Stream URL resolves to a non-public IP address")
        return list(dict.fromkeys(ips))

    @staticmethod
    async def _probe_stream_ip(
        current_url: str, parsed: SplitResult, ip: Any, timeout: httpx.Timeout
    ) -> str | None:
        """Probe the stream on one verified address.

        Returns the redirect target, or None if the stream is reachable.
        ``httpx.RequestError`` propagates so the caller can try the next address.
        """
        port = parsed.port or (443 if parsed.scheme == "https" else 80)
        extensions = (
            {"sni_hostname": parsed.hostname} if parsed.scheme == "https" else {}
        )
        ip_host = f"[{ip}]" if ip.version == 6 else str(ip)
        pinned_url = urlunsplit(
            (
                parsed.scheme,
                f"{ip_host}:{port}",
                parsed.path or "/",
                parsed.query,
                "",
            )
        )
        try:
            async with (
                httpx.AsyncClient(
                    timeout=timeout, follow_redirects=False, trust_env=False
                ) as client,
                client.stream(
                    "GET",
                    pinned_url,
                    headers={"Host": parsed.netloc},
                    extensions=extensions,
                ) as response,
            ):
                if response.status_code in {301, 302, 303, 307, 308}:
                    location = response.headers.get("location")
                    if not location:
                        raise ValueError(_UNREACHABLE_MSG)
                    return urljoin(current_url, location)
                response.raise_for_status()
                return None
        except httpx.HTTPStatusError as exc:
            raise ValueError(_UNREACHABLE_MSG) from exc

    @staticmethod
    async def _check_stream_reachable(url: str) -> None:
        """Check a manually entered stream before saving, including redirects."""
        current_url = url.strip()
        timeout = httpx.Timeout(5.0, connect=3.0)
        for _ in range(6):
            ips = await PresetService._validate_stream_url(current_url)
            parsed = urlsplit(current_url)
            redirect_url = None

            for ip in ips:
                try:
                    redirect_url = await PresetService._probe_stream_ip(
                        current_url, parsed, ip, timeout
                    )
                except httpx.RequestError:
                    # Try another verified DNS address if this one cannot connect.
                    continue
                if redirect_url is None:
                    return
                break

            if redirect_url is None:
                raise ValueError(_UNREACHABLE_MSG)
            current_url = redirect_url
        raise ValueError("Too many stream URL redirects")

    async def set_preset(
        self,
        device_id: str,
        preset_number: int,
        station_uuid: str,
        station_name: str,
        station_url: str,
        station_homepage: Optional[str] = None,
        station_favicon: Optional[str] = None,
        source_tab: SourceTab | None = None,
    ) -> Preset:
        """Set a preset for a device.

        Creates or updates a preset mapping AND programs the Bose device.
        This ensures the physical preset button will play the configured station.

        Args:
            device_id: Device identifier
            preset_number: Preset number (1-6)
            station_uuid: RadioBrowser station UUID
            station_name: Station name
            station_url: Stream URL
            station_homepage: Optional station homepage URL
            station_favicon: Optional station favicon URL
            source_tab: Dialog tab the preset was saved from (None: unmarked)

        Returns:
            The saved Preset object

        Raises:
            ValueError: If preset_number is not between 1-6
            DeviceNotFoundError: If the device is unknown
            DeviceConnectionError: If the speaker is unreachable (nothing is saved)
        """
        if station_uuid.startswith("manual-"):
            await self._check_stream_reachable(station_url)

        # 1. Program the speaker first: if it is unreachable this raises
        # DeviceConnectionError and nothing is saved, so OCT and speaker stay in sync.
        device = await self.device_repository.get_by_device_id(device_id)
        if not device:
            raise DeviceNotFoundError(device_id)

        from opencloudtouch.devices.adapter import get_device_client
        from opencloudtouch.devices.marge_url import device_base_url

        base_url = f"http://{device.ip}:{SOUNDTOUCH_HTTP_PORT}"  # NOSONAR — Bose devices only support HTTP
        client = await asyncio.to_thread(get_device_client, base_url)
        try:
            await client.store_preset(
                device_id=device_id,
                preset_number=preset_number,
                station_url=station_url,
                station_name=station_name,
                oct_backend_url=await device_base_url(device.ip),
                station_image_url=station_favicon or "",
                station_uuid=station_uuid,
            )
        finally:
            await client.close()
        logger.info(
            "Bose device programmed: Preset %d = %s",
            preset_number,
            clip_for_log(station_name, 64),
        )

        # 2. Save to the OpenCloudTouch database
        preset = Preset(
            device_id=device_id,
            preset_number=preset_number,
            station_uuid=station_uuid,
            station_name=station_name,
            station_url=station_url,
            station_homepage=station_homepage,
            station_favicon=station_favicon,
            source="LOCAL_INTERNET_RADIO",  # OCT-managed presets from RadioBrowser
            source_tab=source_tab,
        )
        saved_preset = await self.repository.set_preset(preset)
        logger.info(
            "Set preset %d in database for device %s: %s",
            preset_number,
            clip_for_log(device_id, 64),
            clip_for_log(station_name, 64),
        )
        await self._publish_all(device_id)
        return saved_preset

    async def set_dlna_preset(
        self,
        device_id: str,
        preset_number: int,
        server_id: str,
        parent_id: str,
        object_id: str,
        confirm: bool = False,
        index: int | None = None,
        artwork_url: str | None = None,
        artist: str | None = None,
    ) -> Preset:
        """Save a DLNA folder/track as a native preset (speaker first, then DB).

        The ContentItem is stored exactly as the speaker's /navigate returned it.
        ``index`` (position in OCT's browse) and ``artwork_url`` are optional
        hints that save the slow speaker paging and server path lookup.
        ``artist`` (from OCT's browse) is shown under the title on the device card.

        Raises:
            DeviceNotFoundError: If the device is unknown
            DeviceConnectionError: If the speaker is unreachable (nothing is saved)
            CodedApiError: 404 object not found, 409 folder without audio first
                (unless confirm), 502 speaker/server error
        """
        from opencloudtouch.devices.adapter import get_device_client

        if self.dlna_service is None:
            raise RuntimeError("PresetService has no DlnaService")
        device = await self.device_repository.get_by_device_id(device_id)
        if not device:
            raise DeviceNotFoundError(device_id)

        base_url = f"http://{device.ip}:{SOUNDTOUCH_HTTP_PORT}"  # NOSONAR
        client = await asyncio.to_thread(get_device_client, base_url)
        try:
            item = await self._find_speaker_item(
                client, server_id, parent_id, object_id, index
            )
            if (
                item.is_directory
                and not confirm
                and not await self._dlna(
                    self.dlna_service.first_child_is_audio(server_id, object_id)
                )
            ):
                raise_coded(
                    409,
                    error_codes.DLNA_FOLDER_NO_AUDIO_FIRST,
                    "Folder does not start with an audio item",
                    extra={"title": item.item_name},
                )
            artwork = await self._dlna_artwork(
                self.dlna_service, server_id, object_id, artwork_url
            )
            await client.store_native_preset(preset_number, item, artwork or "")
        finally:
            await client.close()

        saved = await self.repository.set_preset(
            Preset(
                device_id=device_id,
                preset_number=preset_number,
                station_uuid=f"STORED_MUSIC_{preset_number}",
                station_name=item.item_name,
                station_url=item.location,
                station_favicon=artwork,
                source="STORED_MUSIC",
                source_account=item.source_account,
                station_artist=artist or None,
                source_tab="dlna",
            )
        )
        await self._publish_all(device_id)
        return saved

    async def set_dlna_preset_from_recent(
        self,
        device_id: str,
        preset_number: int,
        recent: "RecentPlay | None",
        confirm: bool = False,
    ) -> Preset:
        """Save a media library recent as a native preset.

        The recent knows server and object, not the parent folder: the object is
        read live from the media server, then ``set_dlna_preset`` stores it.

        Raises:
            DeviceNotFoundError: If the device is unknown (before any server call)
            CodedApiError: 404 recent_not_saveable, plus the codes of set_dlna_preset
        """
        if self.dlna_service is None:
            raise RuntimeError("PresetService has no DlnaService")
        if not await self.device_repository.get_by_device_id(device_id):
            raise DeviceNotFoundError(device_id)
        account = recent.source_account if recent else None
        if (
            recent is None
            or recent.source != "STORED_MUSIC"
            or not account
            or not account.endswith("/0")
        ):
            raise_coded(404, error_codes.RECENT_NOT_SAVEABLE, "Recent cannot be saved")
        server_id = account.removesuffix("/0")
        object_id = recent.location.removesuffix(" TRACK")
        path = await self._dlna(self.dlna_service.get_object_path(server_id, object_id))
        return await self.set_dlna_preset(
            device_id,
            preset_number,
            server_id,
            path.item.parent_id,
            object_id,
            confirm,
            artwork_url=path.item.album_art_url,
            artist=path.item.artist,
        )

    @staticmethod
    async def _dlna(call: Any) -> Any:
        """Await a DlnaService call; map its failures to coded API errors."""
        from opencloudtouch.dlna.client import DlnaBrowseError
        from opencloudtouch.dlna.errors import classify

        try:
            return await call
        except (DlnaBrowseError, LookupError) as exc:
            status, code, detail = classify(exc)
            raise_coded(status, code, detail)

    @staticmethod
    async def _find_speaker_item(
        client: Any,
        server_id: str,
        parent_id: str,
        object_id: str,
        index: int | None = None,
    ) -> StoredMusicItem:
        """Find the speaker's own ContentItem for the object, page by page.

        An ``index`` hint tries its page first, then the full scan from 1.
        1602 and 1608 are retried once in the client.
        """
        deadline = time.monotonic() + _BROWSE_BUDGET
        start = 1 if index is None else max(1, index + 1 - _INDEX_SLACK)
        hinted = start > 1
        while True:
            browse = await PresetService._browse_speaker_page(
                client, server_id, parent_id, start, deadline
            )
            for item in browse.items:
                if item.location.removesuffix(" TRACK") == object_id:
                    return item
            if hinted:  # the hint is wrong: correctness rests on the full scan
                start, hinted = 1, False
                continue
            start += _BROWSE_PAGE
            # shortcut: without <totalItems>, a page shortened by skipped items
            # ends the search early; the real speaker reports the total.
            if len(browse.items) < _BROWSE_PAGE or (
                browse.total is not None and start > browse.total
            ):
                raise_coded(404, error_codes.DLNA_OBJECT_NOT_FOUND, "Object not found")

    @staticmethod
    async def _browse_speaker_page(
        client: Any, server_id: str, parent_id: str, start: int, deadline: float
    ) -> Any:
        """One browse page of the speaker; times out or fails with a coded error."""
        if time.monotonic() > deadline:
            raise_coded(
                504, error_codes.DLNA_SERVER_TIMEOUT, "Speaker browse timed out"
            )
        browse = await client.browse_stored_music(
            f"{server_id}/0",
            None if parent_id == "0" else parent_id,
            start,
            _BROWSE_PAGE,
        )
        if browse.error_code is not None:
            raise_coded(
                502,
                error_codes.DLNA_UPSTREAM_ERROR,
                f"Speaker could not browse server (error {browse.error_code})",
            )
        return browse

    @staticmethod
    async def _dlna_artwork(
        dlna: "DlnaService",
        server_id: str,
        object_id: str,
        artwork_url: str | None = None,
    ) -> Optional[str]:
        """Cover URL of the object if it is on the media server's own host."""
        from opencloudtouch.dlna.client import DlnaBrowseError

        try:
            server = await dlna.resolve(server_id)
            art = artwork_url
            if art is None:  # the full path walk is slow; the browse list has it
                art = (
                    await dlna.get_object_path(server_id, object_id)
                ).item.album_art_url
        except (DlnaBrowseError, LookupError):
            return None
        parts = urlsplit(art or "")
        host = urlsplit(server.control_url).hostname
        if parts.scheme in ("http", "https") and parts.hostname == host:
            return art
        return None

    async def get_preset(self, device_id: str, preset_number: int) -> Optional[Preset]:
        """Get a specific preset for a device.

        Args:
            device_id: Device identifier
            preset_number: Preset number (1-6)

        Returns:
            The Preset object if found, None otherwise
        """
        return await self.repository.get_preset(device_id, preset_number)

    async def get_all_presets(self, device_id: str) -> List[Preset]:
        """Get the stored presets of a device; empty slots are not included."""
        return await self.repository.get_all_presets(device_id)

    async def refresh_from_device(self, device_id: str, shown: List[Preset]) -> None:
        """Background sync after a GET: publish the list if it differs from *shown*.

        At most one sync per device is in flight; failures are logged as warnings
        and never raised. Mock speakers keep presets only in OCT (sync is a no-op).
        """
        if device_id in self._refreshing:
            return
        self._refreshing.add(device_id)
        try:
            await self._sync_from_device(device_id)
            presets = await self.repository.get_all_presets(device_id)
            if _content(presets) != _content(shown):
                await self._publish(device_id, presets)
        except Exception as exc:
            logger.warning(
                "Speaker presets unreadable for %s, keeping OCT rows: %s",
                device_id,
                type(exc).__name__,
            )
        finally:
            self._refreshing.discard(device_id)

    async def _publish(self, device_id: str, presets: List[Preset]) -> None:
        """Push the full preset list of a device to the SSE device stream."""
        if self.on_presets_changed is not None:
            await self.on_presets_changed(
                device_id, [preset_payload(p) for p in presets]
            )

    async def _publish_all(self, device_id: str) -> None:
        """Push the device's stored preset list, e.g. after an OCT write."""
        await self._publish(device_id, await self.repository.get_all_presets(device_id))

    async def clear_preset(self, device_id: str, preset_number: int) -> bool:
        """Clear a specific preset for a device.

        Args:
            device_id: Device identifier
            preset_number: Preset number (1-6)

        Returns:
            True if preset was deleted, False if it didn't exist
        """
        await self._remove_on_device(device_id, preset_number)
        result = await self.repository.clear_preset(device_id, preset_number)

        if result:
            logger.info(  # NOSONAR
                "Cleared preset %d for device %s", preset_number, device_id
            )
        await self._publish_all(device_id)
        return bool(result)

    async def clear_all_presets(self, device_id: str) -> int:
        """Clear all presets for a device.

        Args:
            device_id: Device identifier

        Returns:
            Number of presets deleted
        """
        for preset in await self.repository.get_all_presets(device_id):
            await self._remove_on_device(device_id, preset.preset_number)
        count = await self.repository.clear_all_presets(device_id)

        logger.info("Cleared %d presets for device %s", count, device_id)  # NOSONAR
        await self._publish_all(device_id)
        return count

    async def on_connection_state(self, device_id: str, state: ConnectionState) -> None:
        """WebSocket hook: take the speaker's presets over whenever OCT (re)connects (GAP-19).

        While disconnected OCT misses the speaker's preset PUT and presetsUpdated event,
        and the next /full would replace the user's preset with OCT's older list. The
        speaker wins; an unreadable speaker keeps OCT's rows and is only logged.
        """
        if state != ConnectionState.CONNECTED:
            return
        try:
            await self.sync_presets_from_device(device_id)
        except Exception as exc:  # best effort: a reconnect must never fail on this
            logger.warning(
                "Preset reconcile after connect failed for %s: %s",
                device_id,
                type(exc).__name__,
            )

    async def sync_presets_from_device(self, device_id: str) -> int | None:
        """Sync presets from the speaker (see ``_sync_from_device``) and publish them."""
        count = await self._sync_from_device(device_id)
        await self._publish_all(device_id)
        return count

    async def _sync_from_device(self, device_id: str) -> int | None:
        """Sync presets from physical device to OCT database.

        Fetches presets from device's /presets endpoint and imports them into OCT.
        Only a speaker that uses this OCT as its Marge server is imported (see
        ``_uses_this_oct``); otherwise the stored presets stay and None is returned.

        Args:
            device_id: Device identifier

        Returns:
            Number of presets synced, None when the stored presets were kept

        Raises:
            ValueError: If device not found
            httpx.HTTPError: If device is unreachable
        """
        device = await self.device_repository.get_by_device_id(device_id)
        if not device:
            raise DeviceNotFoundError(device_id)
        # Mock speakers keep presets only in OCT: there is no /presets to read.
        if os.getenv("OCT_MOCK_MODE", "false").lower() == "true":
            return 0

        logger.info(
            "Syncing presets from device %s (%s)",
            clip_for_log(device_id, 64),
            device.ip,
            extra={"device_id": device_id, "device_ip": device.ip},
        )

        root = parse_xml_string(await self._fetch_device_presets(device.ip))
        return await self._import_presets(device_id, root)

    async def apply_presets_event(self, device_id: str, raw_xml: str) -> None:
        """Import a speaker's presetsUpdated event and push the full list via SSE.

        The event carries the speaker's whole <presets> list. If it cannot be
        read, the sync from the speaker runs instead. The list is always published.
        """
        try:
            updated = parse_xml_string(raw_xml).find("presetsUpdated")
        except Exception:  # defusedxml raises ParseError or ValueError subclasses
            updated = None
        presets_root = None
        if updated is not None:
            # <presets> wrapper as in GET /presets; tolerate <preset> children directly
            presets_root = updated.find("presets")
            if presets_root is None and updated.find("preset") is not None:
                presets_root = updated
        if presets_root is None:
            logger.info(
                "presetsUpdated for %s unreadable: syncing from speaker", device_id
            )
            try:
                await self._sync_from_device(device_id)
            except Exception as exc:
                logger.warning(
                    "Speaker presets unreadable for %s, keeping OCT rows: %s",
                    device_id,
                    type(exc).__name__,
                )
        else:
            logger.info("presetsUpdated for %s parsed from the event", device_id)
            await self._import_presets(device_id, presets_root)
        # Always publish: OCT's own save already updated the DB, so a diff hides it.
        await self._publish_all(device_id)

    async def _uses_this_oct(self, device_id: str) -> bool:
        """Import gate: only a speaker whose margeURL points at this OCT is imported.

        A speaker of another Marge server (or one whose /info is unreadable) would
        otherwise overwrite and clear the presets OCT stores for it.
        """
        if os.getenv("OCT_MOCK_MODE", "false").lower() == "true":
            return True  # mock speakers have no /info
        device = await self.device_repository.get_by_device_id(device_id)
        try:
            marge_url = await self._fetch_marge_url(device.ip) if device else None
        except (httpx.HTTPError, DeviceConnectionError):
            marge_url = None
        if marge_url and await points_at_this_oct(marge_url):
            return True
        logger.info(
            "Speaker %s does not use this OCT as its Marge server: keeping stored presets",
            clip_for_log(device_id, 64),
        )
        return False

    async def adopt_speaker_presets(self, device_id: str) -> int:
        """Take a speaker's presets over for the setup wizard, past the import gate.

        The wizard moves the speaker to this OCT: after its reboot it fetches OCT's /full and
        replaces its presets with OCT's list (GAP-19), so OCT must hold them first even while
        the speaker still names another Marge server. Raises if the speaker cannot be read:
        the caller must not reboot it then.
        """
        device = await self.device_repository.get_by_device_id(device_id)
        if not device:
            raise DeviceNotFoundError(device_id)
        if os.getenv("OCT_MOCK_MODE", "false").lower() == "true":
            return 0
        root = parse_xml_string(await self._fetch_device_presets(device.ip))
        count = await self._import_presets(device_id, root, gate=False) or 0
        await self._publish_all(device_id)
        logger.info(
            "Adopted %d preset(s) of %s for the setup",
            count,
            clip_for_log(device_id, 64),
        )
        return count

    async def _import_presets(
        self, device_id: str, root: Any, gate: bool = True
    ) -> int | None:
        """Store a speaker's <presets> list as the device's OCT rows (the one importer).

        Returns the number imported, or None when the gate kept the stored presets.
        ``gate=False`` is only for the setup wizard (``adopt_speaker_presets``).
        """
        if gate and not await self._uses_this_oct(device_id):
            return None
        slots_on_device = [elem.get("id") for elem in root.findall("preset")]
        parsed_presets = [
            preset
            for elem in root.findall("preset")
            if (preset := self._parser.parse_element(elem, device_id))
        ]
        synced_count = 0

        for preset in parsed_presets:
            existing = await self.repository.get_preset(device_id, preset.preset_number)
            if existing and _is_same_item(existing, preset):
                # Same item: OCT keeps its metadata and identity (decision 9, L5, N2).
                preset.station_uuid = existing.station_uuid
                preset.station_url = existing.station_url
                preset.source = existing.source
                preset.station_homepage = existing.station_homepage
                preset.station_artist = existing.station_artist
                preset.source_tab = existing.source_tab
                preset.station_favicon = (
                    preset.station_favicon or existing.station_favicon
                )
                if preset.source == "STORED_MUSIC" and not preset.source_account:
                    # Repairs only an account OCT's own /full dropped (T22 5c).
                    preset.source_account = existing.source_account
            await self.repository.set_preset(preset)
            synced_count += 1
            logger.info(
                "Synced preset %d: %s (source: %s)",
                preset.preset_number,
                preset.station_name,
                preset.source,
                extra={
                    "device_id": device_id,
                    "preset_number": preset.preset_number,
                    "source": preset.source,
                },
            )

        # The device is the source of truth: drop OCT slots the device does not have;
        # a slot it has but OCT cannot read keeps its OCT row (L3).
        for slot in range(1, 7):
            if str(slot) not in slots_on_device:
                await self.repository.clear_preset(device_id, slot)

        logger.info(
            "Synced %d presets from device %s",
            synced_count,
            clip_for_log(device_id, 64),
            extra={"device_id": device_id, "synced_count": synced_count},
        )
        return synced_count

    async def _remove_on_device(self, device_id: str, preset_number: int) -> None:
        """Clear a slot on the speaker.

        Raises whatever the speaker call raises (for example DeviceConnectionError
        when it is offline), so the caller can leave the OCT database untouched.
        """
        from opencloudtouch.devices.adapter import get_device_client

        device = await self.device_repository.get_by_device_id(device_id)
        if not device:
            return
        # SoundTouch speakers only speak plain HTTP on the LAN
        base_url = f"http://{device.ip}:{SOUNDTOUCH_HTTP_PORT}"  # NOSONAR
        client = await asyncio.to_thread(get_device_client, base_url)
        try:
            await client.remove_preset(preset_number)
        finally:
            await client.close()

    _fetch_device_presets = staticmethod(fetch_device_presets)
    _fetch_marge_url = staticmethod(fetch_device_marge_url)


def _is_same_item(existing: Preset, imported: Preset) -> bool:
    """True when the speaker's item is the one OCT stored in the slot.

    OCT stores a TuneIn station without a stream URL (it is resolved at play time),
    while the speaker reports OCT's Orion location for it. That location carries the
    station's TuneIn id, so it names the same item.
    """
    if existing.station_url == imported.station_url:
        return True
    tunein_id = orion_station(imported.station_url or "").get("tuneinId")
    return (
        bool(tunein_id)
        and not existing.station_url
        and existing.station_uuid == tunein_id
    )


async def match_stored_music_preset(
    result: dict[str, object],
    info: "NowPlayingInfo",
    device_id: str,
    preset_service: PresetService,
) -> Preset | None:
    """Mark the slot whose ContentItem matches location + account (decision 31).

    Reads the stored rows (no speaker read); never matched by station name; the
    UDN is compared case-insensitively.
    """
    if not info.location or not info.source_account:
        return None
    account = info.source_account.casefold()
    try:
        presets = await preset_service.get_all_presets(device_id)
    except Exception:
        logger.debug(
            "[NowPlaying] Preset lookup failed for %s", device_id, exc_info=True
        )
        return None
    match = next(
        (
            p
            for p in presets
            if p.station_url == info.location
            and (p.source_account or "").casefold() == account
        ),
        None,
    )
    if match:
        result["preset_number"] = match.preset_number
        if not result["artwork_url"] and match.station_favicon:
            result["artwork_url"] = match.station_favicon
    return match


async def match_content_item_preset(
    info: "NowPlayingInfo", device_id: str, preset_service: PresetService
) -> Preset | None:
    """Slot whose stored ContentItem is the playing one, for every non-DLNA source.

    Compares source and location (and the account when both carry one) with the
    stored rows; never the station name, which another app may have changed. An
    OCT radio preset stored with its stream URL matches by its station UUID; one
    played through OCT's Orion location by the stream URL or TuneIn id it carries.
    """
    if not info.location:
        return None
    try:
        presets = await preset_service.get_all_presets(device_id)
    except Exception:
        logger.debug(
            "[NowPlaying] Preset lookup failed for %s", device_id, exc_info=True
        )
        return None
    return find_content_item_preset(presets, info)


def find_content_item_preset(
    presets: List[Preset], info: "NowPlayingInfo"
) -> Preset | None:
    """The preset among ``presets`` that holds the playing ContentItem, or None."""
    if not info.location:
        return None
    uuid = oct_station_uuid(info.location)
    orion = orion_station(info.location)
    stream_url, tunein_id = orion.get("streamUrl"), orion.get("tuneinId")
    account = (info.source_account or "").casefold()

    def _same(p: Preset) -> bool:
        if p.source != info.source:
            return False
        if account and p.source_account and p.source_account.casefold() != account:
            return False
        return (
            p.station_url == info.location
            or (uuid is not None and p.station_uuid == uuid)
            or (bool(stream_url) and p.station_url == stream_url)
            or (bool(tunein_id) and p.station_uuid == tunein_id)
        )

    return next((p for p in presets if _same(p)), None)
