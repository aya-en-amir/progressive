"""ENV_FILE: name a different settings file (e.g. .env.dev) for the backend."""

import os
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
LOADER = "import backend.db, os; print(os.environ.get('ENV_TEST_MARKER'))"


def read_marker(tmp_path, env_file_text=None, ambient=None, use_env_file=True):
    """Run the backend's settings loader in a fresh process; return the marker it sees."""
    env = {k: v for k, v in os.environ.items() if k not in ("ENV_TEST_MARKER", "ENV_FILE")}
    if env_file_text is not None and use_env_file:
        path = tmp_path / "dev.env"
        path.write_text(env_file_text)
        env["ENV_FILE"] = str(path)
    if ambient is not None:
        env["ENV_TEST_MARKER"] = ambient
    result = subprocess.run(
        [sys.executable, "-c", LOADER], cwd=ROOT, env=env, capture_output=True, text=True
    )
    assert result.returncode == 0, result.stderr
    return result.stdout.strip()


def test_the_named_file_is_loaded(tmp_path):
    assert read_marker(tmp_path, "ENV_TEST_MARKER=from-file\n") == "from-file"


def test_the_named_file_beats_a_leftover_terminal_variable(tmp_path):
    # A stale SUPABASE_URL in the shell must not silently win over the file you named.
    assert read_marker(tmp_path, "ENV_TEST_MARKER=from-file\n", ambient="stale-shell") == "from-file"


def test_variables_the_file_does_not_define_are_left_alone(tmp_path):
    assert read_marker(tmp_path, "OTHER_SETTING=1\n", ambient="kept") == "kept"


def test_without_env_file_the_terminal_wins_over_dotenv(tmp_path):
    # The default .env must not override the environment (tests and deployments rely on that).
    assert read_marker(tmp_path, ambient="from-terminal", use_env_file=False) == "from-terminal"
