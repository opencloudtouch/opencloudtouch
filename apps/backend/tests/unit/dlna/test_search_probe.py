"""Tests for the one-time staggered search probe per media server (spec B2a)."""

import asyncio
from unittest.mock import AsyncMock

import pytest

from opencloudtouch.dlna.client import (
    DlnaBrowseError,
    DlnaClient,
    DlnaSearchUnsupportedError,
)
from opencloudtouch.dlna.mock import (
    MOCK_NO_SEARCH_SERVER,
    MOCK_SERVER,
    MOCK_TITLE_ONLY_SERVER,
)
from opencloudtouch.dlna.models import BrowsePage, DlnaItem, DlnaServer
from opencloudtouch.dlna.repository import DlnaSearchProbeRepository
from opencloudtouch.dlna.service import DlnaService

SERVER = DlnaServer("s1", "N", "http://192.0.2.1/d", "http://192.0.2.1/c")
ALL_CAPS = ["upnp:class", "dc:title", "upnp:artist", "upnp:album"]


@pytest.fixture
async def repo(tmp_path):
    repo = DlnaSearchProbeRepository(tmp_path / "oct.db")
    await repo.initialize()
    yield repo
    await repo.close()


def _service(repo, caps=ALL_CAPS, failing=(), server=SERVER, client=None):
    """Service whose search fails (timeout-like) for the given fields."""
    if client is None:
        client = AsyncMock()
        client.get_search_capabilities.return_value = caps

        async def search(server, container_id, criteria, start, count):
            if criteria.split(" ", 1)[0] in failing:
                raise TimeoutError
            hit = DlnaItem(
                "t1", "a", "Song", False, media_class="object.item.audioItem"
            )
            return BrowsePage([hit], 1, 1)

        client.search.side_effect = search
    service = DlnaService(discovery=AsyncMock(), client=client, probe_repo=repo)
    service._servers[server.id] = server
    service._last_seen[server.id] = 0
    service._cache_expires_at = 1e12
    return service, client


def _queries(client):
    return [(c.args[2], c.args[4]) for c in client.search.await_args_list]


@pytest.mark.asyncio
async def test_probe_runs_title_album_artist_in_order_with_term_e(repo):
    service, client = _service(repo)
    await service.probe_search(SERVER)
    assert _queries(client) == [
        ('dc:title contains "e"', 1),
        ('upnp:album contains "e"', 1),
        ('upnp:artist contains "e"', 1),
    ]
    assert await repo.get("s1") == ["dc:title", "upnp:album", "upnp:artist"]


@pytest.mark.asyncio
async def test_title_timeout_stops_the_probe_and_search_is_unsupported(repo):
    service, client = _service(repo, failing=("dc:title",))
    with pytest.raises(DlnaSearchUnsupportedError):
        await service.search_page("s1", "abba")
    assert _queries(client) == [('dc:title contains "e"', 1)]
    assert await repo.get("s1") == []


@pytest.mark.asyncio
async def test_album_failure_skips_artist_and_fan_out_uses_title_only(repo):
    service, client = _service(repo, failing=("upnp:album",))
    page = await service.search_page("s1", "abba")
    probe, fan_out = _queries(client)[:2], _queries(client)[2:]
    assert [q for q, _ in probe] == ['dc:title contains "e"', 'upnp:album contains "e"']
    assert [q for q, _ in fan_out] == ['dc:title contains "abba"']
    assert page.partial is False


@pytest.mark.asyncio
async def test_unlisted_field_is_skipped_not_failed(repo):
    service, client = _service(repo, caps=["dc:title", "upnp:artist"])
    await service.probe_search(SERVER)
    assert [q for q, _ in _queries(client)] == [
        'dc:title contains "e"',
        'upnp:artist contains "e"',
    ]


@pytest.mark.asyncio
async def test_fan_out_uses_only_stored_fields(repo):
    await repo.save("s1", ["dc:title", "upnp:album"])
    service, client = _service(repo)
    await service.search_page("s1", "abba")
    assert sorted(q for q, _ in _queries(client)) == [
        'dc:title contains "abba"',
        'upnp:album contains "abba"',
    ]


@pytest.mark.asyncio
async def test_lazy_probe_runs_once_even_for_concurrent_first_searches(repo):
    service, client = _service(repo)
    await asyncio.gather(
        service.search_page("s1", "abba"), service.search_page("s1", "abba")
    )
    await service.search_page("s1", "abba")
    probes = [q for q, _ in _queries(client) if q.endswith('"e"')]
    assert len(probes) == 3


@pytest.mark.asyncio
async def test_probe_in_background_replaces_the_stored_result(repo):
    await repo.save("s1", [])
    service, _ = _service(repo)
    service.probe_in_background(SERVER)
    await asyncio.gather(*service._probe_tasks)
    assert await repo.get("s1") == ["dc:title", "upnp:album", "upnp:artist"]


@pytest.mark.asyncio
async def test_failing_background_probe_keeps_the_stored_result(repo):
    await repo.save("s1", ["dc:title"])
    service, client = _service(repo)
    client.get_search_capabilities.side_effect = DlnaBrowseError("down")
    service.probe_in_background(SERVER)
    await asyncio.gather(*service._probe_tasks)
    assert await repo.get("s1") == ["dc:title"]


@pytest.mark.asyncio
async def test_upnp_search_error_on_title_is_stored_as_no_search(repo):
    service, client = _service(repo)
    client.search.side_effect = DlnaBrowseError("Cannot process", error_code="720")
    with pytest.raises(DlnaSearchUnsupportedError):
        await service.search_page("s1", "abba")
    assert await repo.get("s1") == []
    assert (await service.search_status("s1")).enabled is False


@pytest.mark.asyncio
async def test_unreachable_server_stores_nothing_and_probes_again(repo):
    service, client = _service(repo)
    client.search.side_effect = DlnaBrowseError("Could not contact DLNA server: N")
    with pytest.raises(DlnaBrowseError):
        await service.search_page("s1", "abba")
    assert await repo.get("s1") is None
    assert (await service.search_status("s1")).state == "untested"
    service.probe_in_background(SERVER)
    await asyncio.gather(*service._probe_tasks)
    assert await repo.get("s1") is None
    client.search.side_effect = None
    client.search.return_value = BrowsePage([], 0, 0)
    await service.search_page("s1", "abba")
    assert await repo.get("s1") == ["dc:title", "upnp:album", "upnp:artist"]
    assert (await service.search_status("s1")).state == "ok"


@pytest.mark.asyncio
async def test_a_running_probe_does_not_delay_another_servers_first_search(repo):
    other = DlnaServer("s2", "M", "http://192.0.2.2/d", "http://192.0.2.2/c")
    service, client = _service(repo)
    service._servers[other.id] = other
    release = asyncio.Event()

    async def search(server, container_id, criteria, start, count):
        if server.id == "s1":
            await release.wait()
        return BrowsePage([], 0, 0)

    client.search.side_effect = search
    slow = asyncio.create_task(service.search_page("s1", "abba"))
    await asyncio.sleep(0)
    await asyncio.wait_for(service.search_page("s2", "abba"), 1)
    assert not slow.done()
    release.set()
    await slow


@pytest.mark.asyncio
async def test_repository_round_trip_and_migration(tmp_path, repo):
    assert await repo.get("s1") is None
    await repo.save("s1", ["dc:title", "upnp:artist"])
    await repo.save("s1", ["dc:title"])
    await repo.save("s2", [])
    assert await repo.get("s1") == ["dc:title"]
    assert await repo.get("s2") == []
    cursor = await repo._conn.execute(
        "SELECT probed_at FROM dlna_search_probes WHERE server_id = 's1'"
    )
    assert (await cursor.fetchone())[0]
    cursor = await repo._conn.execute(
        "SELECT version FROM schema_versions WHERE version = 800"
    )
    assert await cursor.fetchone() is not None
    # Re-initializing an existing database keeps the stored probes.
    again = DlnaSearchProbeRepository(tmp_path / "oct.db")
    await again.initialize()
    assert await again.get("s1") == ["dc:title"]
    await again.close()


@pytest.mark.asyncio
async def test_mock_servers_probe_through_the_real_client(repo):
    expected = {
        MOCK_SERVER: ["dc:title", "upnp:artist"],
        MOCK_NO_SEARCH_SERVER: [],
        MOCK_TITLE_ONLY_SERVER: ["dc:title"],
    }
    for server, fields in expected.items():
        service, _ = _service(repo, server=server, client=DlnaClient())
        await service.probe_search(server)
        assert await repo.get(server.id) == fields
    service, _ = _service(repo, server=MOCK_TITLE_ONLY_SERVER, client=DlnaClient())
    page = await service.search_page(MOCK_TITLE_ONLY_SERVER.id, "single")
    assert [i.id for i in page.items] == ["single"]
    assert page.partial is False
