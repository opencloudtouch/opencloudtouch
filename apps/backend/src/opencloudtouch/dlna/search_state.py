"""Library search on/off per media server: stored facts and the state shown to the user."""

from dataclasses import dataclass
from typing import Literal

ProbeResult = Literal["passed", "slow", "error", "unsupported"]
UserChoice = Literal["on", "off"]
SearchState = Literal[
    "ok",
    "autoSlow",
    "autoError",
    "userOff",
    "userOnFailed",
    "untested",
    "unsupported",
    "runtime",
]


@dataclass(frozen=True)
class ProbeRecord:
    """Stored result of the last staggered probe (title, album, artist)."""

    fields: list[str]
    result: ProbeResult
    error_code: str | None
    probed_at: str


@dataclass(frozen=True)
class SearchSetting:
    """The user's choice and the last failure of a search in use."""

    user_choice: UserChoice | None = None
    runtime_failed_at: str | None = None


_AUTO_OFF: dict[str, SearchState] = {"slow": "autoSlow", "error": "autoError"}


def derive_state(
    record: ProbeRecord | None, setting: SearchSetting
) -> tuple[SearchState, bool]:
    """The state for the UI and whether the library search is offered."""
    if record is not None and record.result == "unsupported":
        return "unsupported", False
    if setting.user_choice == "off":
        return "userOff", False
    failed = record is not None and record.result in _AUTO_OFF
    if setting.user_choice == "on":
        if failed:
            return "userOnFailed", True
        return ("ok" if record else "untested"), True
    if setting.runtime_failed_at and (
        record is None or setting.runtime_failed_at > record.probed_at
    ):
        return "runtime", False
    if record is None:
        return "untested", True
    if failed:
        return _AUTO_OFF[record.result], False
    return "ok", True


@dataclass(frozen=True)
class ProbeStep:
    """One field query of a probe: how it ended and how long it took."""

    field: str
    result: Literal["passed", "slow", "error"]
    seconds: float


@dataclass(frozen=True)
class SearchStatus:
    """What the UI shows for one server."""

    server_id: str
    state: SearchState
    enabled: bool
    user_choice: UserChoice | None
    probed_at: str | None
    error_code: str | None
    failed_at: str | None


RetestOutcome = Literal["switched_on", "kept", "failed", "unchanged"]


@dataclass(frozen=True)
class RetestResult:
    """switched_on: OCT had switched it off and the test passed; kept: a user choice
    stays; failed: no user choice and the test failed; unchanged: on before and after.
    """

    steps: list[ProbeStep]
    outcome: RetestOutcome
    status: SearchStatus
