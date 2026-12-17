"""Play an item on a speaker without a preset: play now and play recent."""

import asyncio
import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from urllib.parse import urlsplit

from opencloudtouch.core import error_codes
from opencloudtouch.core.exceptions import (
    DeviceCommandRejectedError,
    DeviceNotFoundError,
    raise_coded,
)
from opencloudtouch.core.logging import clip_for_log
from opencloudtouch.devices.adapter import get_device_client
from opencloudtouch.devices.client import ContentItem, DeviceClient
from opencloudtouch.devices.interfaces import IDeviceRepository
from opencloudtouch.devices.marge_url import device_base_url, speaker_not_set_up
from opencloudtouch.devices.services.wake_volume import restore_volume, standby_volume
from opencloudtouch.discovery import SOUNDTOUCH_HTTP_PORT
from opencloudtouch.marge.xml_builder import build_orion_location
from opencloudtouch.recents.models import RecentPlay
from opencloudtouch.recents.repository import RecentsRepository

logger = logging.getLogger(__name__)

RADIO_SOURCE = "LOCAL_INTERNET_RADIO"
DLNA_SOURCE = "STORED_MUSIC"
# Path of OCT's station descriptor; only such radio recents can be replayed.
ORION_STATION_PATH = "/core02/svc-bmx-adapter-orion/prod/orion/station?data="


def radio_item(
    name: str, stream_url: str, logo_url: str | None, base_url: str | None = None
) -> ContentItem:
    """Radio and stream items play through OCT's station descriptor, like presets."""
    location = build_orion_location(stream_url, name, logo_url or "", base_url=base_url)
    return ContentItem(RADIO_SOURCE, location, "", name, "stationurl")


def dlna_item(
    account: str, object_id: str, is_container: bool, name: str
) -> ContentItem:
    """A DLNA folder or track, built without browsing the speaker (hardware T28)."""
    location = object_id if is_container else f"{object_id} TRACK"
    return ContentItem(DLNA_SOURCE, location, account, name)


class PlayService:
    """Select ContentItems on a speaker; nothing is stored."""

    def __init__(
        self,
        device_repository: IDeviceRepository,
        recents_repository: RecentsRepository,
        client_factory: Callable[[str], DeviceClient] = get_device_client,
        not_set_up: Callable[[str], Awaitable[bool]] = speaker_not_set_up,
        pair_master: Callable[[str], Awaitable[str]] | None = None,
        oct_base: Callable[[str], Awaitable[str]] = device_base_url,
    ) -> None:
        self._devices = device_repository
        self._recents = recents_repository
        self._client_factory = client_factory
        self._not_set_up = not_set_up
        self._pair_master = pair_master
        self._oct_base = oct_base

    async def _target(self, device_id: str) -> str:
        """The speaker that plays: in standby the other speaker of a stereo pair wakes the
        pair but plays its last item instead of the requested one (GAP-44, hardware)."""
        return await self._pair_master(device_id) if self._pair_master else device_id

    async def _base_url(self, device_id: str) -> str:
        device = await self._devices.get_by_device_id(device_id)
        if not device:
            raise DeviceNotFoundError(device_id)
        return f"http://{device.ip}:{SOUNDTOUCH_HTTP_PORT}"  # NOSONAR — Bose devices only support HTTP

    @asynccontextmanager
    async def _client(self, base_url: str) -> AsyncIterator[DeviceClient]:
        client = await asyncio.to_thread(self._client_factory, base_url)
        try:
            yield client
        finally:
            await client.close()

    @staticmethod
    async def _ready_accounts(client: DeviceClient) -> dict[str, str]:
        """READY STORED_MUSIC accounts of the speaker, lower-case key -> its spelling."""
        return {
            s.account.lower(): s.account
            for s in await client.get_source_list()
            if s.source == DLNA_SOURCE and s.status.upper() == "READY"
        }

    async def _select(
        self, client: DeviceClient, device_id: str, item: ContentItem
    ) -> None:
        level = await standby_volume(client)  # GAP-32: a wake forces the turn-on volume
        try:
            await client.select_content_item(item)
        except DeviceCommandRejectedError:
            # Only a refused play reads the speaker's margeURL; normal plays add no request
            device = await self._devices.get_by_device_id(device_id)
            if device and await self._not_set_up(device.ip):
                raise_coded(
                    502,
                    error_codes.SPEAKER_NOT_SET_UP,
                    "The speaker is not set up for this OpenCloudTouch",
                )
            raise_coded(
                502, error_codes.PLAY_FAILED, "The speaker could not play the item"
            )
        logger.info(
            "Playing a %s item on device %s",
            clip_for_log(item.source),
            clip_for_log(device_id),
        )
        if level is not None:
            await restore_volume(client, level)

    async def play_radio(
        self, device_id: str, name: str, stream_url: str, logo_url: str | None
    ) -> ContentItem:
        """Play a radio station or stream URL."""
        target = await self._target(device_id)
        speaker_url = await self._base_url(target)
        item = radio_item(
            name,
            stream_url,
            logo_url,
            await self._oct_base(urlsplit(speaker_url).hostname or ""),
        )
        async with self._client(speaker_url) as client:
            await self._select(client, target, item)
        return item

    async def play_dlna(
        self,
        device_id: str,
        server_id: str,
        object_id: str,
        is_container: bool,
        name: str,
    ) -> ContentItem:
        """Play a DLNA folder or track of a server registered on the speaker."""
        target = await self._target(device_id)
        async with self._client(await self._base_url(target)) as client:
            account = (await self._ready_accounts(client)).get(f"{server_id}/0".lower())
            if account is None:
                raise_coded(
                    404,
                    error_codes.DLNA_SERVER_NOT_FOUND,
                    "Media server is not registered on the speaker",
                )
            item = dlna_item(account, object_id, is_container, name)
            await self._select(client, target, item)
        return item

    async def play_recent(
        self, device_id: str, recent_id: int | None = None
    ) -> ContentItem:
        """Play the newest playable recent, or the one with ``recent_id``; unplayable rows
        are skipped."""
        target = await self._target(device_id)
        base_url = await self._base_url(target)
        oct_base = await self._oct_base(urlsplit(base_url).hostname or "")
        candidates = [
            r
            for r in await self._recents.get_recents(device_id)
            if replayable(r) and recent_id in (None, r.id)
        ]
        if candidates:
            async with self._client(base_url) as client:
                item = await self._select_first_playable(
                    client, target, candidates, oct_base
                )
            if item is not None:
                return item
        raise_coded(404, error_codes.NO_RECENT_ITEM, "No playable recent item")

    async def _select_first_playable(
        self,
        client: DeviceClient,
        device_id: str,
        candidates: list[RecentPlay],
        oct_base: str,
    ) -> ContentItem | None:
        """Select the first candidate that can be played; None if none can."""
        ready: dict[str, str] | None = None
        for recent in candidates:
            if recent.source == RADIO_SOURCE:
                # The stored location may carry an address from an older setup.
                location = (
                    oct_base
                    + recent.location[recent.location.index(ORION_STATION_PATH) :]
                )
                item = ContentItem(
                    RADIO_SOURCE, location, "", recent.name, "stationurl"
                )
            else:
                if ready is None:
                    ready = await self._ready_accounts(client)
                account = ready.get((recent.source_account or "").lower())
                if account is None:
                    continue  # server no longer registered on the speaker
                item = ContentItem(DLNA_SOURCE, recent.location, account, recent.name)
            await self._select(client, device_id, item)
            return item
        return None


def replayable(recent: RecentPlay) -> bool:
    """Radio needs OCT's descriptor; DLNA needs its account (old rows have none)."""
    if recent.source == RADIO_SOURCE:
        return ORION_STATION_PATH in recent.location
    return recent.source == DLNA_SOURCE and bool(recent.source_account)
