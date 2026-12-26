"""Owner-only access. These tests need no database: every refused request must
be refused before any database work happens."""

import importlib

import jwt
import pytest
from fastapi.testclient import TestClient

from tests.tokens import (
    OTHER_PRIVATE_KEY,
    OWNER_ID,
    STRANGER_ID,
    bearer,
    make_token,
)

ROUTES = [
    ("get", "/goals", None),
    ("post", "/goals", {"name": "x", "type": "milestone", "start_year": 1, "end_year": 1}),
    ("patch", "/goals/1", {"name": "x"}),
    ("get", "/entries", None),
    ("get", "/entries/2026-12-07", None),
    ("patch", "/entries/2026-12-07", {"general_notes": "x"}),
    ("get", "/chart-data", None),
]


def send(client, method, path, body, headers=None):
    return getattr(client, method)(path, json=body, headers=headers or {}) if body is not None \
        else getattr(client, method)(path, headers=headers or {})


# --- 401: not signed in ------------------------------------------------------


@pytest.mark.parametrize("method, path, body", ROUTES)
def test_every_route_refuses_a_request_with_no_token(anon_client, method, path, body):
    response = send(anon_client, method, path, body)
    assert response.status_code == 401
    assert response.json() == {"detail": "Not signed in"}
    assert response.headers["www-authenticate"] == "Bearer"


@pytest.mark.parametrize(
    "header",
    [
        "",
        "Bearer",
        "Bearer ",
        "Basic dXNlcjpwYXNz",
        "Bearer not.a.jwt",
        "Bearer " + "a" * 200,
        "token-without-scheme",
    ],
)
def test_malformed_authorization_headers_are_401(anon_client, header):
    response = anon_client.get("/goals", headers={"Authorization": header})
    assert response.status_code == 401


@pytest.mark.parametrize(
    "token",
    [
        pytest.param(lambda: make_token(expires_in=-60), id="expired"),
        pytest.param(lambda: make_token(key=OTHER_PRIVATE_KEY), id="wrong-signature"),
        pytest.param(lambda: make_token(aud="anon"), id="wrong-audience"),
        pytest.param(lambda: make_token(omit=("exp",)), id="no-expiry"),
        pytest.param(lambda: make_token(omit=("sub",)), id="no-subject"),
        pytest.param(lambda: make_token(key=None, algorithm="none"), id="unsigned"),
        pytest.param(
            lambda: make_token(key="a-shared-secret-of-sufficient-length-1234", algorithm="HS256"),
            id="shared-secret-algorithm",
        ),
    ],
)
def test_invalid_tokens_are_401_with_the_same_message(anon_client, token):
    response = anon_client.get("/goals", headers=bearer(token()))
    assert response.status_code == 401
    assert response.json() == {"detail": "Not signed in"}  # never says why


def test_an_unknown_signing_key_is_401(anon_client, monkeypatch):
    def unknown_key(token):
        raise jwt.PyJWKClientError("Unable to find a signing key")

    monkeypatch.setattr("backend.auth._signing_key", unknown_key)
    assert anon_client.get("/goals", headers=bearer(make_token())).status_code == 401


# --- 403: signed in, but not the owner ---------------------------------------


@pytest.mark.parametrize("method, path, body", ROUTES)
def test_a_genuine_login_for_someone_else_is_403(anon_client, method, path, body):
    headers = bearer(make_token(sub=STRANGER_ID))
    response = send(anon_client, method, path, body, headers)
    assert response.status_code == 403
    assert response.json() == {"detail": "Not allowed"}


# --- the owner gets through --------------------------------------------------


def test_the_owner_passes_the_check(client):
    assert client.get("/goals").status_code == 200  # needs the test database


def test_the_check_runs_before_any_database_work(anon_client):
    """With no usable database, a refused request still gets 401/403, not a
    database error: nothing touches the database before the login check."""
    assert anon_client.get("/goals").status_code == 401
    assert anon_client.get("/goals", headers=bearer(make_token(sub=STRANGER_ID))).status_code == 403


# --- failing closed ----------------------------------------------------------


@pytest.mark.parametrize("name", ["OWNER_USER_ID", "SUPABASE_URL"])
def test_a_missing_setting_blocks_everyone_even_the_owner(anon_client, monkeypatch, name):
    monkeypatch.delenv(name)
    response = anon_client.get("/goals", headers=bearer(make_token()))
    assert response.status_code == 503
    assert OWNER_ID not in response.text


@pytest.mark.parametrize("name", ["OWNER_USER_ID", "SUPABASE_URL"])
def test_the_app_refuses_to_start_with_a_missing_setting(monkeypatch, name):
    from backend.main import app

    monkeypatch.delenv(name)
    with pytest.raises(RuntimeError) as error:
        with TestClient(app):
            pass
    assert name in str(error.value)
    assert OWNER_ID not in str(error.value)  # names only, never values


def test_an_empty_setting_counts_as_missing(anon_client, monkeypatch):
    monkeypatch.setenv("OWNER_USER_ID", "")
    assert anon_client.get("/goals", headers=bearer(make_token())).status_code == 503


def test_being_unable_to_fetch_the_public_keys_is_503_not_401(anon_client, monkeypatch):
    def unreachable(token):
        raise jwt.PyJWKClientConnectionError("cannot reach the key server")

    monkeypatch.setattr("backend.auth._signing_key", unreachable)
    assert anon_client.get("/goals", headers=bearer(make_token())).status_code == 503


# --- /docs: open locally, off otherwise --------------------------------------


@pytest.mark.parametrize("path", ["/docs", "/redoc", "/openapi.json"])
def test_docs_are_off_by_default(anon_client, path):
    assert anon_client.get(path).status_code == 404


@pytest.mark.parametrize("app_env", [None, "", "production", "LOCAL", "local "])
def test_only_exactly_local_turns_docs_on(monkeypatch, app_env):
    import backend.main

    if app_env is None:
        monkeypatch.delenv("APP_ENV")
    else:
        monkeypatch.setenv("APP_ENV", app_env)
    try:
        app = importlib.reload(backend.main).app
        assert TestClient(app).get("/docs").status_code == 404
    finally:
        monkeypatch.undo()
        importlib.reload(backend.main)


def test_docs_are_open_when_local_but_the_routes_stay_protected(monkeypatch):
    import backend.main

    monkeypatch.setenv("APP_ENV", "local")
    try:
        app = importlib.reload(backend.main).app
        client = TestClient(app)
        assert client.get("/docs").status_code == 200  # no token needed
        assert client.get("/openapi.json").status_code == 200
        assert client.get("/goals").status_code == 401
    finally:
        monkeypatch.undo()
        importlib.reload(backend.main)
