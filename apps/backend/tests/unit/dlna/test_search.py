"""Tests for the DLNA library search (UPnP ContentDirectory Search)."""

import asyncio
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from opencloudtouch.core.dependencies import get_dlna_service
from opencloudtouch.core.exception_handlers import coded_api_error_handler
from opencloudtouch.core.exceptions import CodedApiError
from opencloudtouch.dlna import routes
from opencloudtouch.dlna.client import (
    DlnaBrowseError,
    DlnaClient,
    DlnaSearchUnsupportedError,
    DlnaTimeoutError,
)
from opencloudtouch.dlna.errors import classify
from opencloudtouch.dlna.mock import MOCK_SERVER, mock_search
from opencloudtouch.dlna.models import (
    BrowsePage,
    DlnaItem,
    DlnaServer,
    SearchPage,
)
from opencloudtouch.dlna.service import (
    SEARCH_PAGE_SIZE,
    DlnaService,
    build_search_criteria,
)

SERVER = DlnaServer("s1", "N", "http://192.0.2.1/d", "http://192.0.2.1/c")
ALL_CAPS = ["upnp:class", "dc:title", "upnp:artist", "upnp:album"]
TITLE = 'dc:title contains "abba"'

SEARCH_RESPONSE = """<?xml version="1.0"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">
  <s:Body>
    <u:SearchResponse xmlns:u="urn:schemas-upnp-org:service:ContentDirectory:1">
      <Result>&lt;DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/"
 xmlns:dc="http://purl.org/dc/elements/1.1/"
 xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"&gt;
&lt;item id="t9" parentID="album-7"&gt;&lt;dc:title&gt;Waterloo&lt;/dc:title&gt;
&lt;upnp:class&gt;object.item.audioItem.musicTrack&lt;/upnp:class&gt;
&lt;res protocolInfo="http-get:*:audio/mpeg:*"&gt;http://192.0.2.1/t9.mp3&lt;/res&gt;
&lt;/item&gt;&lt;/DIDL-Lite&gt;</Result>
      <NumberReturned>1</NumberReturned>
      <TotalMatches>7</TotalMatches>
      <UpdateID>1</UpdateID>
    </u:SearchResponse>
  </s:Body>
</s:Envelope>"""

CAPS_RESPONSE = """<?xml version="1.0"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">
  <s:Body>
    <u:GetSearchCapabilitiesResponse
        xmlns:u="urn:schemas-upnp-org:service:ContentDirectory:1">
      <SearchCaps>upnp:class, dc:title,upnp:artist,upnp:album</SearchCaps>
    </u:GetSearchCapabilitiesResponse>
  </s:Body>
</s:Envelope>"""

EMPTY_CAPS_RESPONSE = CAPS_RESPONSE.replace(
    "upnp:class, dc:title,upnp:artist,upnp:album", ""
)


def _patched(text, seen):
    def respond(request):
        seen.append(request)
        return httpx.Response(200, text=text)

    return patch(
        "opencloudtouch.dlna.client.httpx.AsyncClient",
        return_value=httpx.AsyncClient(transport=httpx.MockTransport(respond)),
    )


# --- criteria builder ---

TRACKS = ' and upnp:class derivedfrom "object.item.audioItem"'


def test_criteria_is_one_field_with_kind_clause():
    assert build_search_criteria("upnp:artist", "abba", "all", ALL_CAPS) == (
        'upnp:artist contains "abba"'
    )
    assert build_search_criteria("dc:title", "abba", "tracks", ALL_CAPS) == (
        TITLE + TRACKS
    )
    assert build_search_criteria("upnp:album", "abba", "folders", ["*"]) == (
        'upnp:album contains "abba" and upnp:class derivedfrom "object.container"'
    )
    # Without upnp:class the kind cannot be expressed upstream.
    assert build_search_criteria("dc:title", "abba", "tracks", ["dc:title"]) == TITLE


def test_criteria_escapes_backslash_and_quote():
    assert build_search_criteria("dc:title", 'a"b\\c', "all", ["dc:title"]) == (
        'dc:title contains "a\\"b\\\\c"'
    )


# --- client ---


@pytest.mark.asyncio
async def test_search_sends_soap_request_and_parses_parent_id():
    seen: list[httpx.Request] = []
    with _patched(SEARCH_RESPONSE, seen):
        page = await DlnaClient().search(SERVER, "0", 'dc:title contains "a&b"', 5, 20)
    body = seen[0].content.decode()
    assert seen[0].headers["SOAPACTION"] == (
        '"urn:schemas-upnp-org:service:ContentDirectory:1#Search"'
    )
    assert "<u:Search " in body
    assert "<ContainerID>0</ContainerID>" in body
    assert (
        "<SearchCriteria>dc:title contains &quot;a&amp;b&quot;</SearchCriteria>" in body
    )
    assert "<StartingIndex>5</StartingIndex>" in body
    assert "<RequestedCount>20</RequestedCount>" in body
    assert (page.number_returned, page.total_matches) == (1, 7)
    assert page.items[0].parent_id == "album-7"
    assert page.items[0].title == "Waterloo"


@pytest.mark.asyncio
async def test_get_search_capabilities_parses_list():
    seen: list[httpx.Request] = []
    with _patched(CAPS_RESPONSE, seen):
        caps = await DlnaClient().get_search_capabilities(SERVER)
    assert caps == ALL_CAPS
    assert seen[0].headers["SOAPACTION"].endswith('#GetSearchCapabilities"')
    with _patched(EMPTY_CAPS_RESPONSE, []):
        assert await DlnaClient().get_search_capabilities(SERVER) == []


@pytest.mark.asyncio
async def test_search_rejects_non_search_response():
    with _patched(CAPS_RESPONSE, []), pytest.raises(DlnaBrowseError):
        await DlnaClient().search(SERVER, "0", TITLE, 0, 10)


# --- service ---


def _service(caps, page=None, clock=None):
    client = AsyncMock()
    client.get_search_capabilities.return_value = caps
    client.search.return_value = page or BrowsePage([], 0, 0)
    service = DlnaService(
        discovery=AsyncMock(), client=client, cache_ttl=30.0, clock=clock or (lambda: 0)
    )
    service._servers[SERVER.id] = SERVER
    service._last_seen[SERVER.id] = 0
    service._cache_expires_at = 1e9
    return service, client


def _track(item_id):
    return DlnaItem(
        item_id, "a", item_id, False, media_class="object.item.audioItem.musicTrack"
    )


async def _slow():
    await asyncio.sleep(1)


def _by_field(pages):
    """client.search side effect answering per searched field."""

    async def search(server, container_id, criteria, start, count):
        result = pages[criteria.split(" ", 1)[0]]
        if isinstance(result, BaseException):
            raise result
        if callable(result):
            return await result()
        return result

    return search


@pytest.mark.asyncio
async def test_service_search_fans_out_per_listed_field():
    service, client = _service(["dc:title", "upnp:album"])
    await service.search_page("s1", "abba", "tracks", "c")
    assert sorted(c.args[2:] for c in client.search.await_args_list) == [
        (TITLE, 0, SEARCH_PAGE_SIZE),
        ('upnp:album contains "abba"', 0, SEARCH_PAGE_SIZE),
    ]
    assert all(c.args[:2] == (SERVER, "c") for c in client.search.await_args_list)
    service, client = _service(["*"])
    await service.search_page("s1", "abba", "folders", "0")
    criteria = sorted(c.args[2] for c in client.search.await_args_list)
    assert criteria == [
        f'{f} contains "abba" and upnp:class derivedfrom "object.container"'
        for f in ("dc:title", "upnp:album", "upnp:artist")
    ]


@pytest.mark.asyncio
async def test_service_search_merges_in_field_order_and_filters():
    folder = DlnaItem("f1", "0", "F", True, media_class="object.container")
    image = DlnaItem("i1", "0", "I", False, media_class="object.item.imageItem")
    service, client = _service(ALL_CAPS)
    client.search.side_effect = _by_field(
        {
            "dc:title": BrowsePage([_track("t1"), image], 2, 2),
            "upnp:artist": BrowsePage([_track("t2"), _track("t1")], 2, 2),
            "upnp:album": BrowsePage([folder, _track("t3"), _track("t2")], 3, 3),
        }
    )
    page = await service.search_page("s1", "abba", "tracks", "0")
    # Kind is also applied locally; images never pass; duplicates dropped.
    assert [i.id for i in page.items] == ["t1", "t2", "t3"]
    assert (page.more_hits, page.partial) == (False, False)


@pytest.mark.asyncio
async def test_service_search_drops_copies_of_one_file_in_other_folders():
    def track(item_id, album="CD 2", size=100):
        return DlnaItem(
            item_id,
            item_id + "-parent",
            "Head Over Heels",
            False,
            resource_url=f"http://192.0.2.1/object_id/{item_id}/res_id/0",
            media_class="object.item.audioItem.musicTrack",
            artist="Abba",
            album=album,
            duration="0:03:45",
            size=size,
        )

    def folder(item_id, media_class, title="Abba", artist="Abba"):
        return DlnaItem(
            item_id, "0", title, True, media_class=media_class, artist=artist
        )

    album = "object.container.album.musicAlbum"
    artist = "object.container.person.musicArtist"
    service, client = _service(ALL_CAPS)
    client.search.side_effect = _by_field(
        {
            "dc:title": BrowsePage(
                [track("albums-1"), track("genres-1"), track("other-album", "CD 1")],
                3,
                3,
            ),
            "upnp:artist": BrowsePage(
                [
                    track("all-audio-1"),
                    track("remaster", size=200),
                    folder("artist-1", artist),
                    folder("album-1", album),
                    folder("album-2", album, artist="ABBA"),
                ],
                5,
                5,
            ),
            "upnp:album": BrowsePage([], 0, 0),
        }
    )
    page = await service.search_page("s1", "abba", "all", "0")
    # Same file under Albums/Genres/All Audio: first hit stays; other album,
    # other size or other container class are different objects; containers
    # without childCount never collapse.
    assert [i.id for i in page.items] == [
        "albums-1",
        "other-album",
        "remaster",
        "artist-1",
        "album-1",
        "album-2",
    ]


def _hit(item_id, title="Song", **fields):
    return DlnaItem(
        item_id,
        "p",
        title,
        False,
        media_class="object.item.audioItem.musicTrack",
        **fields,
    )


async def _dedup(*items):
    service, _ = _service(["dc:title"], BrowsePage(list(items), 9, 9))
    return [i.id for i in (await service.search_page("s1", "x")).items]


@pytest.mark.asyncio
async def test_service_search_drops_reference_items_by_ref_id():
    # refID pointing at a shown object, and two references to one object.
    assert await _dedup(
        _hit("orig"),
        _hit("ref-1", "Other", ref_id="orig"),
        _hit("ref-a", "A", ref_id="x9"),
        _hit("ref-b", "B", ref_id="x9"),
    ) == ["orig", "ref-a"]


@pytest.mark.asyncio
async def test_service_search_drops_hits_with_the_same_resource_url():
    url = "http://192.0.2.1/media/1.mp3"
    assert await _dedup(
        _hit("a", resource_url=url),
        _hit("b", "Other", resource_url=url),
        _hit("c", resource_url=""),
        _hit("d", resource_url=""),
    ) == ["a", "c", "d"]


@pytest.mark.asyncio
async def test_service_search_collapses_metadata_copies_only_when_complete():
    full = {"duration": "0:03:00", "size": 5, "artist": "Abba", "album": "Gold"}
    assert await _dedup(
        _hit("a", **full),
        _hit("b", **{**full, "artist": "ABBA"}),
        _hit("c", duration="0:03:00"),
        _hit("d", duration="0:03:00"),
        _hit("e", size=5),
        _hit("f", size=5),
        _hit("g"),
        _hit("h"),
        _hit("i", duration="0:03:00", size=5),
        _hit("j", duration="0:03:00", size=5),
    ) == ["a", "c", "d", "e", "f", "g", "h", "i"]


@pytest.mark.asyncio
async def test_service_search_collapses_containers_only_with_equal_child_count():
    def album(item_id, child_count=None, **fields):
        return DlnaItem(
            item_id,
            "0",
            "Greatest Hits",
            True,
            media_class="object.container.album.musicAlbum",
            child_count=child_count,
            **{"artist": "Abba", **fields},
        )

    assert await _dedup(
        album("a", 12),
        album("b", 14),
        album("c"),
        album("d"),
        album("e", 12),
        album("f", 0, artist=None, creator="Queen"),
        album("g", 0, artist=None, creator="Queen"),
    ) == ["a", "b", "c", "d", "f"]


@pytest.mark.asyncio
async def test_service_search_more_hits_when_a_field_has_more():
    service, client = _service(["dc:title", "upnp:artist"])
    client.search.side_effect = _by_field(
        {
            "dc:title": BrowsePage([_track("t1")], 1, 1),
            "upnp:artist": BrowsePage([_track("t2")], 1, 9),
        }
    )
    assert (await service.search_page("s1", "abba")).more_hits is True
    unknown_total = BrowsePage(
        [_track(f"t{n}") for n in range(SEARCH_PAGE_SIZE)], SEARCH_PAGE_SIZE, None
    )
    client.search.side_effect = _by_field(
        {"dc:title": unknown_total, "upnp:artist": BrowsePage([], 0, None)}
    )
    assert (await service.search_page("s1", "abba")).more_hits is True


@pytest.mark.asyncio
async def test_service_search_skips_a_slow_or_failing_field(monkeypatch):
    monkeypatch.setattr("opencloudtouch.dlna.service.SEARCH_FIELD_TIMEOUT", 0.01)
    service, client = _service(ALL_CAPS)
    client.search.side_effect = _by_field(
        {
            "dc:title": BrowsePage([_track("t1")], 1, 1),
            "upnp:artist": _slow,
            "upnp:album": DlnaBrowseError("broken"),
        }
    )
    page = await service.search_page("s1", "abba")
    assert [i.id for i in page.items] == ["t1"]
    assert (page.partial, page.more_hits) == (True, False)


@pytest.mark.asyncio
async def test_service_search_all_fields_failing_raises_first_error(monkeypatch):
    monkeypatch.setattr("opencloudtouch.dlna.service.SEARCH_FIELD_TIMEOUT", 0.01)
    service, client = _service(["dc:title", "upnp:artist"])
    client.search.side_effect = _by_field(
        {"dc:title": _slow, "upnp:artist": DlnaBrowseError("broken")}
    )
    with pytest.raises(DlnaTimeoutError):
        await service.search_page("s1", "abba")
    client.search.side_effect = _by_field(
        {"dc:title": DlnaBrowseError("first"), "upnp:artist": _slow}
    )
    with pytest.raises(DlnaBrowseError, match="first"):
        await service.search_page("s1", "abba")


@pytest.mark.asyncio
async def test_service_caches_capabilities_for_discovery_ttl():
    now = [0.0]
    service, client = _service(ALL_CAPS, clock=lambda: now[0])
    await service.search_page("s1", "abba", "all", "0")
    now[0] = 29.0
    await service.search_page("s1", "abba", "all", "0")
    assert client.get_search_capabilities.await_count == 1
    now[0] = 31.0
    await service.search_page("s1", "abba", "all", "0")
    assert client.get_search_capabilities.await_count == 2


@pytest.mark.asyncio
async def test_service_without_title_search_is_unsupported():
    service, client = _service(["upnp:artist"])
    with pytest.raises(DlnaSearchUnsupportedError):
        await service.search_page("s1", "abba", "all", "0")
    client.search.assert_not_awaited()


@pytest.mark.asyncio
async def test_service_missing_search_action_is_unsupported():
    service, client = _service([])
    client.get_search_capabilities.side_effect = DlnaBrowseError(
        "Invalid Action", error_code="401"
    )
    with pytest.raises(DlnaSearchUnsupportedError):
        await service.search_page("s1", "abba", "all", "0")
    client.get_search_capabilities.side_effect = DlnaBrowseError("down")
    service._search_caps.clear()
    with pytest.raises(DlnaBrowseError) as exc:
        await service.search_page("s1", "abba", "all", "0")
    assert not isinstance(exc.value, DlnaSearchUnsupportedError)


def test_classify_unsupported_is_409():
    assert classify(DlnaSearchUnsupportedError("x"))[:2] == (
        409,
        "dlna_search_unsupported",
    )


# --- routes ---


def _client(service):
    app = FastAPI()
    app.include_router(routes.router)
    app.add_exception_handler(CodedApiError, coded_api_error_handler)
    app.dependency_overrides[get_dlna_service] = lambda: service
    return TestClient(app)


URL = "/api/dlna/servers/s1/search"


def test_search_route_returns_merged_page_with_parent_id():
    service = AsyncMock()
    item = DlnaItem("t9", "album-7", "Waterloo", False)
    service.search_page.return_value = SearchPage([item], 1, 1, True, True)
    res = _client(service).get(
        URL,
        params={
            "q": "  wat ",
            "kind": "tracks",
            "container_id": "c",
            "starting_index": 2,
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["items"][0]["parent_id"] == "album-7"
    # No deep paging: always the merged first page.
    assert (body["object_id"], body["starting_index"], body["next_index"]) == (
        "c",
        0,
        1,
    )
    assert (body["number_returned"], body["total_matches"]) == (1, 1)
    assert (body["has_more"], body["more_hits"], body["partial"]) == (
        False,
        True,
        True,
    )
    service.search_page.assert_awaited_once_with("s1", "wat", "tracks", "c")


@pytest.mark.parametrize(
    "params",
    [
        {"q": " a "},
        {"q": "x" * 101},
        {},
        {"q": "abba", "kind": "albums"},
        {"q": "abba", "requested_count": 51},
        {"q": "abba", "starting_index": -1},
    ],
)
def test_search_route_validation_is_422(params):
    service = AsyncMock()
    assert _client(service).get(URL, params=params).status_code == 422
    service.search_page.assert_not_awaited()


def test_search_route_unsupported_is_coded_409():
    service = AsyncMock()
    service.search_page.side_effect = DlnaSearchUnsupportedError("no search")
    res = _client(service).get(URL, params={"q": "abba"})
    assert res.status_code == 409
    assert res.json()["code"] == "dlna_search_unsupported"


def test_search_route_maps_timeout_like_browse():
    service = AsyncMock()
    service.search_page.side_effect = DlnaTimeoutError("slow")
    res = _client(service).get(URL, params={"q": "abba"})
    assert (res.status_code, res.json()["code"]) == (504, "dlna_server_timeout")


# --- mock media server ---


@pytest.mark.asyncio
async def test_mock_server_search():
    client = DlnaClient()
    assert "dc:title" in await client.get_search_capabilities(MOCK_SERVER)
    service = DlnaService(discovery=AsyncMock(), client=client)
    service._servers[MOCK_SERVER.id] = MOCK_SERVER
    service._last_seen[MOCK_SERVER.id] = 0
    service._cache_expires_at = 1e12

    tracks = await service.search_page(MOCK_SERVER.id, "TWO track", "all", "0")
    assert [i.id for i in tracks.items] == ["a2-t1", "a2-t2", "a2-t3"]
    assert tracks.items[0].parent_id == "album-2"
    # A refID reference is dropped; same-named tracks without duration/size stay.
    ref = await service.search_page(MOCK_SERVER.id, "album one track 1", "all", "0")
    assert [i.id for i in ref.items] == ["a1-t1"]
    twins = await service.search_page(MOCK_SERVER.id, "twin song", "all", "0")
    assert [i.id for i in twins.items] == ["twin-1", "twin-2"]
    folders = await service.search_page(MOCK_SERVER.id, "album", "folders", "0")
    assert [i.id for i in folders.items] == ["albums", "album-1", "album-2"]
    scoped = await service.search_page(MOCK_SERVER.id, "track", "tracks", "album-1")
    assert [i.id for i in scoped.items] == ["a1-t1", "a1-t2", "a1-t3"]
    assert (scoped.more_hits, scoped.partial) == (False, False)
    # Single-field criteria match only that field.
    assert mock_search("0", 'upnp:artist contains "track"', 0, 50).items == []
    with pytest.raises(DlnaBrowseError) as exc:
        await client.search(MOCK_SERVER, "nope", TITLE, 0, 10)
    assert exc.value.error_code == "710"
