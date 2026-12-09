"""AddDevice (POST /streaming/account/{id}/device/) hands out the Marge token."""

from unittest.mock import AsyncMock

import pytest
from fastapi.testclient import TestClient

from opencloudtouch.core.dependencies import get_marge_service
from opencloudtouch.main import app
from opencloudtouch.marge.service import MargeService

URL = "/streaming/account/acc/device/"
BODY = '<device deviceid="AABB"><name>Kitchen</name></device>'


@pytest.fixture
def marge():
    service = AsyncMock(spec=MargeService)
    service.issue_token = AsyncMock(return_value="tok-1")
    app.dependency_overrides[get_marge_service] = lambda: service
    yield service
    app.dependency_overrides.pop(get_marge_service, None)


def test_created_with_credentials_header(marge):
    resp = TestClient(app).post(URL, content=BODY)
    assert resp.status_code == 201
    assert resp.headers["credentials"] == "tok-1"
    marge.issue_token.assert_awaited_once_with("AABB")
    assert "tok-1" not in resp.text


def test_unknown_device_is_404_without_token(marge):
    marge.issue_token.return_value = None
    resp = TestClient(app).post(URL, content=BODY)
    assert resp.status_code == 404
    assert "credentials" not in resp.headers


def test_bad_body_is_400(marge):
    assert TestClient(app).post(URL, content="<nope").status_code == 400
    assert TestClient(app).post(URL, content="<device/>").status_code == 400
    marge.issue_token.assert_not_awaited()
