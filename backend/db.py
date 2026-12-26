"""Database connection.

The connection string (SUPABASE_URI) is read from the environment or the
project's .env file. It is a secret: it stays on the backend and is never
printed, logged, or sent to the browser.
"""

import os
from collections.abc import Iterator

import psycopg
from dotenv import load_dotenv
from psycopg.rows import dict_row

# Reads .env without overriding variables already set in the environment
# (the tests rely on that to point the app at a throwaway database).
load_dotenv()


def get_conn() -> Iterator[psycopg.Connection]:
    """FastAPI dependency: one connection per request, always closed.

    Routes call conn.commit() themselves after writing, so a write is saved
    before the response is sent.
    """
    uri = os.environ.get("SUPABASE_URI")
    if not uri:
        # Deliberately generic: never include connection details in errors.
        raise RuntimeError("SUPABASE_URI is not set (see .env).")
    conn = psycopg.connect(uri, row_factory=dict_row)
    try:
        yield conn
    finally:
        conn.close()
