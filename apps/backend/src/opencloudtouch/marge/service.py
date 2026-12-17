"""Marge account sync service.

Orchestrates preset and recents data for Bose streaming.bose.com
account sync protocol. Keeps route handlers thin.
"""

import asyncio
import base64
import hashlib
import json
import logging
from datetime import UTC, datetime
from typing import Any, Callable, Optional
from urllib.parse import parse_qs, urlparse

from opencloudtouch.core.logging import clip_for_log
from opencloudtouch.core.source_types import BASE_SOURCES
from opencloudtouch.devices.adapter import get_device_client
from opencloudtouch.devices.client import DeviceClient
from opencloudtouch.devices.repository import DeviceRepository
from opencloudtouch.discovery import SOUNDTOUCH_HTTP_PORT
from opencloudtouch.marge.source_repository import (
    FIRST_SOURCE_ID,
    MargeSourceRepository,
    MediaServerSource,
)
from opencloudtouch.marge.xml_builder import source_name_for_id
from opencloudtouch.presets.models import Preset
from opencloudtouch.presets.parser import orion_station, preset_from_content_item
from opencloudtouch.presets.repository import PresetRepository
from opencloudtouch.recents.models import RecentPlay
from opencloudtouch.recents.repository import RecentsRepository

logger = logging.getLogger(__name__)

_MAX_UNMATCHED = 256


def _station_from_location(source: str, location: str, name: str) -> tuple[str, str]:
    """Stream URL and artwork behind a preset location the speaker reports.

    OCT hands out Orion adapter locations (``...station?data=<base64 json>``) for
    its own stations; storing that URL again would wrap it twice, so unwrap it.
    """
    if source != "TUNEIN":
        data = parse_qs(urlparse(location).query).get("data")
        if data:
            try:
                decoded = json.loads(base64.urlsafe_b64decode(data[0]))
                # TuneIn stations are stored without a stream URL (resolved at play time)
                fallback = "" if decoded.get("tuneinId") else location
                return (
                    decoded.get("streamUrl") or fallback,
                    decoded.get("imageUrl") or "",
                )
            except (ValueError, AttributeError):
                logger.warning("[MARGE] Undecodable Orion location for preset %s", name)
    return location, ""


def _account_of_same_item(existing: Preset | None, location: str) -> str | None:
    """Account of the slot's preset if it holds the same item (T22 5c)."""
    # Same item without account: OCT's own /full dropped it.
    if existing and existing.station_url == location:
        return existing.source_account
    return None


def _station_preset(
    device_id: str,
    slot: int,
    source: str,
    location: str,
    name: str,
    existing: Preset | None,
    artwork: str | None,
) -> Preset:
    """Preset for a station; the same station keeps the artwork and tab of the slot."""
    station_url, art = _station_from_location(source, location, name)
    # A TuneIn station has no stream URL: only its id tells which station it is
    tunein_id = None if station_url else orion_station(location).get("tuneinId")
    same_station = (
        existing is not None
        and existing.station_url == station_url
        and (not tunein_id or existing.station_uuid == tunein_id)
    )
    slot_uuid = existing.station_uuid if existing else f"marge_{slot}"
    kept_art = existing.station_favicon if existing and same_station else None
    return Preset(
        device_id=device_id,
        preset_number=slot,
        station_uuid=tunein_id or slot_uuid,
        station_name=name,
        station_url=station_url,
        station_homepage=existing.station_homepage if existing else None,
        station_favicon=art or artwork or kept_art,
        source=source,
        source_tab=existing.source_tab if existing and same_station else None,
    )


def _import_stored_music(
    device_id: str,
    slot: int,
    location: str,
    account: str,
    name: str,
    existing: Preset | None,
    artwork: str | None,
) -> Preset | None:
    """Import a STORED_MUSIC preset like "Load from device" (decision 28)."""
    same_item = existing is not None and existing.station_url == location
    imported = preset_from_content_item(
        device_id,
        slot,
        "STORED_MUSIC",
        location,
        account,
        name,
        artwork or (existing.station_favicon if existing and same_item else None),
    )
    if imported and existing and same_item:
        imported.station_artist = existing.station_artist
        imported.source_tab = existing.source_tab
    return imported


def token_tag(token: str) -> str:
    """Short fingerprint for logs; the token itself is never logged."""
    return hashlib.sha256(token.encode()).hexdigest()[:8]


class MargeService:
    """Orchestrates account data assembly for Bose device sync."""

    def __init__(
        self,
        preset_repo: PresetRepository,
        recents_repo: RecentsRepository,
        device_repo: Optional[DeviceRepository] = None,
        source_repo: Optional[MargeSourceRepository] = None,
        client_factory: Callable[[str], DeviceClient] = get_device_client,
    ) -> None:
        self._preset_repo = preset_repo
        self._recents_repo = recents_repo
        self._device_repo = device_repo
        self._source_repo = source_repo
        self._client_factory = client_factory
        # /full callers OCT could not match, by address (GAP-09); in memory only
        self._unmatched: dict[str, dict[str, Any]] = {}

    async def resolve_caller(
        self, account_id: str, client_ip: str | None, authorization: str | None
    ) -> tuple[str | None, str | None]:
        """Find the calling device of an account and the token to hand it.

        The speaker's ``Authorization`` token wins; an empty, ``null`` or unknown
        one falls back to the client IP. Returns ``(device_id, refresh_token)``;
        the token is only set when the speaker did not present the stored one.
        """
        if not self._device_repo:
            return None, None
        presented = (authorization or "").strip()
        device = None
        if presented and presented != "null":
            device = await self._device_repo.get_by_marge_token(presented)
            if device and device.marge_account_uuid != account_id:
                device = None
        path = "token"
        if device is None and client_ip:
            path = "ip"
            shared = await self._device_repo.get_all_by_account_uuid(account_id)
            device = next((d for d in shared if d.ip == client_ip), None)
        if device is None:
            logger.info(
                "[MARGE] Caller of account %s resolved by none: answering 503",
                clip_for_log(account_id, 64),
            )
            return None, None
        if path == "token" and client_ip and client_ip != device.ip:
            await self._device_repo.update_ip(device.device_id, client_ip)
            logger.info(
                "[MARGE] Caller of account %s resolved by token: device %s IP updated",
                clip_for_log(account_id, 64),
                device.device_id,
            )
        token = await self._device_repo.ensure_marge_token(device.device_id)
        logger.info(
            "[MARGE] Caller of account %s resolved by %s: device %s, token %s",
            clip_for_log(account_id, 64),
            path,
            device.device_id,
            token_tag(token),
        )
        if token != presented:
            logger.info(
                "[MARGE] Handing token %s to device %s",
                token_tag(token),
                device.device_id,
            )
            return device.device_id, token
        return device.device_id, None

    async def issue_token(self, device_id: str) -> str | None:
        """Token for ``device_id`` (AddDevice answer); None if the device is unknown."""
        if not self._device_repo or not await self._device_repo.get_by_device_id(
            device_id
        ):
            return None
        return await self._device_repo.ensure_marge_token(device_id)

    async def resolve_device_id_for_account(
        self, account_id: str, client_ip: str | None = None
    ) -> Optional[str]:
        """Resolve account_id (margeAccountUUID) to device_id (MAC).

        Args:
            account_id: The marge account UUID from the streaming request
            client_ip: Caller address; several devices may share one account, so
                with an IP only the device stored under that IP matches

        Returns:
            device_id if found, None otherwise
        """
        if not self._device_repo:
            logger.warning(  # NOSONAR
                "[MARGE] No device_repo - cannot resolve account %s",
                account_id,
            )
            return None

        if client_ip is not None:
            shared = await self._device_repo.get_all_by_account_uuid(account_id)
            return next((d.device_id for d in shared if d.ip == client_ip), None)

        device = await self._device_repo.get_by_account_uuid(account_id)
        if device:
            logger.info(  # NOSONAR — internal device mapping
                "[MARGE] Resolved account %s -> device %s (%s)",
                account_id,
                device.device_id,
                device.name,
            )
            return device.device_id

        # Fallback: account_id might be the device_id itself (MAC address)
        device = await self._device_repo.get_by_device_id(account_id)
        if device:
            logger.info(  # NOSONAR
                "[MARGE] Fallback: account_id %s is device_id (%s)",
                account_id,
                device.name,
            )
            return device.device_id

        logger.warning(  # NOSONAR
            "[MARGE] No device found for account UUID %s", account_id
        )
        return None

    async def get_full_account(
        self, device_id: str
    ) -> tuple[list[Preset], list[RecentPlay]]:
        """Get full account data (presets + recents) for a device.

        Returns:
            Tuple of (presets, recents)
        """
        presets = await self._preset_repo.get_all_presets(device_id)
        recents = await self._recents_repo.get_recents(device_id)
        logger.info(  # NOSONAR — internal IDs
            "[MARGE] Account sync: %d presets, %d recents for %s",
            len(presets),
            len(recents),
            device_id,
        )
        return presets, recents

    async def get_presets(self, device_id: str) -> list[Preset]:
        """Get presets for a device."""
        return await self._preset_repo.get_all_presets(device_id)

    async def add_recent(self, recent: RecentPlay) -> RecentPlay:
        """Store a recent the speaker reported (upserts by location)."""
        return await self._recents_repo.add_recent(recent)

    async def delete_recent(self, device_id: str, recent_id: int) -> bool:
        """Remove a recent the speaker deleted, so the next /full does not bring it back."""
        return await self._recents_repo.delete_recent(device_id, recent_id)

    def note_unmatched(self, client_ip: str, account_id: str) -> None:
        """Remember a /full caller OCT could not match (GAP-09)."""
        record = self._unmatched.pop(client_ip, None) or {"requests": 0}
        record.update(
            account=account_id,
            requests=record["requests"] + 1,
            last_at=datetime.now(UTC).isoformat(),
        )
        self._unmatched[client_ip] = record
        while len(self._unmatched) > _MAX_UNMATCHED:
            self._unmatched.pop(next(iter(self._unmatched)))  # oldest first

    def clear_unmatched(self, client_ip: str) -> None:
        self._unmatched.pop(client_ip, None)

    def unmatched_caller(self, client_ip: str) -> dict[str, Any] | None:
        return self._unmatched.get(client_ip)

    async def get_recents(self, device_id: str) -> list[RecentPlay]:
        """Get recently played items for a device."""
        return await self._recents_repo.get_recents(device_id)

    async def device_name(self, device_id: str) -> str | None:
        """The speaker's name in OCT; None if the device is unknown."""
        if not self._device_repo:
            return None
        device = await self._device_repo.get_by_device_id(device_id)
        return device.name if device else None

    async def rename_device(self, device_id: str, name: str) -> bool:
        """Take over the name a speaker reports; False if the device is unknown."""
        if not self._device_repo:
            return False
        return await self._device_repo.update_name(device_id, name)

    async def store_preset(
        self,
        device_id: str,
        slot: int,
        source_id: str,
        name: str,
        location: str,
        source_account: str | None = None,
        artwork: str | None = None,
    ) -> Preset:
        """Store a preset the speaker wrote (upsert; keeps uuid and homepage of the slot)."""
        source = next(
            (s.source_type for s in BASE_SOURCES if s.streaming_id == source_id),
            source_id,
        )
        stored = (
            await self._stored_source(device_id, source_id)
            if source == source_id
            else None
        )
        if stored:
            source = "STORED_MUSIC"
        existing = await self._preset_repo.get_preset(device_id, slot)
        account = source_account or (stored.account if stored else None)
        if not account and source == "STORED_MUSIC":
            account = _account_of_same_item(existing, location)
        if source == "STORED_MUSIC" and account:
            imported = _import_stored_music(
                device_id, slot, location, account, name, existing, artwork
            )
            if imported:
                return await self._preset_repo.set_preset(imported)
        return await self._preset_repo.set_preset(
            _station_preset(device_id, slot, source, location, name, existing, artwork)
        )

    async def _stored_source(
        self, device_id: str, source_id: str
    ) -> Optional[MediaServerSource]:
        """The media server stored under ``source_id`` for the device's account."""
        if not source_id.isdigit() or not self._device_repo or not self._source_repo:
            return None
        device = await self._device_repo.get_by_device_id(device_id)
        account = device.marge_account_uuid if device else None
        if not account:
            return None
        return await self._source_repo.get_by_id(account, int(source_id))

    async def recent_source(
        self, device_id: str, source_id: str
    ) -> tuple[str, str | None]:
        """Source and account behind the ``sourceid`` of a reported recent.

        OCT's media-server ids resolve to STORED_MUSIC with ``<server_id>/0``,
        fixed ids to their source type without account; unknown ids stay raw.
        """
        if source_id.isdigit() and int(source_id) >= FIRST_SOURCE_ID:
            stored = await self._stored_source(device_id, source_id)
            if stored is not None:
                return "STORED_MUSIC", stored.account
        return source_name_for_id(source_id) or source_id, None

    async def delete_preset(self, device_id: str, slot: int) -> int:
        """Remove a preset the speaker deleted; returns the number of rows removed."""
        return await self._preset_repo.clear_preset(device_id, slot)

    async def add_source(
        self, account_id: str, server_id: str, display_name: str
    ) -> Optional[MediaServerSource]:
        """Store a media server the speaker registered; None if no device has the account."""
        if not self._device_repo or not self._source_repo:
            return None
        if not await self._device_repo.get_all_by_account_uuid(account_id):
            return None
        source = await self._source_repo.upsert(account_id, server_id, display_name)
        logger.info("[MARGE/SOURCE] Stored source %d", source.source_id)
        await self._push_sources_updated(account_id)
        return source

    async def adopt_media_servers(
        self, account_id: str, servers: list[tuple[str, str]]
    ) -> None:
        """Store a moving speaker's media servers ``(udn, name)`` for its new account.

        The setup wizard calls this before the reboot: /full must list the servers the
        speaker's STORED_MUSIC presets use, else the firmware drops those presets. No push:
        the speaker reboots and reads /full anyway.
        """
        if not self._source_repo:
            return
        for server_id, name in servers:
            await self._source_repo.upsert(account_id, server_id, name)
        if servers:
            logger.info(
                "[MARGE/SOURCE] Adopted %d media server(s) for the setup", len(servers)
            )

    async def remove_source(self, account_id: str, source_id: int) -> bool:
        """Remove a stored source; False (idempotent) if it did not exist."""
        if not self._source_repo or not await self._source_repo.delete(
            account_id, source_id
        ):
            return False
        logger.info("[MARGE/SOURCE] Removed source %d", source_id)
        await self._push_sources_updated(account_id)
        return True

    async def list_sources(self, account_id: str) -> list[MediaServerSource]:
        """List the account's stored media-server sources."""
        if not self._source_repo:
            return []
        return await self._source_repo.list_for_account(account_id)

    async def _push_sources_updated(self, account_id: str) -> None:
        """Tell every speaker of the account to re-read its sources; never raises."""
        try:
            devices = (
                await self._device_repo.get_all_by_account_uuid(account_id)
                if self._device_repo
                else []
            )
            for device in devices:
                client = await asyncio.to_thread(
                    self._client_factory,
                    f"http://{device.ip}:{SOUNDTOUCH_HTTP_PORT}",  # NOSONAR - LAN HTTP only
                )
                try:
                    await client.notify_sources_updated(device.device_id)
                finally:
                    await client.close()
        except (
            Exception
        ) as exc:  # noqa: BLE001 - a failed push must not fail the request
            logger.warning(
                "[MARGE/SOURCE] sourcesUpdated push failed: %s", type(exc).__name__
            )
