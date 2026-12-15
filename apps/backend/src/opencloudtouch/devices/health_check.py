"""Background health-check service for SoundTouch devices.

Periodically pings devices via the SoundTouch API (port 8090) to update
``last_seen`` and detect offline devices.  For devices with
``ssh_permanent=True``, also verifies the BMX URL via SSH every 30 min.
"""

import asyncio
import logging
import re
from datetime import UTC, datetime
from urllib.parse import urlparse

import httpx
from defusedxml.ElementTree import fromstring as parse_xml_string

from opencloudtouch.core.config import get_config
from opencloudtouch.devices.repository import DeviceRepository
from opencloudtouch.discovery import SOUNDTOUCH_HTTP_PORT
from opencloudtouch.zones.repository import ZoneNotFoundError
from opencloudtouch.setup.hosts_check import (
    HOSTS_MARKER_COUNT_COMMAND,
    hosts_redirect_present,
)
from opencloudtouch.setup.ssh_client import SoundTouchSSHClient, check_ssh_port

logger = logging.getLogger(__name__)

# Intervals (seconds)
PING_INTERVAL = 5 * 60  # 5 min
SSH_VERIFY_INTERVAL = 30 * 60  # 30 min
ZONE_SYNC_INTERVAL = 15 * 60  # 15 min — sync zones with device reality
PING_TIMEOUT = 5  # HTTP timeout per device
OFFLINE_THRESHOLD = 15 * 60  # 15 min without response → offline
SSH_FAIL_THRESHOLD = 2  # consecutive failures before resetting ssh_permanent
ZONE_FAIL_THRESHOLD = 3  # consecutive failures before dissolving zone

_URL_RE = re.compile(r"https?://[^\s<>\"']+", re.IGNORECASE)


def _points_to_bose_cloud(text: str) -> bool:
    """True if a URL in ``text`` (the grepped bmxRegistryUrl line) has a bose.com host."""
    for url in _URL_RE.findall(text):
        host = urlparse(url).hostname or ""
        if host == "bose.com" or host.endswith(".bose.com"):
            return True
    return False


class DeviceHealthCheck:
    """Background task that monitors device reachability and setup status."""

    def __init__(self, device_repo: DeviceRepository, zone_repo=None):
        self._device_repo = device_repo
        self._zone_repo = zone_repo
        self._task: asyncio.Task | None = None
        self._last_ssh_verify = 0.0
        self._last_zone_sync = 0.0
        self._running = False
        self._ssh_fail_count: dict[str, int] = {}
        self._zone_fail_count: dict[int, int] = {}
        self._zone_sync_lock = asyncio.Lock()

    async def sync_zones_now(self) -> None:
        """Reconcile zones with the speakers at once (GAP-33: on a zoneUpdated event).

        Serialised: master and members report the same change within seconds.
        """
        async with self._zone_sync_lock:
            await self._zone_sync_all()

    def _cleanup_fail_counters(self, valid_device_ids: set[str]) -> None:
        """Remove failure counters for devices no longer in DB.

        Memory leak fix (#366): prevents unbounded growth of failure tracking dicts.

        Args:
            valid_device_ids: Set of device_ids currently in the database
        """
        # Clean up SSH failure counters
        stale_ssh = set(self._ssh_fail_count.keys()) - valid_device_ids
        for device_id in stale_ssh:
            del self._ssh_fail_count[device_id]

        # Note: Zone failure cleanup handled by zone dissolution logic
        # (zone_fail_count keys are zone IDs, not device IDs)

    def start(self) -> None:
        """Start the background health-check loop."""
        if self._task is not None:
            return
        self._running = True
        self._task = asyncio.create_task(self._run(), name="device-health-check")
        logger.info("Device health-check started")

    async def stop(self) -> None:
        """Stop the background health-check loop gracefully."""
        self._running = False
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                logger.debug("Health-check task cancelled")
                # Swallow only our own cancel(); propagate if the caller is cancelled.
                current = asyncio.current_task()
                if current is not None and current.cancelling():
                    raise
            finally:
                self._task = None
            logger.info("Device health-check stopped")

    async def _run(self) -> None:
        """Main loop: ping every 5 min, SSH verify every 30 min, zone sync every 15 min."""
        import psutil

        cleanup_counter = 0
        memory_log_counter = 0
        process = psutil.Process()

        while self._running:
            try:
                await self._ping_all_devices()

                now = asyncio.get_event_loop().time()
                if now - self._last_ssh_verify >= SSH_VERIFY_INTERVAL:
                    await self._ssh_verify_all()
                    self._last_ssh_verify = now

                if self._zone_repo and now - self._last_zone_sync >= ZONE_SYNC_INTERVAL:
                    await self.sync_zones_now()  # backstop for missed events
                    self._last_zone_sync = now

                # Cleanup fail counters every 60 ping cycles (~60 min with 1 min ping)
                cleanup_counter += 1
                if cleanup_counter >= 60:
                    devices = await self._device_repo.get_all()
                    valid_ids = {d.device_id for d in devices}
                    self._cleanup_fail_counters(valid_ids)
                    cleanup_counter = 0

                # Log memory stats every 5 cycles (~5 min with 1 min ping) (#366)
                memory_log_counter += 1
                if memory_log_counter >= 5:
                    mem_info = process.memory_info()
                    logger.info(
                        "Memory: RSS=%.1f MB, VMS=%.1f MB, Percent=%.1f%%",
                        mem_info.rss / 1024 / 1024,
                        mem_info.vms / 1024 / 1024,
                        process.memory_percent(),
                        extra={
                            "rss_mb": round(mem_info.rss / 1024 / 1024, 1),
                            "vms_mb": round(mem_info.vms / 1024 / 1024, 1),
                            "percent": round(process.memory_percent(), 1),
                        },
                    )
                    memory_log_counter = 0

            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("Health-check cycle failed")

            await asyncio.sleep(PING_INTERVAL)

    async def _ping_all_devices(self) -> None:
        """Ping all devices via SoundTouch HTTP API (port 8090)."""
        devices = await self._device_repo.get_all()
        if not devices:
            return

        now = datetime.now(UTC)

        async with httpx.AsyncClient(timeout=PING_TIMEOUT) as client:
            for device in devices:
                if not device.ip:
                    continue
                reachable, device_name = await self._ping_device(client, device.ip)
                if reachable:
                    await self._handle_reachable(device, device_name, now)
                else:
                    self._handle_unreachable(device, now)

        logger.debug("Health-check ping completed for %d devices", len(devices))

    async def _handle_reachable(
        self, device, device_name: str | None, now: datetime
    ) -> None:
        """Update a reachable device: refresh last_seen and name if changed."""
        device.last_seen = now
        if device_name and device_name != device.name:
            logger.info(
                "Device %s name changed: '%s' -> '%s'",
                device.device_id,
                device.name,
                device_name,
            )
            device.name = device_name
        await self._device_repo.upsert(device)

    @staticmethod
    def _format_duration(seconds: float) -> str:
        """Format seconds into human-readable duration string."""
        total_minutes = int(seconds) // 60
        years, remainder = divmod(total_minutes, 525960)  # 365.25 days
        days, remainder = divmod(remainder, 1440)
        hours, minutes = divmod(remainder, 60)
        parts = []
        if years == 1:
            parts.append("1 year")
        elif years > 1:
            parts.append(f"{years} years")
        if days == 1:
            parts.append("1 day")
        elif days > 0:
            parts.append(f"{days} days")
        if hours == 1:
            parts.append("1 hour")
        elif hours > 0:
            parts.append(f"{hours} hours")
        if minutes == 1:
            parts.append("1 minute")
        else:
            parts.append(f"{minutes} minutes")
        return ", ".join(parts)

    @staticmethod
    def _handle_unreachable(device, now: datetime) -> None:
        """Log a warning if the device has been offline beyond the threshold."""
        if not device.last_seen:
            return
        seconds_since = (now - device.last_seen).total_seconds()
        if seconds_since > OFFLINE_THRESHOLD:
            logger.warning(
                "Device %s (%s) offline for %s",
                device.name,
                device.ip,
                DeviceHealthCheck._format_duration(seconds_since),
            )

    @staticmethod
    async def _ping_device(
        client: httpx.AsyncClient, ip: str
    ) -> tuple[bool, str | None]:
        """Ping a single device via GET /info on the WebServer port.

        Returns:
            Tuple of (reachable, device_name). device_name is None if
            the response could not be parsed.
        """
        try:
            resp = await client.get(
                f"http://{ip}:{SOUNDTOUCH_HTTP_PORT}/info"  # NOSONAR — Bose devices only support HTTP
            )
            if resp.status_code != 200:
                return False, None
            # Extract device name from XML response
            device_name: str | None = None
            try:
                root = parse_xml_string(resp.content)
                name_el = root.find("name")
                if name_el is not None and name_el.text:
                    device_name = name_el.text.strip()
            except Exception:
                logger.debug("Failed to parse device name from /info response (%s)", ip)
            return True, device_name
        except (httpx.ConnectError, httpx.TimeoutException, httpx.ReadError):
            return False, None
        except Exception:
            return False, None

    async def _ssh_verify_all(self) -> None:
        """Verify BMX URL via SSH for devices with ssh_permanent=True.

        Configured devices that still have ssh_permanent=False (installs from
        before enable_permanent_ssh() started persisting the flag, see #407)
        are probed once per cycle and backfilled once SSH proves reachable.
        """
        devices = await self._device_repo.get_all()
        config = get_config()
        our_server = (
            config.station_descriptor_base_url
            or f"http://{config.host}:{config.port}"  # NOSONAR — LAN only
        )

        for device in devices:
            if not device.ip:
                continue

            if not device.ssh_permanent:
                if device.setup_status != "configured":
                    continue
                if not await check_ssh_port(device.ip, timeout=3.0):
                    continue
                logger.info(
                    "Backfilling ssh_permanent for %s (%s): reachable and already configured",
                    device.name,
                    device.ip,
                )
                await self._device_repo.update_setup_status(
                    device_id=device.device_id,
                    setup_status=device.setup_status,
                    ssh_permanent=True,
                )
                device.ssh_permanent = True

            try:
                await self._ssh_verify_device(device, our_server)
            except Exception:
                logger.debug("SSH verify failed for %s (%s)", device.name, device.ip)

    async def _ssh_verify_device(self, device, our_server: str) -> None:
        """Verify a single device via SSH: check BMX URL and update status."""
        if not await check_ssh_port(device.ip, timeout=3.0):
            count = self._ssh_fail_count.get(device.device_id, 0) + 1
            self._ssh_fail_count[device.device_id] = count
            if count >= SSH_FAIL_THRESHOLD:
                logger.warning(
                    "SSH unreachable for %s (%d cycles) — disabling ssh_permanent",
                    device.name,
                    count,
                )
                await self._device_repo.update_setup_status(
                    device_id=device.device_id,
                    setup_status=device.setup_status,
                    ssh_permanent=False,
                )
            else:
                logger.debug("SSH not reachable for %s", device.name)
            return

        # SSH reachable — reset failure counter
        self._ssh_fail_count[device.device_id] = 0

        client = SoundTouchSSHClient(device.ip)
        conn = await client.connect(timeout=5.0)
        if not conn.success:
            return

        try:
            # Check BMX URL (Strategy A: direct URL change)
            result = await client.execute(
                "(cat /mnt/nv/OverrideSdkPrivateCfg.xml 2>/dev/null "
                "|| cat /opt/Bose/etc/SoundTouchSdkPrivateCfg.xml) "
                "| grep -i bmxRegistryUrl"
            )
            bmx_output = result.output or ""

            # Check /etc/hosts (Strategy B: hosts redirect via reverse proxy)
            hosts_result = await client.execute(HOSTS_MARKER_COUNT_COMMAND)
            has_hosts_redirect = hosts_redirect_present(hosts_result.output)

            if our_server in bmx_output or has_hosts_redirect:
                new_status = "configured"
            elif _points_to_bose_cloud(bmx_output):
                new_status = "unconfigured"
            elif "bmxRegistryUrl" in bmx_output:
                new_status = "outdated"
            else:
                return  # Can't determine — keep current status

            if new_status != device.setup_status:
                logger.info(
                    "Device %s status changed: %s → %s",
                    device.name,
                    device.setup_status,
                    new_status,
                )
                await self._device_repo.update_setup_status(
                    device_id=device.device_id,
                    setup_status=new_status,
                )
        finally:
            await client.close()

    @staticmethod
    async def _answers(client) -> bool:
        """True if the speaker answers /info: get_zone_status gives None for "no zone" and
        for "unreachable" alike."""
        try:
            await client.get_info()
            return True
        except Exception:
            return False

    async def _sync_single_zone(self, zone_db, master) -> None:
        """Sync a single zone between DB and device reality."""
        from opencloudtouch.devices.adapter import get_device_client

        if zone_db.id is None:
            logger.error(
                "Zone from DB has no ID, skipping: %s", zone_db.master_device_id
            )
            return

        if not master:
            logger.info(
                "Zone sync: master %s not found in DB → dissolving zone %d",
                zone_db.master_device_id,
                zone_db.id,
            )
            await self._zone_repo.dissolve_zone(zone_db.id)
            return

        if not master.ip:
            logger.debug(
                "Zone sync: master %s has no IP, skipping (may come back)",
                zone_db.master_device_id,
            )
            return

        try:
            client = await asyncio.to_thread(
                get_device_client,
                f"http://{master.ip}:{SOUNDTOUCH_HTTP_PORT}",  # NOSONAR — Bose devices only support HTTP
            )
            status = await client.get_zone_status()

            if not status and await self._answers(client):
                # Empty <zone />: the zone is gone on the speaker (GAP-33)
                logger.info(
                    "Zone sync: master %s reports no zone → dissolving zone %d in DB",
                    master.device_id,
                    zone_db.id,
                )
                await self._zone_repo.dissolve_zone(zone_db.id)
                self._zone_fail_count.pop(zone_db.id, None)
                return

            if not status:
                count = self._zone_fail_count.get(zone_db.id, 0) + 1
                self._zone_fail_count[zone_db.id] = count
                if count >= ZONE_FAIL_THRESHOLD:
                    logger.info(
                        "Zone sync: master %s unreachable %d times → dissolving zone %d in DB",
                        master.device_id,
                        count,
                        zone_db.id,
                    )
                    await self._zone_repo.dissolve_zone(zone_db.id)
                    self._zone_fail_count.pop(zone_db.id, None)
                else:
                    logger.debug(
                        "Zone sync: master %s unreachable (%d/%d), will retry",
                        master.device_id,
                        count,
                        ZONE_FAIL_THRESHOLD,
                    )
                return

            self._zone_fail_count.pop(zone_db.id, None)
            await self._sync_zone_members(zone_db, status)

        except Exception as e:
            logger.exception(
                "Zone sync unexpected error for zone %d: %s",
                zone_db.id,
                str(e),
            )

    async def _sync_zone_members(self, zone_db, status) -> None:
        """Sync zone members between DB and device status."""
        members_db = await self._zone_repo.get_active_members(zone_db.id)
        members_db_ids = {m.device_id for m in members_db}
        members_device_ids = {m.device_id for m in status.members}

        added = members_device_ids - members_db_ids
        removed = members_db_ids - members_device_ids

        if not added and not removed:
            return

        logger.info(
            "Zone sync: drift detected for zone %d — added=%s, removed=%s",
            zone_db.id,
            added or "none",
            removed or "none",
        )

        for device_id in added:
            member = next((m for m in status.members if m.device_id == device_id), None)
            if member:
                try:
                    await self._zone_repo.add_member(zone_db.id, device_id, member.role)
                except ZoneNotFoundError:
                    logger.debug(
                        "Zone sync: zone %d no longer exists, skipping",
                        zone_db.id,
                    )
                    return
                logger.debug("Zone sync: added %s to zone %d", device_id, zone_db.id)

        for device_id in removed:
            await self._zone_repo.remove_member(zone_db.id, device_id)
            logger.debug("Zone sync: removed %s from zone %d", device_id, zone_db.id)

    async def _zone_sync_all(self) -> None:
        """Sync zone database with device reality (every 15 min).

        Detects and resolves zone drift:
        - Zone deleted on device → dissolve in DB
        - Members changed on device → update DB
        - New zone on device → create in DB
        """
        if not self._zone_repo:
            return

        try:
            zones_db = await self._zone_repo.get_all_active_zones()
            if not zones_db:
                logger.debug("Zone sync: no active zones in DB")
                return

            logger.debug(
                "Zone sync: checking %d zone(s) against device reality", len(zones_db)
            )

            for zone_db in zones_db:
                master = await self._device_repo.get_by_device_id(
                    zone_db.master_device_id
                )
                await self._sync_single_zone(zone_db, master)

            logger.debug("Zone sync completed")

        except Exception:
            logger.exception("Zone sync cycle failed")
