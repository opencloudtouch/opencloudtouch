"""Speaker settings: probe support once, store it, read and write values with read-back."""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable
from datetime import datetime
from typing import Any, NoReturn, Protocol

from opencloudtouch.core.error_codes import (
    SPEAKER_SETTING_NOT_APPLIED,
    SPEAKER_SETTING_UNSUPPORTED,
)
from opencloudtouch.core.exceptions import (
    DeviceCommandRejectedError,
    DeviceConnectionError,
    DeviceNotFoundError,
    DomainValidationError,
    raise_coded,
)
from opencloudtouch.core.logging import clip_for_log
from opencloudtouch.devices.settings_client import (
    SpeakerSettingsClient,
    get_settings_client,
)
from opencloudtouch.devices.settings_models import (
    LANGUAGE_CODES,
    ClockFormat,
    LevelControl,
    SettingsValues,
    SpeakerSettings,
    StoredSupport,
)
from opencloudtouch.devices.settings_support_repository import (
    SpeakerSettingsSupportRepository,
)

logger = logging.getLogger(__name__)

# The speaker's clock counts as synchronised when it is this close to OCT's time.
CLOCK_TOLERANCE_SECONDS = 120
# Years a manually entered clock time may have (the firmware's clock counts from 2000).
CLOCK_YEARS = range(2000, 2100)


class _Devices(Protocol):
    async def get_by_device_id(self, device_id: str) -> Any: ...


ClientFactory = Callable[[str, str], SpeakerSettingsClient]


def _now() -> datetime:
    return datetime.now().astimezone()


def _not_applied(name: str) -> NoReturn:
    raise_coded(
        502,
        SPEAKER_SETTING_NOT_APPLIED,
        f"The speaker did not apply the setting {name}",
        params={"setting": name},
    )


async def _rejected_as_coded(call: Awaitable[None], name: str) -> None:
    """A speaker that answers with an error keeps its old value: 502, not 500."""
    try:
        await call
    except DeviceCommandRejectedError:
        _not_applied(name)


class SpeakerSettingsService:
    def __init__(
        self,
        repo: SpeakerSettingsSupportRepository,
        devices: _Devices,
        client_factory: ClientFactory = get_settings_client,
        clock: Callable[[], datetime] = _now,
    ) -> None:
        self._repo = repo
        self._devices = devices
        # Creating a settings client does no I/O (unlike get_device_client): no to_thread
        self._make_client = client_factory
        self._clock = clock

    async def _client(self, device_id: str) -> SpeakerSettingsClient:
        device = await self._devices.get_by_device_id(device_id)
        if device is None:
            raise DeviceNotFoundError(device_id)
        return self._make_client(device.ip, getattr(device, "model", "") or "")

    async def _support(
        self, device_id: str, client: SpeakerSettingsClient, refresh: bool = False
    ) -> StoredSupport:
        stored = None if refresh else await self._repo.get(device_id)
        if stored is None:
            support = await client.probe()
            stored = StoredSupport(
                device_id=device_id, support=support, probed_at=self._clock()
            )
            await self._repo.save(stored)
            logger.info(
                "Stored the settings support of %s", clip_for_log(device_id, 64)
            )
        return stored

    async def get(self, device_id: str, refresh: bool = False) -> SpeakerSettings:
        """Stored support (probed on first use) and the live values."""
        client = await self._client(device_id)
        stored = await self._support(device_id, client, refresh)
        try:
            values = await client.read(stored.support)
            reachable = True
        except DeviceConnectionError:
            values, reachable = SettingsValues(), False
        return SpeakerSettings(
            device_id=device_id,
            reachable=reachable,
            probed_at=stored.probed_at,
            support=stored.support,
            values=values,
        )

    async def _write(
        self,
        device_id: str,
        supported: Callable[[StoredSupport], bool],
        write: Callable[[SpeakerSettingsClient], Awaitable[None]],
        applied: Callable[[SettingsValues], bool],
        name: str,
    ) -> SpeakerSettings:
        """Write one setting, then read it back; the speaker's answer is the truth."""
        client = await self._client(device_id)
        stored = await self._support(device_id, client)
        if not supported(stored):
            raise_coded(
                409,
                SPEAKER_SETTING_UNSUPPORTED,
                f"The speaker does not support the setting {name}",
                params={"setting": name},
            )
        await _rejected_as_coded(write(client), name)
        values = await client.read(stored.support)
        if not applied(values):
            _not_applied(name)
        return SpeakerSettings(
            device_id=device_id,
            reachable=True,
            probed_at=stored.probed_at,
            support=stored.support,
            values=values,
        )

    async def set_language(self, device_id: str, value: int) -> SpeakerSettings:
        if value not in LANGUAGE_CODES:
            raise DomainValidationError(f"Unknown language code {value}", field="value")
        return await self._write(
            device_id,
            lambda s: s.support.language,
            lambda c: c.set_language(value),
            lambda v: v.language == value,
            "language",
        )

    async def set_clock_display(
        self, device_id: str, enabled: bool | None, fmt: ClockFormat | None
    ) -> SpeakerSettings:
        if enabled is None and fmt is None:
            raise DomainValidationError("Nothing to change", field="enabled")
        return await self._write(
            device_id,
            lambda s: s.support.clock_display,
            lambda c: c.set_clock_display(enabled, fmt),
            lambda v: (enabled is None or v.clock_display == enabled)
            and (fmt is None or v.clock_format == fmt),
            "clock_display",
        )

    async def sync_clock_time(self, device_id: str) -> SpeakerSettings:
        """Set the speaker's clock to OCT's local time."""
        return await self._write_clock_time(device_id, self._clock())

    async def set_clock_time(self, device_id: str, value: datetime) -> SpeakerSettings:
        """Set the speaker's clock to a date and time entered by hand.

        A value without a zone is the wall-clock time in OCT's local zone (the zone
        ``sync_clock_time`` uses); a value with a zone is converted to it.
        """
        target = value.astimezone()
        if target.year not in CLOCK_YEARS:
            raise DomainValidationError(
                f"The year must be between {CLOCK_YEARS.start} and {CLOCK_YEARS.stop - 1}",
                field="local_time",
            )
        return await self._write_clock_time(device_id, target)

    async def _write_clock_time(
        self, device_id: str, target: datetime
    ) -> SpeakerSettings:
        """Write the clock, then check the read-back is close to the target."""

        def applied(values: SettingsValues) -> bool:
            if values.clock_time is None:
                return False
            speaker = datetime.fromisoformat(values.clock_time)
            local = target.replace(tzinfo=None)
            return abs((speaker - local).total_seconds()) <= CLOCK_TOLERANCE_SECONDS

        return await self._write(
            device_id,
            lambda s: s.support.clock_time,
            lambda c: c.set_clock_time(target),
            applied,
            "clock_time",
        )

    async def set_auto_standby(self, device_id: str, enabled: bool) -> SpeakerSettings:
        return await self._write(
            device_id,
            lambda s: s.support.auto_standby,
            lambda c: c.set_auto_standby(enabled),
            lambda v: v.auto_standby == enabled,
            "auto_standby",
        )

    async def set_level(
        self, device_id: str, control: LevelControl, value: int
    ) -> SpeakerSettings:
        client = await self._client(device_id)
        level = (await self._support(device_id, client)).support.level(control)
        if level is not None and not level.accepts(value):
            raise DomainValidationError(
                f"{control} must be between {level.minimum} and {level.maximum} "
                f"in steps of {level.step}",
                field="value",
            )
        return await self._write(
            device_id,
            lambda s: s.support.level(control) is not None,
            lambda c: c.set_level(control, value),
            lambda v: getattr(v, control) == value,
            control,
        )

    async def set_audio_mode(self, device_id: str, mode: str) -> SpeakerSettings:
        client = await self._client(device_id)
        modes = (await self._support(device_id, client)).support.audio_modes
        if modes and mode not in modes:
            raise DomainValidationError(f"Unknown audio mode {mode}", field="mode")
        return await self._write(
            device_id,
            lambda s: bool(s.support.audio_modes),
            lambda c: c.set_audio_mode(mode),
            lambda v: v.audio_mode == mode,
            "audio_mode",
        )

    async def _bluetooth(
        self, device_id: str, action: Callable[[SpeakerSettingsClient], Awaitable[None]]
    ) -> None:
        client = await self._client(device_id)
        stored = await self._support(device_id, client)
        if not stored.support.bluetooth:
            raise_coded(
                409,
                SPEAKER_SETTING_UNSUPPORTED,
                "The speaker does not support Bluetooth",
                params={"setting": "bluetooth"},
            )
        await _rejected_as_coded(action(client), "bluetooth")

    async def enter_bluetooth_pairing(self, device_id: str) -> None:
        """Pairing mode: the speaker is visible for new Bluetooth devices."""
        await self._bluetooth(device_id, lambda c: c.enter_bluetooth_pairing())

    async def clear_bluetooth_paired(self, device_id: str) -> None:
        """Forget all paired Bluetooth devices."""
        await self._bluetooth(device_id, lambda c: c.clear_bluetooth_paired())
