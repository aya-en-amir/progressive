"""CORS: the React dev server may call the API from the browser; nobody else.
None of these need a database."""

import importlib

import pytest
from fastapi.testclient import TestClient

FRONTEND = "http://localhost:5173"
STRANGER = "https://evil.example.com"


def preflight(client, origin, method="GET", headers="authorization"):
    return client.options(
        "/goals",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": method,
            "Access-Control-Request-Headers": headers,
        },
    )


def test_preflight_from_the_frontend_is_allowed_without_a_token(anon_client):
    response = preflight(anon_client, FRONTEND)
    assert response.status_code == 200  # not 401: the login check never sees it
    assert response.headers["access-control-allow-origin"] == FRONTEND
    assert "authorization" in response.headers["access-control-allow-headers"].lower()


@pytest.mark.parametrize("method", ["GET", "POST", "PATCH", "DELETE"])
def test_the_methods_the_app_uses_are_allowed(anon_client, method):
    assert preflight(anon_client, FRONTEND, method).status_code == 200


@pytest.mark.parametrize("method", ["PUT"])
def test_other_methods_are_not_allowed(anon_client, method):
    assert preflight(anon_client, FRONTEND, method).status_code == 400


def test_the_content_type_header_is_allowed_for_json_bodies(anon_client):
    response = preflight(anon_client, FRONTEND, "PATCH", "authorization,content-type")
    assert response.status_code == 200


def test_other_request_headers_are_not_allowed(anon_client):
    assert preflight(anon_client, FRONTEND, headers="x-sneaky").status_code == 400


def test_a_stranger_origin_gets_no_permission(anon_client):
    response = preflight(anon_client, STRANGER)
    assert response.status_code == 400
    assert "access-control-allow-origin" not in response.headers


def test_the_wildcard_is_never_used(anon_client):
    assert preflight(anon_client, FRONTEND).headers["access-control-allow-origin"] != "*"


def test_cookies_are_not_enabled(anon_client):
    assert "access-control-allow-credentials" not in preflight(anon_client, FRONTEND).headers


def test_error_responses_carry_cors_headers_so_the_browser_can_read_them(anon_client):
    # Otherwise the frontend would see an opaque network error instead of a 401.
    response = anon_client.get("/goals", headers={"Origin": FRONTEND})
    assert response.status_code == 401
    assert response.headers["access-control-allow-origin"] == FRONTEND


def test_a_real_request_from_a_stranger_origin_is_still_refused_by_login(anon_client):
    response = anon_client.get("/goals", headers={"Origin": STRANGER})
    assert response.status_code == 401
    assert "access-control-allow-origin" not in response.headers


def test_the_127_0_0_1_address_works_too(anon_client):
    assert preflight(anon_client, "http://127.0.0.1:5173").status_code == 200


def test_cors_origins_setting_replaces_the_defaults(monkeypatch):
    import backend.main

    with monkeypatch.context() as patch:
        patch.setenv("CORS_ORIGINS", "https://goals.example.com, https://other.example.com")
        try:
            client = TestClient(importlib.reload(backend.main).app)
            assert preflight(client, "https://goals.example.com").status_code == 200
            assert preflight(client, "https://other.example.com").status_code == 200
            assert preflight(client, FRONTEND).status_code == 400  # default replaced
        finally:
            patch.delenv("CORS_ORIGINS", raising=False)
            importlib.reload(backend.main)
