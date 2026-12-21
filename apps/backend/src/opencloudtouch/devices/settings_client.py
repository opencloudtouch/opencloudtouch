"""Adapter for the speaker's own settings on its local API (port 8090).

Endpoints as in bosesoundtouchapi (soundtouchclient.py / models): /capabilities,
/supportedURLs, /language, /clockDisplay, /clockTime, /systemtimeout, /bass,
/bassCapabilities, /balance, /audioproducttonecontrols, /audioproductlevelcontrols,
/audiodspcontrols, /bluetoothInfo, /enterBluetoothPairing, /clearBluetoothPaired.
An endpoint that answers with an HTTP error (404 on models without it) is "not supported".
The probe only reads: /enterBluetoothPairing and /clearBluetoothPaired act on a GET and are
never called while probing.

The speaker's small web server is asked at most ``MAX_PARALLEL_REQUESTS`` endpoints at a time.
Reachability is decided by ``/info`` alone (the endpoint every OCT feature uses): once it has
answered, an optional endpoint that times out or drops the connection is "not supported", not
"speaker unreachable". If an optional endpoint fails that way, ``/info`` is asked again, so a
speaker that went offline during the probe still counts as unreachable (and nothing is stored).
"""

from __future__ import annotations

import asyncio
import logging
import os
import time
from abc import ABC, abstractmethod
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Any, ClassVar
from xml.etree.ElementTree import Element  # nosec B405 - only builds, never parses
from xml.sax.saxutils import quoteattr

import httpx
from defusedxml import ElementTree

from opencloudtouch.core.exceptions import (
    DeviceCommandRejectedError,
    DeviceConnectionError,
)
from opencloudtouch.devices.settings_models import (
    ClockFormat,
    LevelControl,
    LevelRange,
    SettingsSupport,
    SettingsValues,
)
from opencloudtouch.discovery import SOUNDTOUCH_HTTP_PORT

logger = logging.getLogger(__name__)

_XML_HEADERS = {"Content-Type": "application/xml"}
_FORMATS: dict[str, ClockFormat] = {
    "TIME_FORMAT_12HOUR_ID": "12",
    "TIME_FORMAT_24HOUR_ID": "24",
}
_FORMAT_IDS = {value: key for key, value in _FORMATS.items()}
_TONE = {"tone_bass": "bass", "treble": "treble"}
_LEVELS = {
    "center_level": "frontCenterSpeakerLevel",
    "surround_level": "rearSurroundSpeakersLevel",
}

# Endpoints asked at the same time; the speaker's embedded web server is small
MAX_PARALLEL_REQUESTS = 2
# The endpoint that decides whether the speaker answers at all
REACHABILITY_PATH = "/info"
PROBE_PATHS = (
    "/capabilities",
    "/supportedURLs",
    "/language",
    "/clockDisplay",
    "/clockTime",
    "/systemtimeout",
    "/bassCapabilities",
    "/balance",
    "/audioproducttonecontrols",
    "/audioproductlevelcontrols",
    "/audiodspcontrols",
    "/bluetoothInfo",
)
# Probe endpoint -> the entry of /supportedURLs it needs. bosesoundtouchapi checks the same
# entries before it calls these endpoints; when the speaker's list is readable and lacks the
# entry, the endpoint is not asked (models without it may hang instead of answering 404).
_LISTED_AS = {
    "/bassCapabilities": "/bass",
    "/balance": "/balance",
    "/audioproducttonecontrols": "/audioproducttonecontrols",
    "/audioproductlevelcontrols": "/audioproductlevelcontrols",
    "/audiodspcontrols": "/audiodspcontrols",
    "/bluetoothInfo": "/enterBluetoothPairing",
}


# ---------------------------------------------------------------------------
# XML parsing (pure functions; None = the answer does not carry the value)
# ---------------------------------------------------------------------------


def _root(xml: str | None) -> Element | None:
    if not xml:
        return None
    try:
        return ElementTree.fromstring(xml)
    except Exception:  # noqa: BLE001 - an unparsable answer is "no value"
        return None


def _int(text: str | None) -> int | None:
    try:
        return int((text or "").strip())
    except ValueError:
        return None


def _bool(text: str | None) -> bool | None:
    value = (text or "").strip().lower()
    if value in ("true", "1"):
        return True
    if value in ("false", "0"):
        return False
    return None


def parse_language(xml: str | None) -> int | None:
    """``<sysLanguage>2</sysLanguage>``."""
    root = _root(xml)
    return None if root is None else _int(root.text)


def parse_capability_flags(xml: str | None) -> dict[str, bool]:
    """Flags of ``/capabilities`` (``<clockDisplay>true</clockDisplay>`` …) that are present."""
    root = _root(xml)
    if root is None:
        return {}
    flags: dict[str, bool] = {}
    for name in ("clockDisplay", "disablePowerSaving"):
        value = _bool(root.findtext(name))
        if value is not None:
            flags[name] = value
    return flags


def parse_supported_urls(xml: str | None) -> set[str] | None:
    """``<supportedURLs><URL location="/info"/>…``; None if not readable."""
    root = _root(xml)
    if root is None:
        return None
    return {
        url.get("location", "").strip()
        for url in root.iter("URL")
        if url.get("location")
    }


@dataclass
class ClockDisplay:
    enabled: bool | None
    format: ClockFormat | None
    attributes: dict[str, str]


def parse_clock_display(xml: str | None) -> ClockDisplay | None:
    """``<clockDisplay><clockConfig userEnable="true" timeFormat="…"/></clockDisplay>``."""
    root = _root(xml)
    if root is None:
        return None
    config = root if root.tag == "clockConfig" else root.find("clockConfig")
    if config is None:
        return None
    return ClockDisplay(
        enabled=_bool(config.get("userEnable")),
        format=_FORMATS.get(config.get("timeFormat", "")),
        attributes=dict(config.attrib),
    )


@dataclass
class ClockTime:
    local: str | None
    utc: int | None
    attributes: dict[str, str]


def parse_clock_time(xml: str | None) -> ClockTime | None:
    """``<clockTime utcTime="…"><localTime year="…" month="…" …/></clockTime>``."""
    root = _root(xml)
    if root is None or root.tag != "clockTime":
        return None
    local = root.find("localTime")
    text = None
    if local is not None:
        parts = [
            _int(local.get(key))
            for key in ("year", "month", "dayOfMonth", "hour", "minute", "second")
        ]
        if all(part is not None for part in parts):
            year, month, day, hour, minute, second = parts
            # The speaker counts months from 0 (December = 11), like C's struct tm.
            text = f"{year:04d}-{month + 1:02d}-{day:02d}T{hour:02d}:{minute:02d}:{second:02d}"
    return ClockTime(
        local=text, utc=_int(root.get("utcTime")), attributes=dict(root.attrib)
    )


def parse_system_timeout(xml: str | None) -> bool | None:
    """``<systemtimeout><powersaving_enabled>true</powersaving_enabled></systemtimeout>``."""
    root = _root(xml)
    if root is None:
        return None
    return _bool(root.findtext("powersaving_enabled"))


def parse_bass_capabilities(xml: str | None) -> LevelRange | None:
    """``/bassCapabilities``; None when bass is not available."""
    root = _root(xml)
    if root is None or _bool(root.findtext("bassAvailable")) is not True:
        return None
    minimum, maximum = _int(root.findtext("bassMin")), _int(root.findtext("bassMax"))
    if minimum is None or maximum is None or minimum >= maximum:
        return None
    return LevelRange(
        minimum=minimum, maximum=maximum, default=_int(root.findtext("bassDefault"))
    )


def parse_bass(xml: str | None) -> int | None:
    """``<bass><targetbass>-3</targetbass><actualbass>-3</actualbass></bass>``."""
    root = _root(xml)
    if root is None:
        return None
    target = _int(root.findtext("targetbass"))
    return target if target is not None else _int(root.findtext("actualbass"))


def parse_balance(xml: str | None) -> tuple[LevelRange | None, int | None]:
    """``/balance``: range (None when not available) and the target value."""
    root = _root(xml)
    if root is None:
        return None, None
    value = _int(root.findtext("targetBalance"))
    if value is None:
        value = _int(root.findtext("actualBalance"))
    if _bool(root.findtext("balanceAvailable")) is not True:
        return None, value
    minimum, maximum = _int(root.findtext("balanceMin")), _int(
        root.findtext("balanceMax")
    )
    if minimum is None or maximum is None or minimum >= maximum:
        return None, value
    return (
        LevelRange(
            minimum=minimum,
            maximum=maximum,
            default=_int(root.findtext("balanceDefault")),
        ),
        value,
    )


def parse_control_levels(
    xml: str | None, names: dict[str, str]
) -> dict[str, tuple[LevelRange, int]]:
    """Tone/level controls: ``<bass value="0" minValue="-100" maxValue="100" step="25"/>``."""
    root = _root(xml)
    result: dict[str, tuple[LevelRange, int]] = {}
    if root is None:
        return result
    for key, tag in names.items():
        node = root.find(tag)
        if node is None:
            continue
        value, minimum, maximum = (
            _int(node.get("value")),
            _int(node.get("minValue")),
            _int(node.get("maxValue")),
        )
        if value is None or minimum is None or maximum is None or minimum >= maximum:
            continue
        step = _int(node.get("step")) or 1
        result[key] = (LevelRange(minimum=minimum, maximum=maximum, step=step), value)
    return result


@dataclass
class AudioDsp:
    mode: str | None
    modes: list[str]
    attributes: dict[str, str]


def parse_audio_dsp(xml: str | None) -> AudioDsp | None:
    """``<audiodspcontrols audiomode="AUDIO_MODE_NORMAL" supportedaudiomodes="A|B"/>``."""
    root = _root(xml)
    if root is None or root.tag != "audiodspcontrols":
        return None
    modes = [m for m in (root.get("supportedaudiomodes") or "").split("|") if m]
    return AudioDsp(
        mode=root.get("audiomode") or None, modes=modes, attributes=dict(root.attrib)
    )


def _attrs(attributes: dict[str, str]) -> str:
    return "".join(f" {key}={quoteattr(value)}" for key, value in attributes.items())


def clock_display_body(
    current: dict[str, str], enabled: bool | None, fmt: ClockFormat | None
) -> str:
    """The speaker's own clockConfig with only the changed attributes replaced."""
    attributes = dict(current)
    if enabled is not None:
        attributes["userEnable"] = "true" if enabled else "false"
    if fmt is not None:
        attributes["timeFormat"] = _FORMAT_IDS[fmt]
    return f"<clockDisplay><clockConfig{_attrs(attributes)} /></clockDisplay>"


def clock_time_body(current: dict[str, str], now: datetime) -> str:
    """``/clockTime`` with OCT's time; other attributes as the speaker reported them."""
    epoch = str(int(now.timestamp()))
    attributes = {**current, "utcTime": epoch, "utcSyncTime": epoch}
    local = {
        "year": now.year,
        "month": now.month - 1,  # 0-based on the speaker (December = 11)
        "dayOfMonth": now.day,
        "dayOfWeek": now.isoweekday() % 7,
        "hour": now.hour,
        "minute": now.minute,
        "second": now.second,
    }
    return (
        f"<clockTime{_attrs(attributes)}>"
        f"<localTime{_attrs({k: str(v) for k, v in local.items()})} /></clockTime>"
    )


# ---------------------------------------------------------------------------
# Client interface
# ---------------------------------------------------------------------------


class SpeakerSettingsClient(ABC):
    """Reads and writes the settings a speaker keeps itself."""

    @abstractmethod
    async def probe(self) -> SettingsSupport:
        """Find out once which settings the speaker supports (read-only calls)."""

    @abstractmethod
    async def read(self, support: SettingsSupport) -> SettingsValues:
        """Current values of the supported settings; unreadable ones stay None."""

    @abstractmethod
    async def set_language(self, value: int) -> None: ...

    @abstractmethod
    async def set_clock_display(
        self, enabled: bool | None, fmt: ClockFormat | None
    ) -> None: ...

    @abstractmethod
    async def set_clock_time(self, now: datetime) -> None: ...

    @abstractmethod
    async def set_auto_standby(self, enabled: bool) -> None: ...

    @abstractmethod
    async def set_level(self, control: LevelControl, value: int) -> None: ...

    @abstractmethod
    async def set_audio_mode(self, mode: str) -> None: ...

    @abstractmethod
    async def enter_bluetooth_pairing(self) -> None: ...

    @abstractmethod
    async def clear_bluetooth_paired(self) -> None: ...


class HttpSpeakerSettingsClient(SpeakerSettingsClient):
    """Talks to a real speaker on port 8090."""

    def __init__(self, ip: str, timeout: float = 4.0) -> None:
        self.ip = ip
        self.base_url = (
            f"http://{ip}:{SOUNDTOUCH_HTTP_PORT}"  # NOSONAR - speakers serve HTTP only
        )
        self.timeout = timeout

    async def _get(self, client: httpx.AsyncClient, path: str) -> str | None:
        """Body of a GET; None for an HTTP error (= not supported).

        A timeout or connection error raises DeviceConnectionError.
        """
        try:
            response = await client.get(f"{self.base_url}{path}")
        except httpx.HTTPError as exc:
            raise DeviceConnectionError(
                self.ip, f"GET {path}: {type(exc).__name__}"
            ) from exc
        if response.is_error:
            logger.debug(
                "%s answered HTTP %s on %s", path, response.status_code, self.ip
            )
            return None
        return response.text

    async def _optional(
        self,
        client: httpx.AsyncClient,
        gate: asyncio.Semaphore,
        path: str,
        failed: dict[str, str],
        dropped: set[str],
    ) -> str | None:
        """Body of an optional endpoint; a timeout or dropped connection = not supported."""
        async with gate:
            try:
                response = await client.get(f"{self.base_url}{path}")
            except httpx.HTTPError as exc:
                failed[path] = type(exc).__name__
                dropped.add(path)
                logger.info(
                    "Speaker settings: %s on %s did not answer (%s), "
                    "treated as not supported",
                    path,
                    self.ip,
                    type(exc).__name__,
                )
                return None
        if response.is_error:
            failed[path] = f"HTTP {response.status_code}"
            return None
        return response.text

    async def _gets(
        self,
        paths: list[str],
        failed: dict[str, str],
        skip: Callable[[dict[str, str | None]], dict[str, str]] | None = None,
    ) -> dict[str, str | None]:
        """Bodies of *paths* from a speaker that answers ``/info``, with one client.

        *skip* may name, from the answers to the first two paths, endpoints not to ask
        (path -> reason). Raises DeviceConnectionError only when ``/info`` does not
        answer, before or (when an endpoint failed to answer) after the other endpoints.
        """
        gate = asyncio.Semaphore(MAX_PARALLEL_REQUESTS)
        bodies: dict[str, str | None] = {}
        dropped: set[str] = set()

        async def ask(client: httpx.AsyncClient, batch: list[str]) -> None:
            answers = await asyncio.gather(
                *(self._optional(client, gate, path, failed, dropped) for path in batch)
            )
            bodies.update(zip(batch, answers, strict=True))

        async with httpx.AsyncClient(timeout=self.timeout) as client:
            await self._reachable(client)
            if skip is None:
                await ask(client, paths)
            else:
                await ask(client, paths[:2])
                skipped = skip(bodies)
                for path, reason in skipped.items():
                    failed[path], bodies[path] = reason, None
                await ask(client, [p for p in paths[2:] if p not in skipped])
            if dropped:
                # Still there? Otherwise the gaps are an offline speaker, not missing support
                await self._reachable(client)
        return bodies

    async def _reachable(self, client: httpx.AsyncClient) -> None:
        """Raise DeviceConnectionError (and log it) when ``/info`` does not answer."""
        try:
            await self._get(client, REACHABILITY_PATH)
        except DeviceConnectionError as exc:
            logger.warning(
                "Speaker settings: %s on %s did not answer (%s), speaker unreachable",
                REACHABILITY_PATH,
                self.ip,
                type(exc.__cause__).__name__,
            )
            raise

    async def _send(self, path: str, body: str | None = None) -> None:
        """POST an XML body (GET for the action endpoints); speaker errors raise."""
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                if body is None:
                    response = await client.get(f"{self.base_url}{path}")
                else:
                    response = await client.post(
                        f"{self.base_url}{path}", content=body, headers=_XML_HEADERS
                    )
        except httpx.HTTPError as exc:
            raise DeviceConnectionError(
                self.ip, f"{path}: {type(exc).__name__}"
            ) from exc
        if response.is_error:
            root = _root(response.text)
            error = None if root is None else next(root.iter("error"), None)
            value = "" if error is None else error.get("value", "")
            logger.warning(
                "%s rejected by %s: HTTP %s, error %s",
                path,
                self.ip,
                response.status_code,
                value,
            )
            raise DeviceCommandRejectedError(
                self.ip, value or str(response.status_code)
            )

    async def _read_one(self, path: str) -> str | None:
        """One endpoint before a write; a timeout or dropped connection raises."""
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            return await self._get(client, path)

    async def probe(self) -> SettingsSupport:
        failed: dict[str, str] = {}
        bodies = await self._gets(list(PROBE_PATHS), failed, _not_listed)
        support = build_support(bodies)
        logger.info(
            "Speaker settings probe on %s: supported %s; endpoints not supported: %s",
            self.ip,
            ", ".join(_supported_names(support)) or "nothing",
            "; ".join(f"{path} ({reason})" for path, reason in failed.items())
            or "none",
        )
        return support

    async def read(self, support: SettingsSupport) -> SettingsValues:
        paths = _paths_for(support)
        if not paths:
            return SettingsValues()
        return build_values(support, await self._gets(paths, {}))

    async def set_language(self, value: int) -> None:
        await self._send("/language", f"<sysLanguage>{value}</sysLanguage>")

    async def set_clock_display(
        self, enabled: bool | None, fmt: ClockFormat | None
    ) -> None:
        current = parse_clock_display(await self._read_one("/clockDisplay"))
        if current is None:
            raise DeviceCommandRejectedError(self.ip, "clockDisplay not readable")
        await self._send(
            "/clockDisplay", clock_display_body(current.attributes, enabled, fmt)
        )

    async def set_clock_time(self, now: datetime) -> None:
        current = parse_clock_time(await self._read_one("/clockTime"))
        attributes = {} if current is None else current.attributes
        await self._send("/clockTime", clock_time_body(attributes, now))

    async def set_auto_standby(self, enabled: bool) -> None:
        value = "true" if enabled else "false"
        await self._send(
            "/systemtimeout",
            f"<systemtimeout><powersaving_enabled>{value}</powersaving_enabled></systemtimeout>",
        )

    async def set_level(self, control: LevelControl, value: int) -> None:
        if control == "bass":
            await self._send("/bass", f"<bass>{value}</bass>")
        elif control == "balance":
            await self._send(
                "/balance", f"<balance><targetBalance>{value}</targetBalance></balance>"
            )
        elif control in _TONE:
            await self._set_pair("/audioproducttonecontrols", _TONE, control, value)
        else:
            await self._set_pair("/audioproductlevelcontrols", _LEVELS, control, value)

    async def _set_pair(
        self, path: str, names: dict[str, str], control: str, value: int
    ) -> None:
        """Both controls of the element go back; only *control* changes."""
        current = parse_control_levels(await self._read_one(path), names)
        values = {key: level for key, (_, level) in current.items()}
        values[control] = value
        tag = path.lstrip("/")
        inner = "".join(
            f'<{names[key]} value="{level}" />' for key, level in values.items()
        )
        await self._send(path, f"<{tag}>{inner}</{tag}>")

    async def set_audio_mode(self, mode: str) -> None:
        current = parse_audio_dsp(await self._read_one("/audiodspcontrols"))
        attributes = {"audiomode": mode}
        delay = (
            None if current is None else current.attributes.get("videosyncaudiodelay")
        )
        if delay is not None:
            attributes["videosyncaudiodelay"] = delay
        await self._send(
            "/audiodspcontrols", f"<audiodspcontrols{_attrs(attributes)} />"
        )

    async def enter_bluetooth_pairing(self) -> None:
        await self._send("/enterBluetoothPairing")

    async def clear_bluetooth_paired(self) -> None:
        await self._send("/clearBluetoothPaired")


def build_support(bodies: dict[str, str | None]) -> SettingsSupport:
    """The support of a speaker from the answers of the read-only probe."""
    flags = parse_capability_flags(bodies.get("/capabilities"))
    urls = parse_supported_urls(bodies.get("/supportedURLs"))
    clock = parse_clock_display(bodies.get("/clockDisplay"))
    clock_display = clock is not None and flags.get("clockDisplay", True)
    timeout = parse_system_timeout(bodies.get("/systemtimeout"))
    tone = parse_control_levels(bodies.get("/audioproducttonecontrols"), _TONE)
    levels = parse_control_levels(bodies.get("/audioproductlevelcontrols"), _LEVELS)
    balance, _ = parse_balance(bodies.get("/balance"))
    dsp = parse_audio_dsp(bodies.get("/audiodspcontrols"))
    bluetooth = bodies.get("/bluetoothInfo") is not None and (
        urls is None or "/enterBluetoothPairing" in urls
    )
    return SettingsSupport(
        language=parse_language(bodies.get("/language")) is not None,
        clock_display=clock_display,
        clock_time=clock_display
        and parse_clock_time(bodies.get("/clockTime")) is not None,
        auto_standby=timeout is not None and flags.get("disablePowerSaving", True),
        # A soundbar's tone controls carry its bass; one bass control, not two
        bass=(
            None
            if "tone_bass" in tone
            else parse_bass_capabilities(bodies.get("/bassCapabilities"))
        ),
        balance=balance,
        treble=tone["treble"][0] if "treble" in tone else None,
        tone_bass=tone["tone_bass"][0] if "tone_bass" in tone else None,
        center_level=levels["center_level"][0] if "center_level" in levels else None,
        surround_level=(
            levels["surround_level"][0] if "surround_level" in levels else None
        ),
        audio_modes=dsp.modes if dsp is not None and len(dsp.modes) > 1 else [],
        bluetooth=bluetooth,
    )


def _not_listed(bodies: dict[str, str | None]) -> dict[str, str]:
    """Probe endpoints a readable /supportedURLs does not list (path -> reason)."""
    urls = parse_supported_urls(bodies.get("/supportedURLs"))
    if urls is None:
        return {}
    return {
        path: f"{listed_as} not in /supportedURLs"
        for path, listed_as in _LISTED_AS.items()
        if listed_as not in urls
    }


def _supported_names(support: SettingsSupport) -> list[str]:
    """Names of the settings the speaker has, for the log."""
    return [name for name, value in support if value]


def _paths_for(support: SettingsSupport) -> list[str]:
    paths = []
    if support.language:
        paths.append("/language")
    if support.clock_display:
        paths.append("/clockDisplay")
    if support.clock_time:
        paths.append("/clockTime")
    if support.auto_standby:
        paths.append("/systemtimeout")
    if support.bass:
        paths.append("/bass")
    if support.balance:
        paths.append("/balance")
    if support.treble or support.tone_bass:
        paths.append("/audioproducttonecontrols")
    if support.center_level or support.surround_level:
        paths.append("/audioproductlevelcontrols")
    if support.audio_modes:
        paths.append("/audiodspcontrols")
    return paths


def build_values(
    support: SettingsSupport, bodies: dict[str, str | None]
) -> SettingsValues:
    """Values of the supported settings from the speaker's answers."""
    values = SettingsValues()
    if support.language:
        values.language = parse_language(bodies.get("/language"))
    if support.clock_display:
        clock = parse_clock_display(bodies.get("/clockDisplay"))
        if clock is not None:
            values.clock_display, values.clock_format = clock.enabled, clock.format
    if support.clock_time:
        time = parse_clock_time(bodies.get("/clockTime"))
        values.clock_time = None if time is None else time.local
    if support.auto_standby:
        values.auto_standby = parse_system_timeout(bodies.get("/systemtimeout"))
    if support.bass:
        values.bass = parse_bass(bodies.get("/bass"))
    if support.balance:
        values.balance = parse_balance(bodies.get("/balance"))[1]
    tone = parse_control_levels(bodies.get("/audioproducttonecontrols"), _TONE)
    if support.treble and "treble" in tone:
        values.treble = tone["treble"][1]
    if support.tone_bass and "tone_bass" in tone:
        values.tone_bass = tone["tone_bass"][1]
    levels = parse_control_levels(bodies.get("/audioproductlevelcontrols"), _LEVELS)
    if support.center_level and "center_level" in levels:
        values.center_level = levels["center_level"][1]
    if support.surround_level and "surround_level" in levels:
        values.surround_level = levels["surround_level"][1]
    if support.audio_modes:
        dsp = parse_audio_dsp(bodies.get("/audiodspcontrols"))
        values.audio_mode = None if dsp is None else dsp.mode
    return values


# ---------------------------------------------------------------------------
# Mock mode (OCT_MOCK_MODE=true): in-memory speakers, support by model
# ---------------------------------------------------------------------------


def _mock_support(model: str) -> SettingsSupport:
    soundbar = "300" in model
    display = any(name in model for name in ("20", "30", "Wave")) and not soundbar
    return SettingsSupport(
        language=True,
        clock_display=display,
        clock_time=display,
        auto_standby=True,
        bass=None if soundbar else LevelRange(minimum=-9, maximum=0, default=0),
        balance=(
            LevelRange(minimum=-7, maximum=7, default=0) if "10" not in model else None
        ),
        treble=LevelRange(minimum=-100, maximum=100, step=25) if soundbar else None,
        tone_bass=LevelRange(minimum=-100, maximum=100, step=25) if soundbar else None,
        center_level=(
            LevelRange(minimum=-100, maximum=100, step=25) if soundbar else None
        ),
        surround_level=(
            LevelRange(minimum=-100, maximum=100, step=25) if soundbar else None
        ),
        audio_modes=["AUDIO_MODE_NORMAL", "AUDIO_MODE_DIALOG"] if soundbar else [],
        bluetooth=True,
    )


class MockSpeakerSettingsClient(SpeakerSettingsClient):
    """In-memory settings per speaker IP; the support follows the model name."""

    _state: ClassVar[dict[str, dict[str, Any]]] = {}

    def __init__(self, ip: str, model: str) -> None:
        self.ip = ip
        self.support = _mock_support(model)
        self.values = self._state.setdefault(
            ip,
            {
                "language": 2,
                "clock_display": True,
                "clock_format": "24",
                "auto_standby": True,
                "bass": 0,
                "balance": 0,
                "treble": 0,
                "tone_bass": 0,
                "center_level": 0,
                "surround_level": 0,
                "audio_mode": "AUDIO_MODE_NORMAL",
                "clock_offset": 0,
            },
        )

    async def probe(self) -> SettingsSupport:
        return self.support

    async def read(self, support: SettingsSupport) -> SettingsValues:
        v = self.values
        now = datetime.now().astimezone()
        return SettingsValues(
            language=v["language"] if support.language else None,
            clock_display=v["clock_display"] if support.clock_display else None,
            clock_format=v["clock_format"] if support.clock_display else None,
            clock_time=(
                datetime.fromtimestamp(now.timestamp() + v["clock_offset"])
                .replace(microsecond=0)
                .isoformat()
                if support.clock_time
                else None
            ),
            auto_standby=v["auto_standby"] if support.auto_standby else None,
            **{
                control: v[control] if support.level(control) else None
                for control in (
                    "bass",
                    "balance",
                    "treble",
                    "tone_bass",
                    "center_level",
                    "surround_level",
                )
            },
            audio_mode=v["audio_mode"] if support.audio_modes else None,
        )

    async def set_language(self, value: int) -> None:
        self.values["language"] = value

    async def set_clock_display(
        self, enabled: bool | None, fmt: ClockFormat | None
    ) -> None:
        if enabled is not None:
            self.values["clock_display"] = enabled
        if fmt is not None:
            self.values["clock_format"] = fmt

    async def set_clock_time(self, now: datetime) -> None:
        # The mock clock runs on from the time that was set (sync: about 0 s offset)
        self.values["clock_offset"] = now.timestamp() - time.time()

    async def set_auto_standby(self, enabled: bool) -> None:
        self.values["auto_standby"] = enabled

    async def set_level(self, control: LevelControl, value: int) -> None:
        self.values[control] = value

    async def set_audio_mode(self, mode: str) -> None:
        self.values["audio_mode"] = mode

    async def enter_bluetooth_pairing(self) -> None:
        return None

    async def clear_bluetooth_paired(self) -> None:
        return None


def get_settings_client(ip: str, model: str = "") -> SpeakerSettingsClient:
    """Mock or real client, like ``devices.adapter.get_device_client``."""
    if os.getenv("OCT_MOCK_MODE", "false").lower() == "true":
        return MockSpeakerSettingsClient(ip, model)
    return HttpSpeakerSettingsClient(ip)
