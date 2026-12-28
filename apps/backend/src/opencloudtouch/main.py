"""
OpenCloudTouch - Main FastAPI Application
Iteration 0: Basic setup with /health endpoint
"""

import logging
import time
from collections.abc import Awaitable, Callable
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from opencloudtouch import __version__, is_official_build
from opencloudtouch.api import devices_router
from opencloudtouch.api.bug_report import router as bug_report_router
from opencloudtouch.bmx.radiobrowser_routes import radiobrowser_router
from opencloudtouch.bmx.resolve_routes import resolve_router
from opencloudtouch.bmx.routes import router as bmx_router
from opencloudtouch.bmx.tunein import resolve_tunein_location
from opencloudtouch.core import request_counter
from opencloudtouch.core.config import get_config, init_config
from opencloudtouch.core.exception_handlers import (
    register_exception_handlers,  # re-exported for backward compat
)
from opencloudtouch.core.logging import setup_logging
from opencloudtouch.core.logs_routes import router as logs_router
from opencloudtouch.core.openapi import install_error_schemas
from opencloudtouch.core.speaker_lock import SpeakerLock
from opencloudtouch.devices.api.event_models import EVENT_MODELS
from opencloudtouch.diagnostics.api.routes import router as device_diagnostics_router
from opencloudtouch.api.diagnostics import router as diagnostics_router
from opencloudtouch.core.static_files import (
    find_frontend_static_dir,
    mount_static_files,
)
from opencloudtouch.db import DeviceRepository
from opencloudtouch.dlna.repository import DlnaSearchProbeRepository
from opencloudtouch.dlna.service import DlnaService
from opencloudtouch.devices.adapter import get_discovery_adapter
from opencloudtouch.dlna.native_routes import router as dlna_native_router
from opencloudtouch.dlna.native_service import (
    DlnaNativeService,
    live_account,
    stored_account,
)
from opencloudtouch.dlna.routes import router as dlna_router
from opencloudtouch.dlna.search_routes import router as dlna_search_router
from opencloudtouch.devices.api.discovery_routes import discovery_router
from opencloudtouch.devices.api.event_routes import event_router
from opencloudtouch.devices.api.settings_routes import (
    settings_router as speaker_settings_router,
)
from opencloudtouch.devices.api.preset_stream_routes import (
    descriptor_router as device_descriptor_router,
)
from opencloudtouch.devices.api.preset_stream_routes import (
    router as device_preset_stream_router,
)
from opencloudtouch.devices.health_check import DeviceHealthCheck
from opencloudtouch.devices.marge_url import speaker_not_set_up
from opencloudtouch.devices.service import DeviceService
from opencloudtouch.devices.services.sleep_timer import SleepTimerService
from opencloudtouch.devices.services.speaker_settings import SpeakerSettingsService
from opencloudtouch.devices.settings_support_repository import (
    SpeakerSettingsSupportRepository,
)
from opencloudtouch.devices.services.wake_timer import WakeTimerService
from opencloudtouch.devices.sleep_timer_repository import SleepTimerRepository
from opencloudtouch.devices.wake_timer_repository import WakeTimerRepository
from opencloudtouch.setup.server_backup import ServerBackupService
from opencloudtouch.setup.server_backup_routes import backup_root
from opencloudtouch.setup.server_backup_routes import router as server_backup_router
from opencloudtouch.devices.services.sync_service import DeviceSyncService
from opencloudtouch.devices.startup_check import StartupCheck
from opencloudtouch.devices.state import DeviceStateManager
from opencloudtouch.devices.websocket.parser import DeviceEvent, EventType
from opencloudtouch.marge.routes import router as marge_router
from opencloudtouch.marge.service import MargeService
from opencloudtouch.marge.source_repository import MargeSourceRepository
from opencloudtouch.migrations.repository import SpeakerMigrationRepository
from opencloudtouch.migrations.service import SpeakerMigrationService
from opencloudtouch.presets.api.playlist_routes import router as playlist_router
from opencloudtouch.presets.api.routes import router as presets_router
from opencloudtouch.presets.api.station_routes import router as stations_router
from opencloudtouch.presets.repository import PresetRepository
from opencloudtouch.presets.service import PresetService, find_content_item_preset
from opencloudtouch.radio.api.routes import router as radio_router
from opencloudtouch.devices.services.play_service import PlayService
from opencloudtouch.recents.repository import RecentsRepository
from opencloudtouch.recents.service import RecentsService
from opencloudtouch.settings.repository import SettingsRepository
from opencloudtouch.settings.routes import router as settings_router
from opencloudtouch.settings.service import SettingsService
from opencloudtouch.setup.routes import router as setup_router
from opencloudtouch.setup.service import SetupService
from opencloudtouch.setup.wizard import WizardService, wizard_router
from opencloudtouch.swupdate.routes import router as swupdate_router
from opencloudtouch.wizard_audit.repository import WizardAuditRepository
from opencloudtouch.wizard_audit.routes import audit_router as wizard_audit_router
from opencloudtouch.stereo_pairs.group_client import get_group_client
from opencloudtouch.stereo_pairs.lifecycle import StereoPairLifecycle
from opencloudtouch.stereo_pairs.repository import StereoPairRepository
from opencloudtouch.stereo_pairs.routes import router as stereo_pairs_router
from opencloudtouch.stereo_pairs.service import StereoPairService
from opencloudtouch.alarms.api.routes import router as alarms_router
from opencloudtouch.alarms.repository import AlarmRepository
from opencloudtouch.alarms.service import AlarmService
from opencloudtouch.zones.repository import ZoneRepository
from opencloudtouch.zones.routes import device_zone_router
from opencloudtouch.zones.routes import router as zones_router
from opencloudtouch.zones.service import ZoneService

# Module-level logger
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application lifespan: startup and shutdown."""
    import asyncio
    from concurrent.futures import ThreadPoolExecutor

    init_config()
    setup_logging()

    logger = logging.getLogger(__name__)
    cfg = get_config()
    _log_startup_info(logger, cfg)
    if cfg.count_speaker_requests:
        request_counter.install(cfg.device_http_port)

    # Performance: Increase thread pool for parallel Bose device I/O
    # Default ~5-8 workers causes serial bottleneck with >5 devices
    # 30 workers allows up to 30 parallel asyncio.to_thread() calls
    loop = asyncio.get_running_loop()
    executor = ThreadPoolExecutor(max_workers=30, thread_name_prefix="bose-io")
    loop.set_default_executor(executor)
    logger.info("Thread pool configured: 30 workers for Bose device I/O")

    # Startup: repositories → services → background tasks
    repos = await _init_repositories(app, cfg, logger)
    await _init_services(app, cfg, repos, logger)
    await _log_household_account(logger, repos["device_repo"])

    try:
        yield
    finally:
        request_counter.uninstall()
        await _shutdown(app, repos, logger)
        executor.shutdown(wait=True)
        logger.info("Thread pool shutdown complete")


def _log_startup_info(logger: logging.Logger, cfg) -> None:
    """Log startup configuration summary."""
    logger.info("OpenCloudTouch starting on %s:%s", cfg.host, cfg.port)
    logger.info("Database: %s", cfg.effective_db_path)
    logger.info("Discovery enabled: %s", cfg.discovery_enabled)
    logger.info("Mock mode: %s", cfg.mock_mode)
    _build_tag = "official" if is_official_build() else "community"
    logger.info("Build: %s [%s]", __version__, _build_tag)


async def _log_household_account(logger: logging.Logger, device_repo) -> None:
    """Log once whether a household account exists (never the id itself)."""
    try:
        account = await device_repo.get_household_account_uuid()
    except Exception as exc:
        logger.warning("Household account check failed: %s", type(exc).__name__)
        return
    logger.info("Household account: %s", "present" if account else "none")


async def _init_repositories(app: FastAPI, cfg, logger: logging.Logger) -> dict:
    """Initialize all database repositories and attach to app.state.

    Returns:
        Dict mapping state attribute names to repository instances.
    """
    db_path = (
        Path(cfg.effective_db_path)
        if isinstance(cfg.effective_db_path, str)
        else cfg.effective_db_path
    )

    repo_classes = [
        ("device_repo", DeviceRepository, cfg.effective_db_path),
        ("settings_repo", SettingsRepository, db_path),
        ("preset_repo", PresetRepository, cfg.effective_db_path),
        ("recents_repo", RecentsRepository, cfg.effective_db_path),
        ("wizard_audit_repo", WizardAuditRepository, cfg.effective_db_path),
        ("zone_repo", ZoneRepository, cfg.effective_db_path),
        ("stereo_pair_repo", StereoPairRepository, cfg.effective_db_path),
        ("marge_source_repo", MargeSourceRepository, cfg.effective_db_path),
        ("speaker_migration_repo", SpeakerMigrationRepository, cfg.effective_db_path),
        ("dlna_probe_repo", DlnaSearchProbeRepository, cfg.effective_db_path),
        ("sleep_timer_repo", SleepTimerRepository, cfg.effective_db_path),
        ("wake_timer_repo", WakeTimerRepository, cfg.effective_db_path),
        (
            "speaker_settings_repo",
            SpeakerSettingsSupportRepository,
            cfg.effective_db_path,
        ),
        ("alarm_repo", AlarmRepository, cfg.effective_db_path),
    ]

    repos = {}
    for attr_name, repo_class, path in repo_classes:
        repo = repo_class(path)
        await repo.initialize()
        setattr(app.state, attr_name, repo)
        repos[attr_name] = repo
        logger.info("%s initialized", attr_name)

    return repos


async def _init_services(
    app: FastAPI, cfg, repos: dict, logger: logging.Logger
) -> None:
    """Initialize all services and attach to app.state."""
    device_repo = repos["device_repo"]
    settings_repo = repos["settings_repo"]
    preset_repo = repos["preset_repo"]
    recents_repo = repos["recents_repo"]

    # One lock for all services and routes that change a speaker (UA-039)
    app.state.speaker_lock = SpeakerLock(device_repo)

    # Recents service
    app.state.recents_service = RecentsService(recents_repo)
    logger.info("RecentsService initialized")

    # Marge service (account sync orchestration)
    app.state.marge_service = MargeService(
        preset_repo, recents_repo, device_repo, source_repo=repos["marge_source_repo"]
    )
    logger.info("MargeService initialized")

    app.state.dlna_service = DlnaService(probe_repo=repos["dlna_probe_repo"])
    # Fills the empty cache after a restart; registered servers would look gone otherwise.
    app.state.dlna_service.refresh_in_background()
    logger.info("DlnaService initialized")

    # Preset service
    app.state.preset_service = PresetService(
        preset_repo, device_repo, dlna_service=app.state.dlna_service
    )
    logger.info("PresetService initialized")

    # Device service (with sync + discovery)
    sync_service = DeviceSyncService(
        repository=device_repo,
        discovery_timeout=cfg.discovery_timeout,
        manual_ips=cfg.manual_device_ips_list or [],
        discovery_enabled=cfg.discovery_enabled,
        settings_repo=settings_repo,
    )
    device_service = DeviceService(
        repository=device_repo,
        sync_service=sync_service,
        discovery_adapter=get_discovery_adapter(),
        stereo_pair_repo=repos["stereo_pair_repo"],
    )
    app.state.device_service = device_service
    logger.info("DeviceService initialized")
    app.state.sleep_timer_service = SleepTimerService(
        device_repo, store=repos["sleep_timer_repo"]
    )
    await app.state.sleep_timer_service.restore()
    app.state.wake_timer_service = WakeTimerService(
        device_repo, store=repos["wake_timer_repo"]
    )
    await app.state.wake_timer_service.restore()
    app.state.speaker_settings_service = SpeakerSettingsService(
        repos["speaker_settings_repo"], device_repo
    )
    app.state.alarm_service = AlarmService(
        repos["alarm_repo"],
        device_repo,
        sleep_timers=app.state.sleep_timer_service,
        start_pair_preset=device_service.start_pair_preset,
    )
    if not cfg.mock_mode:
        app.state.alarm_service.start()
    app.state.server_backup_service = ServerBackupService(
        backup_root(cfg.effective_db_path),
        device_repo,
        speaker_lock=app.state.speaker_lock,
    )
    if cfg.discovery_enabled and cfg.discovery_listen and not cfg.mock_mode:
        app.state.notify_listener = _notify_listener(device_repo, sync_service, cfg)
        app.state.notify_listener.start()
    app.state.play_service = PlayService(
        device_repo, recents_repo, pair_master=device_service.pair_master
    )

    # Zone service (with injected client factory to avoid circular deps)
    from opencloudtouch.devices.adapter import get_device_client

    zone_repo = repos["zone_repo"]
    app.state.zone_service = ZoneService(
        device_repo=device_repo,
        zone_repo=zone_repo,
        client_factory=get_device_client,
        stereo_pair_repo=repos["stereo_pair_repo"],
    )
    logger.info("ZoneService initialized")

    app.state.stereo_pair_service = StereoPairService(
        repo=repos["stereo_pair_repo"], device_repo=device_repo
    )
    app.state.stereo_lifecycle = StereoPairLifecycle(
        app.state.stereo_pair_service,
        repos["stereo_pair_repo"],
        device_repo,
        get_group_client,
    )
    logger.info("StereoPairService initialized")

    # Auto-discover in mock mode
    if cfg.mock_mode:
        logger.info("[MOCK MODE] Auto-discovering devices on startup...")
        result = await device_service.sync_devices()
        logger.info(
            "[MOCK MODE] Device sync: %d synced, %d failed (%d discovered)",
            result.synced,
            result.failed,
            result.discovered,
        )

    # Speaker migrations run before features use the speakers (decision 19)
    app.state.speaker_migration_service = SpeakerMigrationService(
        repos["speaker_migration_repo"], device_repo
    )
    await app.state.speaker_migration_service.run_all()
    logger.info("SpeakerMigrationService initialized")

    app.state.dlna_native_service = DlnaNativeService(
        repos["marge_source_repo"],
        device_repo,
        migration_service=app.state.speaker_migration_service,
        preset_repo=preset_repo if cfg.mock_mode else None,
        # Mock speakers have no /info: the stored account stands in.
        account_reader=stored_account if cfg.mock_mode else live_account,
    )
    logger.info("DlnaNativeService initialized")

    # Settings service
    app.state.settings_service = SettingsService(settings_repo)
    logger.info("SettingsService initialized")

    # Setup service
    app.state.setup_service = SetupService(device_repo=device_repo)
    logger.info("SetupService initialized")

    # Wizard service (orchestrates SSH wizard steps)
    app.state.wizard_service = WizardService(
        audit_repo=repos["wizard_audit_repo"],
        device_repo=device_repo,
        source_repo=repos["marge_source_repo"],
    )
    logger.info("WizardService initialized")

    # Restore service (orchestrates restore wizard steps)
    from opencloudtouch.setup.restore_service import RestoreService

    app.state.restore_service = RestoreService(
        wizard_service=app.state.wizard_service,
        device_repo=device_repo,
        audit_repo=repos["wizard_audit_repo"],
        speaker_lock=app.state.speaker_lock,
    )
    logger.info("RestoreService initialized")

    # One-time startup check: verify setup_status for 'unknown' devices
    if not cfg.mock_mode:
        startup_check = StartupCheck(device_repo)
        await startup_check.run()
        logger.info("Startup device check completed")

    # Background health-check (not in mock/CI mode, opt-out via OCT_DEVICE_POLLING_ENABLED)
    zone_repo = repos.get("zone_repo")
    health_check = DeviceHealthCheck(device_repo, zone_repo=zone_repo)
    if not cfg.mock_mode and cfg.device_polling_enabled:
        health_check.start()
        logger.info("Device health-check started")
    elif not cfg.device_polling_enabled:
        logger.info("Device health-check disabled via OCT_DEVICE_POLLING_ENABLED=false")
    app.state.health_check = health_check

    # Eagerly initialize radio adapters and store in app.state for lifecycle management
    # Only in non-mock mode — mock adapters are stateless and don't need cleanup
    if not cfg.mock_mode:
        from opencloudtouch.radio.adapter import get_radio_adapter

        app.state.radio_adapter = get_radio_adapter("radiobrowser")
        app.state.tunein_adapter = get_radio_adapter("tunein")
        logger.info("Radio adapters initialized")

    await _init_websocket_pipeline(app, cfg, device_repo, logger)


def _find_preset_value(presets, station_name: str, attr: str, info=None) -> str | None:
    """Value of ``attr`` of the preset that plays, if it has one.

    The playing ContentItem names the slot exactly (two presets may carry the same
    station name, e.g. one from TuneIn and one from RadioBrowser). Without a match
    the station name decides, but only when every preset of that name agrees.
    """
    if info is not None:
        match = find_content_item_preset(presets, info)
        if match is not None:
            return getattr(match, attr, None) or None
    station_lower = station_name.casefold()
    values = {
        getattr(preset, attr, None)
        for preset in presets
        if preset.station_name and preset.station_name.casefold() == station_lower
    }
    values.discard(None)
    values.discard("")
    return values.pop() if len(values) == 1 else None


def _make_preset_lookup(
    app: FastAPI, logger: logging.Logger, attr: str
) -> Callable[..., Awaitable[str | None]]:
    """Create a preset attribute lookup closure (stream URL or favicon)."""

    async def _lookup(device_id: str, station_name: str, info=None) -> str | None:
        try:
            presets = await app.state.preset_service.get_all_presets(device_id)
        except Exception:
            logger.debug(
                "Preset %s lookup failed for %s", attr, device_id, exc_info=True
            )
            return None
        value = _find_preset_value(presets, station_name, attr, info)
        if value and attr == "stream_location":
            return await resolve_tunein_location(value)
        return value

    return _lookup


def _multiroom_reconcile(app: FastAPI):
    """zoneUpdated/groupUpdated: reconcile zones and stereo pairs right away (GAP-33/34)."""

    async def reconcile(device_id: str) -> None:
        await app.state.health_check.sync_zones_now()
        await app.state.stereo_lifecycle.reconcile()

    return reconcile


def _ws_state_hook(app: FastAPI):
    """Speaker WebSocket state hook: browsers learn the speaker's connection state (SSE
    ``connection`` event), and a (re)connected speaker runs its pending migrations
    (decision 19) and has its presets reconciled, since OCT may have missed changes while
    disconnected (GAP-19). The reconcile runs even when a migration fails."""

    async def on_state(device_id: str, state) -> None:
        await app.state.device_state_manager.set_connection_state(device_id, state)
        try:
            await app.state.speaker_migration_service.on_connection_state(
                device_id, state
            )
        finally:
            await app.state.preset_service.on_connection_state(device_id, state)

    return on_state


async def _init_websocket_pipeline(
    app: FastAPI, cfg, device_repo, logger: logging.Logger
) -> None:
    """Initialize DeviceStateManager, ICY worker, and WebSocket manager."""
    # Device state manager (WebSocket push → state cache → SSE relay)
    app.state.device_state_manager = DeviceStateManager()

    # ICY metadata worker — enriches radio now-playing events with artwork
    from opencloudtouch.devices.websocket.icy_worker import IcyWorker

    icy_worker = IcyWorker(
        get_stream_url=_make_preset_lookup(app, logger, "stream_location"),
    )
    app.state.device_state_manager.set_icy_worker(icy_worker)

    app.state.device_state_manager.set_preset_favicon_callback(
        _make_preset_lookup(app, logger, "station_favicon"),
    )
    app.state.device_state_manager.start_icy_polling()

    async def _publish_presets(device_id: str, presets: list[dict]) -> None:
        await app.state.device_state_manager.publish(
            DeviceEvent(device_id, EventType.PRESETS, presets=presets)
        )

    app.state.preset_service.on_presets_changed = _publish_presets
    app.state.device_state_manager.set_presets_callback(
        app.state.preset_service.apply_presets_event
    )

    async def _not_set_up(device_id: str) -> bool:
        device = await device_repo.get_by_device_id(device_id)
        return bool(device) and await speaker_not_set_up(device.ip)

    app.state.device_state_manager.set_not_set_up_callback(_not_set_up)
    app.state.device_state_manager.set_multiroom_callback(_multiroom_reconcile(app))
    logger.info("DeviceStateManager initialized (with ICY worker + periodic polling)")

    # WebSocket manager — connects to SoundTouch device WS ports
    # and forwards events to DeviceStateManager
    from opencloudtouch.devices.websocket.manager import WebSocketManager

    ws_manager = WebSocketManager(
        on_event=app.state.device_state_manager.on_event,
        on_state_change=_ws_state_hook(app),
    )
    app.state.ws_manager = ws_manager

    # Mock speakers have no WebSocket: a failing connection would show them as offline
    if cfg.mock_mode:
        logger.info("WebSocketManager: skipped (mock mode)")
        return

    # Wire device sync → WS reconnect for IP changes
    app.state.device_service.set_on_device_synced(ws_manager.ensure_connection)

    # Connect to all known devices
    devices = await device_repo.get_all()
    device_list = [{"device_id": d.device_id, "ip": d.ip} for d in devices]
    if device_list:
        await ws_manager.start(device_list)
        logger.info("WebSocketManager started for %d device(s)", len(device_list))
    else:
        logger.info("WebSocketManager: no devices to connect to")


def _notify_listener(device_repo, sync_service, cfg):
    """SSDP NOTIFY listener: an announced new or moved speaker is synced (GAP-25)."""
    from opencloudtouch.devices.discovery.notify_listener import SsdpNotifyListener
    from opencloudtouch.discovery import SOUNDTOUCH_HTTP_PORT, DiscoveredDevice

    async def known_ip(device_id: str) -> str | None:
        device = await device_repo.get_by_device_id(device_id)
        return device.ip if device else None

    async def probe(ip: str) -> None:
        await sync_service.fetch_and_upsert_one(
            DiscoveredDevice(ip=ip, port=SOUNDTOUCH_HTTP_PORT)
        )

    return SsdpNotifyListener(
        known_ip, probe, interface=cfg.discovery_interface_ip or ""
    )


async def _shutdown(app: FastAPI, repos: dict, logger: logging.Logger) -> None:
    """Graceful shutdown: stop background tasks, close repositories."""
    if getattr(app.state, "notify_listener", None):
        await app.state.notify_listener.stop()
    if getattr(app.state, "sleep_timer_service", None):
        await app.state.sleep_timer_service.stop()
    if getattr(app.state, "wake_timer_service", None):
        await app.state.wake_timer_service.stop()
    if getattr(app.state, "alarm_service", None):
        await app.state.alarm_service.stop()
    # Stop WebSocket manager first (stops pushing events)
    if hasattr(app.state, "ws_manager"):
        await app.state.ws_manager.stop()
        logger.info("WebSocketManager stopped")

    # Stop ICY polling
    if hasattr(app.state, "device_state_manager"):
        await app.state.device_state_manager.stop_icy_polling()
        logger.info("ICY polling stopped")

    await app.state.health_check.stop()
    logger.info("Device health-check stopped")

    # Close radio adapters stored in app.state (#366 memory leak fix)
    radio_adapter = getattr(app.state, "radio_adapter", None)
    if radio_adapter:
        await radio_adapter.close()
        logger.info("RadioBrowserProvider closed")
    tunein_adapter = getattr(app.state, "tunein_adapter", None)
    if tunein_adapter:
        await tunein_adapter.close()
        logger.info("TuneInProvider closed")

    for attr_name, repo in repos.items():
        await repo.close()
        logger.info("%s closed", type(repo).__name__)

    logger.info("OpenCloudTouch shutting down")


# Initialize config before app creation
init_config()

# FastAPI app
app = FastAPI(
    title="OpenCloudTouch",
    version=__version__,
    description="Open-Source replacement for discontinued streaming device cloud features",
    lifespan=lifespan,
)


# ============================================================================
# Exception Handlers - RFC 7807-inspired Standardized Error Responses
# ============================================================================

register_exception_handlers(app)
install_error_schemas(app, EVENT_MODELS)

# ============================================================================
# CORS Middleware
# ============================================================================

# CORS middleware for Web UI
# Security: Check if wildcard is used and log warning
cfg = get_config()
if cfg.cors_origins == ["*"]:
    logger.warning(
        "CORS allows all origins - not recommended for production. "
        "Set OCT_CORS_ORIGINS to restrict access."
    )

app.add_middleware(
    CORSMiddleware,
    allow_origins=cfg.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include API routers
# NOTE: discovery_router MUST come before devices_router so /discover path
# matches before the wildcard /{device_id} route.
app.include_router(
    discovery_router
)  # Device discovery endpoints (/discover, /sync, /stream)
app.include_router(dlna_router)  # DLNA media server discovery and browsing
app.include_router(dlna_native_router)  # Media servers registered on a speaker
app.include_router(dlna_search_router)  # Library search on/off per media server
app.include_router(devices_router)
app.include_router(speaker_settings_router)  # Speaker settings (only what it supports)
app.include_router(presets_router)
app.include_router(radio_router)
app.include_router(settings_router)
app.include_router(stations_router)  # Station descriptors for SoundTouch devices
app.include_router(device_preset_stream_router)  # Stream proxy for Bose presets
app.include_router(device_descriptor_router)  # Preset descriptors (XML) for Bose
app.include_router(bmx_router)  # BMX stream resolution for Bose devices
app.include_router(radiobrowser_router)  # BMX RadioBrowser playback
app.include_router(resolve_router)  # Legacy BMX resolve endpoint
app.include_router(marge_router)  # Marge (streaming.bose.com) account sync
app.include_router(playlist_router)  # M3U/PLS playlist files for Bose presets
app.include_router(setup_router)  # Device setup wizard
app.include_router(wizard_router)  # SSH-driven wizard step endpoints
app.include_router(swupdate_router)  # SWUpdate firmware index emulation
app.include_router(zones_router)  # Multi-room zone management
app.include_router(alarms_router)  # Alarms kept by OCT (the speakers have none)
app.include_router(stereo_pairs_router)  # Stereo pairs (LEFT/RIGHT)
app.include_router(server_backup_router)  # Speaker backups on the OCT server
app.include_router(device_zone_router)  # Per-device zone status
app.include_router(logs_router)  # Backend log download
app.include_router(bug_report_router)  # Bug report submission
app.include_router(diagnostics_router)  # Diagnostics page data
app.include_router(device_diagnostics_router)  # Read-only device diagnosis
app.include_router(wizard_audit_router)  # Wizard audit trail
app.include_router(event_router)  # SSE device event stream


# Monotonic start of the process: /health reports the seconds since then (the About page shows "running since")
_STARTED_AT = time.monotonic()


class HealthConfig(BaseModel):
    """Non-sensitive configuration flags exposed by /health."""

    discovery_enabled: bool


class HealthResponse(BaseModel):
    """Response of GET /health (documented contract used by the frontend)."""

    status: str
    service: str
    version: str
    build: Literal["official", "community"]
    uptime: int
    config: HealthConfig


# Health endpoint
@app.get("/health", tags=["System"])
async def health_check(request: Request) -> HealthResponse:
    """Health check endpoint for Docker and monitoring.

    Minimal response — detailed memory stats available at /api/diagnostics/memory.
    """
    cfg = get_config()

    return HealthResponse(
        status="healthy",
        service="opencloudtouch",
        version=__version__,
        build="official" if is_official_build() else "community",
        uptime=int(time.monotonic() - _STARTED_AT),
        config=HealthConfig(discovery_enabled=cfg.discovery_enabled),
    )


@app.get("/api/health/websockets", tags=["System"])
async def websocket_health(request: Request):
    """WebSocket connection health for all managed devices."""
    ws_manager = getattr(request.app.state, "ws_manager", None)
    if ws_manager is None:
        return JSONResponse(
            status_code=200,
            content={"connections": {}, "total_connected": 0, "total_devices": 0},
        )
    return JSONResponse(status_code=200, content=ws_manager.get_health())


# Static files (frontend) — SPA 404 handler
mount_static_files(app, find_frontend_static_dir(Path(__file__)))


if __name__ == "__main__":  # pragma: no cover
    import uvicorn

    cfg = get_config()
    uvicorn.run(
        "main:app",
        host=cfg.host,
        port=cfg.port,
        log_level=cfg.log_level.lower(),
        reload=True,
        http="h11",  # keeps "Refresh"/"Credentials" casing for the speaker
    )
