"""Library search on/off per media server: states, user choice and re-test (design round 3)."""

from unittest.mock import AsyncMock

import pytest

from opencloudtouch.dlna.client import DlnaBrowseError, DlnaSearchUnsupportedError
from opencloudtouch.dlna.models import BrowsePage, DlnaItem, DlnaServer
from opencloudtouch.dlna.repository import DlnaSearchProbeRepository
from opencloudtouch.dlna.search_state import ProbeRecord, SearchSetting, derive_state
from opencloudtouch.dlna.service import DlnaService

SERVER = DlnaServer("s1", "N", "http://192.0.2.1/d", "http://192.0.2.1/c")
ALL_CAPS = ["upnp:class", "dc:title", "upnp:artist", "upnp:album"]
T0, T1 = "2026-11-30T10:00:00+00:00", "2026-11-30T11:00:00+00:00"


def _rec(result, code=None, at=T0):
    fields = ["dc:title"] if result == "passed" else []
    return ProbeRecord(fields=fields, result=result, error_code=code, probed_at=at)


@pytest.mark.parametrize(
    ("record", "setting", "state", "on"),
    [
        (None, SearchSetting(), "untested", True),
        (_rec("passed"), SearchSetting(), "ok", True),
        (_rec("slow"), SearchSetting(), "autoSlow", False),
        (_rec("error", "720"), SearchSetting(), "autoError", False),
        (_rec("unsupported"), SearchSetting(), "unsupported", False),
        (_rec("passed"), SearchSetting(user_choice="off"), "userOff", False),
        (_rec("slow"), SearchSetting(user_choice="on"), "userOnFailed", True),
        (_rec("error", "720"), SearchSetting(user_choice="on"), "userOnFailed", True),
        (_rec("passed"), SearchSetting(user_choice="on"), "ok", True),
        (None, SearchSetting(user_choice="on"), "untested", True),
        (_rec("passed", at=T0), SearchSetting(runtime_failed_at=T1), "runtime", False),
        # a probe after the runtime failure wins
        (_rec("passed", at=T1), SearchSetting(runtime_failed_at=T0), "ok", True),
        # a user who switched it on keeps it on after a runtime failure
        (_rec("passed"), SearchSetting("on", T1), "ok", True),
        # a server without search cannot be switched on
        (_rec("unsupported"), SearchSetting(user_choice="on"), "unsupported", False),
    ],
)
def test_derive_state(record, setting, state, on):
    assert derive_state(record, setting) == (state, on)


@pytest.fixture
async def repo(tmp_path):
    repo = DlnaSearchProbeRepository(tmp_path / "oct.db")
    await repo.initialize()
    yield repo
    await repo.close()


def _service(repo, failing=(), error_code=None, caps=ALL_CAPS):
    client = AsyncMock()
    client.get_search_capabilities.return_value = caps

    async def search(server, container_id, criteria, start, count):
        if criteria.split(" ", 1)[0] in failing:
            if error_code is not None:
                raise DlnaBrowseError("upnp error", error_code=error_code)
            raise TimeoutError
        hit = DlnaItem("t1", "a", "Song", False, media_class="object.item.audioItem")
        return BrowsePage([hit], 1, 1)

    client.search.side_effect = search
    service = DlnaService(discovery=AsyncMock(), client=client, probe_repo=repo)
    service._servers[SERVER.id] = SERVER
    service._last_seen[SERVER.id] = 0
    service._cache_expires_at = 1e12
    return service, client


@pytest.mark.asyncio
async def test_status_of_an_unprobed_server_is_untested(repo):
    service, _ = _service(repo)
    status = await service.search_status(SERVER.id)
    assert (status.state, status.enabled, status.probed_at) == ("untested", True, None)


@pytest.mark.asyncio
async def test_probe_stores_slow_error_and_unsupported(repo):
    service, _ = _service(repo, failing={"dc:title"})
    await service.probe_search(SERVER)
    assert (await service.search_status(SERVER.id)).state == "autoSlow"

    service, _ = _service(repo, failing={"dc:title"}, error_code="720")
    await service.probe_search(SERVER)
    status = await service.search_status(SERVER.id)
    assert (status.state, status.error_code) == ("autoError", "720")

    service, _ = _service(repo, caps=["upnp:class"])
    await service.probe_search(SERVER)
    assert (await service.search_status(SERVER.id)).state == "unsupported"


@pytest.mark.asyncio
async def test_user_off_blocks_the_search_and_user_on_overrides_a_failed_probe(repo):
    service, client = _service(repo, failing={"upnp:album"})
    await service.probe_search(SERVER)
    await service.set_search_choice(SERVER.id, enabled=False)
    with pytest.raises(DlnaSearchUnsupportedError):
        await service.search_page(SERVER.id, "abba")

    service, client = _service(repo, failing={"dc:title"})
    await service.probe_search(SERVER)  # auto off
    await service.set_search_choice(SERVER.id, enabled=True)
    assert (await service.search_status(SERVER.id)).state == "userOnFailed"
    client.search.reset_mock(side_effect=False)
    client.search.side_effect = None
    client.search.return_value = BrowsePage([], 0, 0)
    await service.search_page(SERVER.id, "abba")  # searches all listed fields
    assert client.search.await_count == 3


@pytest.mark.asyncio
async def test_retest_switches_on_only_what_oct_switched_off(repo):
    service, _ = _service(repo, failing={"dc:title"})
    await service.probe_search(SERVER)  # auto off (slow)
    service, _ = _service(repo)
    result = await service.retest_search(SERVER)
    assert result.outcome == "switched_on"
    assert [s.field for s in result.steps] == ["dc:title", "upnp:album", "upnp:artist"]
    assert all(s.result == "passed" for s in result.steps)
    assert (result.status.state, result.status.enabled) == ("ok", True)


@pytest.mark.asyncio
async def test_retest_keeps_a_user_choice(repo):
    service, _ = _service(repo)
    await service.set_search_choice(SERVER.id, enabled=False)
    result = await service.retest_search(SERVER)
    assert (result.outcome, result.status.state) == ("kept", "userOff")

    service, _ = _service(repo, failing={"dc:title"})
    await service.set_search_choice(SERVER.id, enabled=True)
    result = await service.retest_search(SERVER)
    assert result.outcome == "kept"
    assert (result.status.state, result.status.enabled) == ("userOnFailed", True)
    assert [s.result for s in result.steps] == ["slow"]


@pytest.mark.asyncio
async def test_retest_of_a_working_server_is_unchanged_and_a_failure_switches_off(repo):
    service, _ = _service(repo)
    assert (await service.retest_search(SERVER)).outcome == "unchanged"
    service, _ = _service(repo, failing={"dc:title"})
    result = await service.retest_search(SERVER)
    assert (result.outcome, result.status.state) == ("failed", "autoSlow")


@pytest.mark.asyncio
async def test_a_search_failing_on_every_field_stores_the_runtime_reason(repo):
    service, _ = _service(repo)
    await service.probe_search(SERVER)
    service, _ = _service(repo, failing={"dc:title", "upnp:artist", "upnp:album"})
    with pytest.raises(DlnaBrowseError):
        await service.search_page(SERVER.id, "abba")
    status = await service.search_status(SERVER.id)
    assert (status.state, status.enabled) == ("runtime", False)
    assert status.failed_at is not None
    with pytest.raises(DlnaSearchUnsupportedError):
        await service.search_page(SERVER.id, "abba")
    # a passed re-test clears it and switches the search on again
    service, _ = _service(repo)
    assert (await service.retest_search(SERVER)).outcome == "switched_on"


async def test_a_server_is_visible_until_the_user_hides_it(repo):
    assert await repo.is_hidden("s1") is False
    await repo.set_hidden("s1", True)
    assert await repo.is_hidden("s1") is True
    assert await repo.is_hidden("s2") is False
    await repo.set_hidden("s1", False)
    assert await repo.is_hidden("s1") is False


async def test_hiding_keeps_the_search_choice_and_the_other_way_round(repo):
    await repo.set_user_choice("s1", "off")
    await repo.set_hidden("s1", True)
    await repo.set_user_choice("s1", "on")
    assert (await repo.get_setting("s1")).user_choice == "on"
    assert await repo.is_hidden("s1") is True


async def test_the_service_hides_and_shows_a_server(repo):
    service, _ = _service(repo)
    await service.set_hidden("s1", hidden=True)
    assert await service.is_hidden("s1") is True
    await service.set_hidden("s1", hidden=False)
    assert await service.is_hidden("s1") is False
