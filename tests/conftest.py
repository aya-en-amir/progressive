"""Test setup.

Tests run against a THROWAWAY Postgres database, never your real Supabase.
Set TEST_DATABASE_URI to a local database whose name contains "test", e.g.
    postgresql://user@localhost:5432/goals_test
Its schema is dropped and rebuilt from db/schema.sql. Without that variable
the database tests are skipped.
"""

import os
from pathlib import Path
from urllib.parse import urlparse

import psycopg
import pytest

TEST_URI = os.environ.get("TEST_DATABASE_URI")

if TEST_URI:
    parsed = urlparse(TEST_URI)
    db_name = parsed.path.lstrip("/")
    if parsed.hostname not in ("localhost", "127.0.0.1") or "test" not in db_name:
        raise RuntimeError(
            "TEST_DATABASE_URI must point at a local database with 'test' in its name."
        )
    # Must happen before the app is imported: python-dotenv won't override an
    # existing value, so the real SUPABASE_URI in .env is never used by tests.
    os.environ["SUPABASE_URI"] = TEST_URI
else:
    # No test database: point the app at an address nothing listens on, so the
    # real SUPABASE_URI from .env can never be used by a test.
    os.environ["SUPABASE_URI"] = "postgresql://nobody@127.0.0.1:1/unused"

# Login settings for tests. Set before the app is imported, for the same reason
# (and so a real .env cannot turn on the docs pages or change the owner).
os.environ["SUPABASE_URL"] = "https://test-project.supabase.co"
os.environ["OWNER_USER_ID"] = "11111111-1111-1111-1111-111111111111"
os.environ["APP_ENV"] = "test"

SCHEMA = Path(__file__).resolve().parent.parent / "db" / "schema.sql"


@pytest.fixture(scope="session")
def _database():
    if not TEST_URI:
        pytest.skip("TEST_DATABASE_URI not set; skipping database tests")
    with psycopg.connect(TEST_URI, autocommit=True) as conn:
        conn.execute("drop schema public cascade")
        conn.execute("create schema public")
        conn.execute(SCHEMA.read_text())
    yield


@pytest.fixture
def conn(_database):
    """A direct connection for inspecting the database in tests."""
    with psycopg.connect(TEST_URI, autocommit=True) as c:
        c.execute(
            "truncate goals, entries, binary_habit_records, quantity_habit_records, "
            "milestone_records restart identity cascade"
        )
        yield c


@pytest.fixture(autouse=True)
def _fake_signing_keys(monkeypatch):
    """Verify tokens against the test key pair, never fetching real keys."""
    from tests.tokens import PUBLIC_KEY

    monkeypatch.setattr("backend.auth._signing_key", lambda token: PUBLIC_KEY)


@pytest.fixture
def anon_client():
    """A client with no login token. Needs no database."""
    from fastapi.testclient import TestClient

    from backend.main import app

    return TestClient(app)


@pytest.fixture
def client(conn):
    """A client logged in as the owner, with a clean test database."""
    from fastapi.testclient import TestClient

    from backend.main import app
    from tests.tokens import bearer, make_token

    return TestClient(app, headers=bearer(make_token()))
