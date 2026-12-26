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

# Settings come from .env, or from the file named by ENV_FILE (for example
# ENV_FILE=.env.dev to point the backend at a development project).
#
# - With ENV_FILE set, that file WINS over variables already set in the
#   terminal: naming a file explicitly must mean what it says, so a leftover
#   SUPABASE_URL in the shell can't silently mix projects.
#   (A variable the file does not define is left as it is.)
# - Without ENV_FILE, .env does NOT override the environment. The tests rely
#   on that to point the app at a throwaway database.
_env_file = os.environ.get("ENV_FILE") or None
load_dotenv(_env_file, override=_env_file is not None)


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
