"""Keeps a restore and the other operations that change a speaker apart (UA-039).

A restore writes for minutes and has the speaker to itself (``exclusive``). Every other
operation that writes to the speaker's file system, stores or removes its presets, changes its
account or restarts it shares the speaker with its like (``shared``). What does not fit is refused
at once with a coded 409; nothing waits or is queued.

A restart outlasts the request that sends it: ``Hold.restarting`` keeps restores away from the
speaker for a while longer. The other changes stay possible, the setup goes on after its restart.

The lock is taken where a request enters: in the route, or in the service for the two restores.
Steps that a restore runs itself (USB snapshot, final restart) call the services directly, so
they need no lock of their own. New code that changes a speaker, a background job for example,
has to take it too.
"""

import ipaddress
import logging
import re
import time
from collections.abc import AsyncIterator, Callable, Sequence
from contextlib import asynccontextmanager
from typing import Any, NoReturn, Protocol

from opencloudtouch.core.error_codes import (
    RESTORE_ALREADY_RUNNING,
    SPEAKER_CHANGE_RUNNING,
)
from opencloudtouch.core.exceptions import raise_coded

logger = logging.getLogger(__name__)

# How long a restore is refused after a restart command. The speaker still answers for some
# seconds after it, so a restore could start and break off in the middle; it is back after one
# to two minutes, in one hardware run after 129 s, so there is a margin. A fixed time, because OCT cannot rely on seeing the speaker go and come back.
RESTART_GRACE_SECONDS = 180.0

# OpenAPI answers of the routes that take the lock
SHARED_RESPONSES: dict[int | str, dict[str, Any]] = {
    409: {
        "description": "A restore of this speaker is running (restore_already_running); "
        "nothing was changed or started",
    },
}
EXCLUSIVE_RESPONSES: dict[int | str, dict[str, Any]] = {
    409: {
        "description": "A restore of this speaker (restore_already_running) or another change "
        "or a restart of it (speaker_change_running) is running; nothing was changed or started",
    },
}


class SpeakerList(Protocol):
    """The known speakers, each with ``device_id`` and ``ip`` (the device repository)."""

    async def get_all(self) -> Sequence[Any]: ...


def _keys(device_id: str | None, device_ip: str | None) -> set[str]:
    """What identifies a speaker: its id in any spelling and its address, as far as known."""
    keys = set()
    if plain_id := re.sub(r"[^0-9A-Za-z]", "", device_id or "").upper():
        keys.add(f"id:{plain_id}")
    if plain_ip := (device_ip or "").strip().lower():
        try:
            address = ipaddress.ip_address(plain_ip)
            plain_ip = str(getattr(address, "ipv4_mapped", None) or address)
        except ValueError:
            pass  # a host name
        keys.add(f"ip:{plain_ip}")
    return keys


class Hold:
    """A held speaker, handed to the operation that works on it."""

    def __init__(self, lock: "SpeakerLock", keys: set[str]) -> None:
        self._lock = lock
        self._keys = keys

    def restarting(self) -> None:
        """The restart command was sent: refuse restores for ``RESTART_GRACE_SECONDS``.

        Called while the speaker is still held, so there is no gap in between.
        """
        self._lock._add_restart(self._keys)


class SpeakerLock:
    """Which speakers are being changed. In memory is enough: OCT is one process."""

    def __init__(
        self,
        speakers: SpeakerList | None = None,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._speakers = speakers
        self._clock = clock
        # Speakers that were told to restart, each with the time when a restore may start again
        self._restarts: list[tuple[set[str], float]] = []
        self._restores: list[set[str]] = []
        self._changes: list[set[str]] = []

    @asynccontextmanager
    async def exclusive(
        self, *, device_id: str | None = None, device_ip: str | None = None
    ) -> AsyncIterator[Hold]:
        """Hold the speaker for a restore.

        Raises:
            CodedApiError: 409 ``restore_already_running`` or ``speaker_change_running``
        """
        keys = await self._identify(device_id, device_ip)
        # no await from here to the entry, so requests cannot slip in between
        if self._held(self._restores, keys):
            _refuse_during_restore()
        if self._held([*self._changes, *self._restarting()], keys):
            raise_coded(
                409,
                SPEAKER_CHANGE_RUNNING,
                "Another change or a restart of this speaker is running; "
                "the restore was not started",
            )
        self._restores.append(keys)
        try:
            yield Hold(self, keys)
        finally:
            self._restores.remove(keys)

    @asynccontextmanager
    async def shared(
        self, *, device_id: str | None = None, device_ip: str | None = None
    ) -> AsyncIterator[Hold]:
        """Hold the speaker for any other change or restart.

        Raises:
            CodedApiError: 409 ``restore_already_running``
        """
        keys = await self._identify(device_id, device_ip)
        if self._held(self._restores, keys):  # no await from here to the entry
            _refuse_during_restore()
        self._changes.append(keys)
        try:
            yield Hold(self, keys)
        finally:
            self._changes.remove(keys)

    def _add_restart(self, keys: set[str]) -> None:
        self._restarts.append((keys, self._clock() + RESTART_GRACE_SECONDS))

    def _restarting(self) -> list[set[str]]:
        """Speakers in their grace period; the expired ones are forgotten."""
        now = self._clock()
        self._restarts = [r for r in self._restarts if r[1] > now]
        return [keys for keys, _ in self._restarts]

    @staticmethod
    def _held(holders: list[set[str]], keys: set[str]) -> bool:
        return any(keys & held for held in holders)

    async def _identify(self, device_id: str | None, device_ip: str | None) -> set[str]:
        """Keys of the speaker; a missing id or address is looked up in the known speakers."""
        keys = _keys(device_id, device_ip)
        if self._speakers is None or len(keys) != 1:
            return keys
        try:
            known = [_keys(s.device_id, s.ip) for s in await self._speakers.get_all()]
        except Exception:  # never stops an operation: what is known is still compared
            logger.warning("Speaker lock: device list not readable", exc_info=True)
            return keys
        return keys.union(*(speaker for speaker in known if speaker & keys))


def _refuse_during_restore() -> NoReturn:
    raise_coded(
        409,
        RESTORE_ALREADY_RUNNING,
        "A restore of this speaker is running; nothing was changed or started",
    )
