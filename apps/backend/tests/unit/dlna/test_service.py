"""Tests for the DLNA application service."""

import asyncio
from unittest.mock import AsyncMock

import pytest

from opencloudtouch.dlna.models import BrowsePage, DlnaItem, DlnaServer
from opencloudtouch.dlna.service import DlnaService


@pytest.mark.asyncio
async def test_get_servers():
    server = DlnaServer(
        id="server-1",
        name="Test Server",
        location="http://192.0.2.10/device.xml",
        control_url="http://192.0.2.10/content/control",
    )

    discovery = AsyncMock()
    discovery.discover.return_value = [server]

    service = DlnaService(discovery=discovery)

    result = await service.get_servers()

    assert result == [server]


@pytest.mark.asyncio
async def test_known_servers_returns_cache_without_discovery():
    server = DlnaServer(
        id="server-1",
        name="Test Server",
        location="http://192.0.2.10/device.xml",
        control_url="http://192.0.2.10/content/control",
    )
    discovery = AsyncMock()
    discovery.discover.return_value = [server]
    service = DlnaService(discovery=discovery)

    assert service.known_servers() == []
    await service.get_servers()

    assert service.known_servers() == [server]
    discovery.discover.assert_awaited_once()


@pytest.mark.asyncio
async def test_browse_server():
    server = DlnaServer(
        id="server-1",
        name="Test Server",
        location="http://192.0.2.10/device.xml",
        control_url="http://192.0.2.10/content/control",
    )
    item = DlnaItem(
        id="track-1",
        parent_id="0",
        title="Track",
        is_container=False,
        media_class="object.item.audioItem",
    )

    discovery = AsyncMock()
    discovery.discover.return_value = [server]

    client = AsyncMock()
    client.browse.return_value = BrowsePage([item], 1, 1)

    service = DlnaService(
        discovery=discovery,
        client=client,
    )

    result = await service.browse_page("server-1", "0")

    assert result.items == [item]
    client.browse.assert_awaited_once_with(server, "0", 0, 50)


@pytest.mark.asyncio
async def test_browse_unknown_server():
    discovery = AsyncMock()
    discovery.discover.return_value = []

    service = DlnaService(discovery=discovery)

    with pytest.raises(LookupError):
        await service.browse_page("missing-server")


@pytest.mark.asyncio
async def test_browse_reuses_discovered_server_without_new_ssdp():
    server = DlnaServer(
        id="server-1",
        name="NAS",
        location="http://192.0.2.10/device.xml",
        control_url="http://192.0.2.10/control",
    )
    discovery = AsyncMock()
    discovery.discover.return_value = [server]
    client = AsyncMock()
    client.browse.return_value = BrowsePage([], 0, 0)
    service = DlnaService(discovery=discovery, client=client)

    assert await service.get_servers() == [server]
    await service.browse_page(server.id, "folder-a")
    await service.browse_page(server.id, "folder-b")
    discovery.discover.assert_awaited_once()
    assert client.browse.await_count == 2


def _server() -> DlnaServer:
    return DlnaServer(
        id="server-1",
        name="NAS",
        location="http://192.0.2.10/device.xml",
        control_url="http://192.0.2.10/control",
    )


@pytest.mark.asyncio
async def test_expired_cache_refreshes_in_the_background():
    server = _server()
    clock = [100.0]
    discovery = AsyncMock()
    discovery.discover.return_value = [server]
    service = DlnaService(
        discovery=discovery, client=AsyncMock(), cache_ttl=30.0, clock=lambda: clock[0]
    )

    await service.get_servers()
    clock[0] = 129.0
    await service.browse_page(server.id)
    assert service._refresh_task is None
    clock[0] = 131.0
    await service.browse_page(server.id)
    await service._refresh_task
    assert discovery.discover.await_count == 2


@pytest.mark.asyncio
async def test_failed_background_refresh_keeps_the_cached_server(caplog):
    server = _server()
    clock = [100.0]
    discovery = AsyncMock()
    discovery.discover.side_effect = [[server], OSError("ssdp")]
    service = DlnaService(
        discovery=discovery, client=AsyncMock(), cache_ttl=30.0, clock=lambda: clock[0]
    )
    await service.get_servers()
    clock[0] = 131.0

    assert await service.resolve(server.id) == server
    await service._refresh_task

    assert "Background DLNA discovery failed: OSError" in caplog.text
    assert await service.resolve(server.id) == server


@pytest.mark.asyncio
async def test_missing_server_triggers_refresh_and_404():
    server = DlnaServer(
        id="server-1",
        name="NAS",
        location="http://192.0.2.10/device.xml",
        control_url="http://192.0.2.10/control",
    )
    discovery = AsyncMock()
    discovery.discover.side_effect = [[server], []]
    service = DlnaService(discovery=discovery, client=AsyncMock())
    await service.get_servers()

    with pytest.raises(LookupError, match="missing"):
        await service.browse_page("missing")
    assert discovery.discover.await_count == 2


@pytest.mark.asyncio
async def test_expired_known_server_never_waits_for_discovery():
    """Stale-while-revalidate: browses return during a slow SSDP, one refresh runs."""
    server = _server()
    clock = [100.0]
    discovery = AsyncMock()
    discovery.discover.return_value = [server]
    client = AsyncMock()
    client.browse.return_value = BrowsePage([], 0, 0)
    service = DlnaService(
        discovery=discovery, client=client, cache_ttl=30.0, clock=lambda: clock[0]
    )

    await service.get_servers()
    clock[0] = 131.0
    release = asyncio.Event()

    async def slow_discovery():
        await release.wait()
        return [server]

    discovery.discover.side_effect = slow_discovery
    await asyncio.wait_for(
        asyncio.gather(*(service.browse_page(server.id, f) for f in ("a", "b", "c"))),
        timeout=1,
    )
    assert client.browse.await_count == 3
    await asyncio.sleep(0)
    assert discovery.discover.await_count == 2  # one refresh in flight
    release.set()
    await service._refresh_task
    assert discovery.discover.await_count == 2


@pytest.mark.asyncio
async def test_repeated_missing_server_does_not_repeat_discovery():
    discovery = AsyncMock()
    discovery.discover.return_value = []
    service = DlnaService(discovery=discovery, client=AsyncMock())

    for _ in range(3):
        with pytest.raises(LookupError, match="missing"):
            await service.browse_page("missing")

    discovery.discover.assert_awaited_once()  # Short retry backoff prevents scan storms.


@pytest.mark.asyncio
async def test_empty_scan_is_retried_and_server_becomes_available():
    server = DlnaServer(
        id="server-1",
        name="NAS",
        location="http://192.0.2.10/device.xml",
        control_url="http://192.0.2.10/control",
    )
    discovery = AsyncMock()
    discovery.discover.side_effect = [[], [server]]
    client = AsyncMock()
    client.browse.return_value = BrowsePage([], 0, 0)
    clock = [100.0]
    service = DlnaService(discovery=discovery, client=client, clock=lambda: clock[0])

    with pytest.raises(LookupError, match="server-1"):
        await service.browse_page(server.id)
    clock[0] = 103.1
    assert (await service.browse_page(server.id)).items == []
    assert discovery.discover.await_count == 2


@pytest.mark.asyncio
async def test_partial_refresh_keeps_previously_discovered_server():
    first = DlnaServer(
        id="first",
        name="First",
        location="http://192.0.2.10/device.xml",
        control_url="http://192.0.2.10/control",
    )
    second = DlnaServer(
        id="second",
        name="Second",
        location="http://192.0.2.11/device.xml",
        control_url="http://192.0.2.11/control",
    )
    discovery = AsyncMock()
    discovery.discover.side_effect = [[first, second], [first]]
    client = AsyncMock()
    client.browse.return_value = BrowsePage([], 0, 0)
    service = DlnaService(discovery=discovery, client=client)

    await service.get_servers()
    assert len(await service.get_servers()) == 2
    assert (await service.browse_page(second.id)).items == []
    assert discovery.discover.await_count == 2


@pytest.mark.asyncio
async def test_missing_id_is_retried_after_short_ttl():
    known = DlnaServer(
        id="known",
        name="NAS",
        location="http://192.0.2.10/device.xml",
        control_url="http://192.0.2.10/control",
    )
    clock = [100.0]
    discovery = AsyncMock()
    discovery.discover.return_value = [known]
    service = DlnaService(
        discovery=discovery,
        client=AsyncMock(),
        clock=lambda: clock[0],
        missing_ttl=3.0,
    )
    for _ in range(2):
        with pytest.raises(LookupError):
            await service.browse_page("unknown")
    assert discovery.discover.await_count == 1
    clock[0] = 103.1
    with pytest.raises(LookupError):
        await service.browse_page("unknown")
    assert discovery.discover.await_count == 2


@pytest.mark.asyncio
async def test_explicit_refresh_clears_missing_server_cache():
    server = DlnaServer(
        id="missing",
        name="NAS",
        location="http://192.0.2.10/device.xml",
        control_url="http://192.0.2.10/control",
    )
    discovery = AsyncMock()
    discovery.discover.side_effect = [[], [server]]
    client = AsyncMock()
    client.browse.return_value = BrowsePage([], 0, 0)
    service = DlnaService(discovery=discovery, client=client)

    with pytest.raises(LookupError):
        await service.browse_page(server.id)
    await service.get_servers()
    assert (await service.browse_page(server.id)).items == []
    assert discovery.discover.await_count == 2


@pytest.mark.asyncio
async def test_stale_server_is_eventually_removed():
    server = DlnaServer(
        id="server-1",
        name="NAS",
        location="http://192.0.2.10/device.xml",
        control_url="http://192.0.2.10/control",
    )
    clock = [100.0]
    discovery = AsyncMock()
    discovery.discover.side_effect = [[server], [], []]
    service = DlnaService(
        discovery=discovery, client=AsyncMock(), clock=lambda: clock[0]
    )

    assert await service.get_servers() == [server]
    clock[0] = 161.0
    assert await service.get_servers() == [server]
    clock[0] = 281.0
    assert await service.get_servers() == []


@pytest.mark.asyncio
async def test_empty_scan_backoff_expires_and_retries():
    clock = [100.0]
    discovery = AsyncMock()
    discovery.discover.return_value = []
    service = DlnaService(
        discovery=discovery,
        client=AsyncMock(),
        clock=lambda: clock[0],
        missing_ttl=3.0,
    )
    for _ in range(3):
        with pytest.raises(LookupError):
            await service.browse_page("missing")
    discovery.discover.assert_awaited_once()
    clock[0] = 103.1
    with pytest.raises(LookupError):
        await service.browse_page("missing")
    assert discovery.discover.await_count == 2


@pytest.mark.asyncio
async def test_concurrent_unknown_ids_share_empty_discovery_backoff():
    known = DlnaServer(
        id="known",
        name="NAS",
        location="http://192.0.2.10/device.xml",
        control_url="http://192.0.2.10/control",
    )
    clock = [100.0]
    started = asyncio.Event()
    release = asyncio.Event()
    discovery = AsyncMock()
    service = DlnaService(
        discovery=discovery,
        client=AsyncMock(),
        clock=lambda: clock[0],
        missing_ttl=3.0,
    )
    discovery.discover.return_value = [known]
    await service.get_servers()

    async def empty_discovery():
        started.set()
        await release.wait()
        return []

    discovery.discover.side_effect = empty_discovery
    tasks = [
        asyncio.create_task(service.browse_page(server_id))
        for server_id in ("unknown-a", "unknown-b", "unknown-c")
    ]
    await asyncio.wait_for(started.wait(), timeout=1)
    await asyncio.sleep(0)
    release.set()
    results = await asyncio.wait_for(
        asyncio.gather(*tasks, return_exceptions=True), timeout=1
    )
    assert all(isinstance(result, LookupError) for result in results)
    assert discovery.discover.await_count == 2

    clock[0] = 103.1
    with pytest.raises(LookupError):
        await service.browse_page("unknown-d")
    assert discovery.discover.await_count == 3


@pytest.mark.asyncio
async def test_expired_missing_ids_are_pruned_on_refresh():
    known = DlnaServer(
        id="known",
        name="NAS",
        location="http://192.0.2.10/device.xml",
        control_url="http://192.0.2.10/control",
    )
    clock = [100.0]
    discovery = AsyncMock()
    discovery.discover.return_value = [known]
    service = DlnaService(
        discovery=discovery,
        client=AsyncMock(),
        clock=lambda: clock[0],
        missing_ttl=3.0,
    )

    for server_id in ("unknown-a", "unknown-b"):
        with pytest.raises(LookupError):
            await service.browse_page(server_id)
    assert set(service._missing_ids) == {"unknown-a", "unknown-b"}

    clock[0] = 103.1
    await service.get_servers()
    assert service._missing_ids == {}

    with pytest.raises(LookupError):
        await service.browse_page("unknown-c")
    assert set(service._missing_ids) == {"unknown-c"}


def _svc(page):
    server = DlnaServer(
        id="s",
        name="N",
        location="http://192.0.2.10/d.xml",
        control_url="http://192.0.2.10/control",
    )
    discovery = AsyncMock()
    discovery.discover.return_value = [server]
    client = AsyncMock()
    client.browse.return_value = page
    return DlnaService(discovery=discovery, client=client), client


def _it(id, container=False, cls=None, art=None, proto=None):
    return DlnaItem(
        id=id,
        parent_id="0",
        title=id,
        is_container=container,
        media_class=cls,
        album_art_url=art,
        protocol_info=proto,
    )


@pytest.mark.asyncio
async def test_browse_filters_non_audio_items():
    page = BrowsePage(
        [
            _it("f", True),
            _it("a", cls="object.item.audioItem.musicTrack"),
            _it("p", cls="object.item.imageItem"),
            _it("w", proto="http-get:*:audio/mpeg:*"),
        ],
        4,
        4,
    )
    svc, _ = _svc(page)
    result = await svc.browse_page("s")
    assert [i.id for i in result.items] == ["f", "a", "w"]
    assert result.number_returned == 4


@pytest.mark.asyncio
async def test_cover_url_same_host_kept():
    art = "http://192.0.2.10:8200/c.jpg"
    svc, _ = _svc(BrowsePage([_it("a", cls="object.item.audioItem", art=art)], 1, 1))
    assert (await svc.browse_page("s")).items[0].album_art_url == art


@pytest.mark.asyncio
async def test_cover_url_other_host_is_dropped():
    audio = "object.item.audioItem"
    page = BrowsePage(
        [
            _it("b", cls=audio, art="http://other.example/c.jpg"),
            _it("c", cls=audio, art="file:///etc/passwd"),
            _it("d", cls=audio, art="/relative/c.jpg"),
        ],
        3,
        3,
    )
    svc, _ = _svc(page)
    assert [i.album_art_url for i in (await svc.browse_page("s")).items] == [None] * 3


@pytest.mark.asyncio
async def test_browse_is_not_cached():
    svc, client = _svc(BrowsePage([], 0, 0))
    await svc.browse_page("s", "x")
    await svc.browse_page("s", "x")
    assert client.browse.await_count == 2


@pytest.mark.asyncio
async def test_first_child_audio_true_false_empty():
    audio = _it("a", cls="object.item.audioItem")
    for page, expected in [
        (BrowsePage([audio], 1, 5), True),
        (BrowsePage([_it("f", True)], 1, 5), False),
        (BrowsePage([], 0, 0), False),
    ]:
        svc, client = _svc(page)
        assert await svc.first_child_is_audio("s", "c") is expected
        assert client.browse.await_args.args[2:] == (0, 1)


@pytest.mark.asyncio
async def test_first_child_is_the_first_item_or_none():
    folder = _it("f", True)
    svc, client = _svc(BrowsePage([folder], 1, 5))
    assert await svc.first_child("s", "c") == folder
    assert client.browse.await_args.args[2:] == (0, 1)
    svc, _ = _svc(BrowsePage([], 0, 0))
    assert await svc.first_child("s", "c") is None
