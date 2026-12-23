"""Tests for the DLNA ContentDirectory client."""

import pytest

from opencloudtouch.dlna.client import DlnaBrowseError, DlnaClient

SOAP_RESPONSE = """<?xml version="1.0"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">
  <s:Body>
    <u:BrowseResponse
        xmlns:u="urn:schemas-upnp-org:service:ContentDirectory:1">
      <Result>
        &lt;DIDL-Lite
          xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/"
          xmlns:dc="http://purl.org/dc/elements/1.1/"
          xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"&gt;
          &lt;container id="music" parentID="0"&gt;
            &lt;dc:title&gt;Music&lt;/dc:title&gt;
            &lt;upnp:class&gt;object.container.storageFolder&lt;/upnp:class&gt;
          &lt;/container&gt;
          &lt;item id="track-1" parentID="0"&gt;
            &lt;dc:title&gt;Test Track&lt;/dc:title&gt;
            &lt;upnp:class&gt;object.item.audioItem.musicTrack&lt;/upnp:class&gt;
            &lt;res protocolInfo="http-get:*:audio/mpeg:*"&gt;
              http://192.0.2.10:8200/media/track.mp3
            &lt;/res&gt;
          &lt;/item&gt;
        &lt;/DIDL-Lite&gt;
      </Result>
      <NumberReturned>2</NumberReturned>
      <TotalMatches>2</TotalMatches>
      <UpdateID>1</UpdateID>
    </u:BrowseResponse>
  </s:Body>
</s:Envelope>
"""


def test_build_browse_request():
    request = DlnaClient._build_browse_request("64$1&test")

    assert "<ObjectID>64$1&amp;test</ObjectID>" in request
    assert "<BrowseFlag>BrowseDirectChildren</BrowseFlag>" in request
    assert "<StartingIndex>0</StartingIndex>" in request
    assert "<RequestedCount>0</RequestedCount>" in request


def test_browse_page_parses_counts():
    page = DlnaClient._parse_browse_response(SOAP_RESPONSE)
    items = page.items
    assert (page.number_returned, page.total_matches) == (2, 2)

    assert len(items) == 2

    container = items[0]
    assert container.id == "music"
    assert container.parent_id == "0"
    assert container.title == "Music"
    assert container.is_container is True
    assert container.resource_url is None
    assert container.media_class == "object.container.storageFolder"

    track = items[1]
    assert track.id == "track-1"
    assert track.parent_id == "0"
    assert track.title == "Test Track"
    assert track.is_container is False
    assert track.resource_url == "http://192.0.2.10:8200/media/track.mp3"
    assert track.media_class == "object.item.audioItem.musicTrack"


def test_browse_page_parses_reference_and_child_count():
    """UPnP CDS reference items (refID) and container childCount reach DlnaItem."""
    xml = SOAP_RESPONSE.replace(
        'container id="music" parentID="0"',
        'container id="music" parentID="0" childCount="7"',
    ).replace(
        'item id="track-1" parentID="0"',
        'item id="track-1" parentID="0" refID="orig-1"',
    )
    container, track = DlnaClient._parse_browse_response(xml).items
    assert (container.child_count, container.ref_id) == (7, None)
    assert (track.child_count, track.ref_id) == (None, "orig-1")


def test_browse_page_parses_audio_format_attributes():
    """DIDL-Lite res bitsPerSample, nrAudioChannels and sampleFrequency reach DlnaItem."""
    xml = SOAP_RESPONSE.replace(
        'res protocolInfo="http-get:*:audio/mpeg:*"',
        'res protocolInfo="http-get:*:audio/flac:*" bitsPerSample="24"'
        ' nrAudioChannels="1" sampleFrequency="44100"',
    )
    container, track = DlnaClient._parse_browse_response(xml).items
    assert (track.bits_per_sample, track.audio_channels, track.sample_frequency) == (
        24,
        1,
        44100,
    )
    assert container.bits_per_sample is None


def test_parse_empty_result():
    response = """<?xml version="1.0"?>
    <s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">
      <s:Body>
        <u:BrowseResponse
            xmlns:u="urn:schemas-upnp-org:service:ContentDirectory:1">
          <Result></Result>
        </u:BrowseResponse>
      </s:Body>
    </s:Envelope>
    """

    assert DlnaClient._parse_browse_response(response).items == []


def test_soap_fault_with_http_200_is_not_an_empty_folder():
    soap_fault = """<?xml version="1.0"?>
    <s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">
      <s:Body><s:Fault><faultcode>s:Client</faultcode>
        <faultstring>UPnPError</faultstring><detail>
          <UPnPError xmlns="urn:schemas-upnp-org:control-1-0">
            <errorCode>701</errorCode>
            <errorDescription>No Such Object</errorDescription>
          </UPnPError>
        </detail>
      </s:Fault></s:Body>
    </s:Envelope>"""
    with pytest.raises(DlnaBrowseError) as exc:
        DlnaClient._parse_browse_response(soap_fault)
    assert exc.value.error_code == "701"
    assert str(exc.value) == "No Such Object"


def test_missing_browse_response_is_not_empty_folder():
    with pytest.raises(DlnaBrowseError):
        DlnaClient._parse_browse_response("<Envelope><Body/></Envelope>")


@pytest.mark.asyncio
async def test_browse_surfaces_soap_fault_with_http_200():
    """HTTP 200 with a SOAP fault must raise DlnaBrowseError."""
    from unittest.mock import patch

    import httpx

    from opencloudtouch.dlna.models import DlnaServer

    server = DlnaServer(
        id="test-server",
        name="Test Server",
        location="http://192.168.55.30:8200/root.xml",
        control_url="http://192.168.55.30:8200/control",
    )

    fault = """<?xml version="1.0"?>
    <s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">
      <s:Body>
        <s:Fault>
          <faultcode>s:Client</faultcode>
          <faultstring>UPnPError</faultstring>
          <detail>
            <UPnPError xmlns="urn:schemas-upnp-org:control-1-0">
              <errorCode>701</errorCode>
              <errorDescription>No Such Object</errorDescription>
            </UPnPError>
          </detail>
        </s:Fault>
      </s:Body>
    </s:Envelope>"""

    def respond(request):
        return httpx.Response(200, text=fault)

    http_client = httpx.AsyncClient(transport=httpx.MockTransport(respond))
    with patch(
        "opencloudtouch.dlna.client.httpx.AsyncClient",
        return_value=http_client,
    ):
        with pytest.raises(DlnaBrowseError) as exc:
            await DlnaClient().browse(server, "missing")

    assert exc.value.error_code == "701"
    assert str(exc.value) == "No Such Object"


@pytest.mark.asyncio
async def test_timeout_raises_timeout_error_and_sends_paging():
    from unittest.mock import patch

    import httpx

    from opencloudtouch.dlna.client import DlnaTimeoutError
    from opencloudtouch.dlna.models import DlnaServer

    server = DlnaServer("s", "N", "http://192.0.2.1/d", "http://192.0.2.1/c")
    seen = []

    def respond(request):
        seen.append(request.content.decode())
        raise httpx.ReadTimeout("slow")

    http_client = httpx.AsyncClient(transport=httpx.MockTransport(respond))
    with patch(
        "opencloudtouch.dlna.client.httpx.AsyncClient", return_value=http_client
    ):
        with pytest.raises(DlnaTimeoutError):
            await DlnaClient().browse(server, "0", 100, 25)
    assert "<StartingIndex>100</StartingIndex>" in seen[0]
    assert "<RequestedCount>25</RequestedCount>" in seen[0]


def test_browse_page_skips_unusable_elements_and_counts_items():
    didl = (
        '<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/">'
        '<desc id="x" parentID="0"/>'
        '<item parentID="0"/>'
        '<item id="no-parent"/>'
        '<item id="ok" parentID="0"><res/></item>'
        "</DIDL-Lite>"
    )
    xml = (
        '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>'
        '<u:BrowseResponse xmlns:u="urn:schemas-upnp-org:service:ContentDirectory:1">'
        f"<Result>{didl.replace('<', '&lt;').replace('>', '&gt;')}</Result>"
        "</u:BrowseResponse></s:Body></s:Envelope>"
    )

    page = DlnaClient._parse_browse_response(xml)

    assert [item.id for item in page.items] == ["ok"]
    assert page.items[0].title == "ok"
    assert page.items[0].resource_url is None
    assert page.number_returned == 1


# --- the speaker's own first read of a folder (empty filter, 20 entries) ---


def _speaker_response(title_xml: str) -> str:
    """A Browse response whose DIDL holds one item titled ``title_xml`` (DIDL text)."""
    didl = (
        '<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" '
        'xmlns:dc="http://purl.org/dc/elements/1.1/">'
        f'<item id="1" parentID="p"><dc:title>{title_xml}</dc:title></item>'
        "</DIDL-Lite>"
    )
    escaped = didl.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    return (
        '<?xml version="1.0"?><s:Envelope '
        'xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>'
        '<u:BrowseResponse xmlns:u="urn:schemas-upnp-org:service:ContentDirectory:1">'
        f"<Result>{escaped}</Result><NumberReturned>1</NumberReturned>"
        "<TotalMatches>1</TotalMatches></u:BrowseResponse></s:Body></s:Envelope>"
    )


async def _speaker_read(respond):
    from unittest.mock import patch

    import httpx

    from opencloudtouch.dlna.models import DlnaServer

    server = DlnaServer("s", "N", "http://192.0.2.1/d", "http://192.0.2.1/c")
    http_client = httpx.AsyncClient(transport=httpx.MockTransport(respond))
    with patch(
        "opencloudtouch.dlna.client.httpx.AsyncClient", return_value=http_client
    ):
        return await DlnaClient().speaker_listing_parses(server, "158622")


@pytest.mark.asyncio
async def test_speaker_read_sends_the_speakers_request():
    import httpx

    seen = []

    def respond(request):
        seen.append(request.content.decode())
        return httpx.Response(200, text=_speaker_response("Fly Away"))

    assert await _speaker_read(respond) is True
    assert "<ObjectID>158622</ObjectID>" in seen[0]
    assert "<BrowseFlag>BrowseDirectChildren</BrowseFlag>" in seen[0]
    assert "<Filter></Filter>" in seen[0]
    assert "<StartingIndex>0</StartingIndex>" in seen[0]
    assert "<RequestedCount>20</RequestedCount>" in seen[0]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("title", "parses"),
    [
        ("Intro &quot;Fly Away&quot;", True),
        ("Can&apos;t Stop", True),
        ("M&amp;J", True),
        # Gerbera 3.3.0 sends this for a double quote under an empty filter
        ("Intro &quote;Fly Away&quote;", False),
        # any other non-well-formed text fails as well: a control character, a bare "&"
        ("Bell &#1;", False),
        ("Tom & Jerry", False),
    ],
)
async def test_speaker_read_tells_whether_the_listing_parses(title, parses):
    import httpx

    def respond(request):
        return httpx.Response(200, text=_speaker_response(title))

    assert await _speaker_read(respond) is parses


@pytest.mark.asyncio
async def test_speaker_read_raises_when_the_envelope_is_broken():
    import httpx

    def respond(request):
        return httpx.Response(200, text="<s:Envelope")

    with pytest.raises(DlnaBrowseError):
        await _speaker_read(respond)
