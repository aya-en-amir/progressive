import os
import subprocess
import sys
from datetime import date, timedelta
from pathlib import Path

from scripts.seed_dev_data import PREFIX, WEEKS, SeedRefused, seed, week_starts
from tests.test_goals import BINARY

import pytest

TODAY = date(2026, 12, 26)  # a Saturday
ROOT = Path(__file__).resolve().parent.parent


def chart(client):
    return client.get("/chart-data").json()["goals"]


def goals_by_name(client):
    return {g["name"]: g for g in client.get("/goals").json()}


def streak(client, name):
    """Consecutive hit weeks ending at the newest week; a gap breaks it.
    (The same rule the frontend will use.)"""
    goal = goals_by_name(client)[name]
    weeks = chart(client)[str(goal["id"])]["weeks"]
    newest = week_starts(TODAY)[-1]
    by_week = {w["week_start"]: w for w in weeks}
    count, monday = 0, newest
    while monday.isoformat() in by_week:
        week = by_week[monday.isoformat()]
        if goal["type"] == "binary_habit":
            hit = sum(week["days"]) >= goal["target_days_per_week"]
        else:
            hit = week["weekly_average"] >= goal["target_value"]
        if not hit:
            break
        count += 1
        monday -= timedelta(days=7)
    return count


def test_week_window_ends_last_week_and_is_all_mondays():
    weeks = week_starts(TODAY)
    assert len(weeks) == WEEKS
    assert weeks[-1] == date(2026, 12, 14)  # the Monday before this week's Monday
    assert all(w.weekday() == 0 for w in weeks)
    assert weeks == sorted(weeks)


def test_seeds_two_goals_of_each_type_all_prefixed(client):
    assert seed(client, today=TODAY) == {"goals": 6, "weeks": WEEKS}
    goals = client.get("/goals").json()
    assert all(g["name"].startswith(PREFIX) for g in goals)
    types = [g["type"] for g in goals]
    assert {t: types.count(t) for t in set(types)} == {
        "binary_habit": 2,
        "quantity_habit": 2,
        "milestone": 2,
    }


def test_every_goal_has_a_gap_but_plenty_of_weeks(client):
    seed(client, today=TODAY)
    for series in chart(client).values():
        assert 12 <= len(series["weeks"]) < WEEKS


def test_quantity_habits_are_on_very_different_scales(client):
    seed(client, today=TODAY)
    by_name = goals_by_name(client)
    steps = chart(client)[str(by_name["test_Steps"]["id"])]["weeks"]
    meditation = chart(client)[str(by_name["test_Meditation"]["id"])]["weeks"]
    assert max(w["weekly_average"] for w in steps) > 10000
    assert max(w["weekly_average"] for w in meditation) < 40


def test_each_habit_ends_on_a_streak(client):
    seed(client, today=TODAY)
    assert streak(client, "test_Gym") == 7  # one short of its target of 8
    assert streak(client, "test_Reading") == 3
    assert streak(client, "test_Steps") == 4
    assert streak(client, "test_Meditation") == 4


def test_milestones_show_a_mix_of_statuses(client):
    seed(client, today=TODAY)
    for name in ("test_Run a 5k", "test_Grad school"):
        weeks = chart(client)[str(goals_by_name(client)[name]["id"])]["weeks"]
        assert {"progress", "no_progress"} <= {w["status"] for w in weeks}
    grad = chart(client)[str(goals_by_name(client)["test_Grad school"]["id"])]["weeks"]
    assert "blocked" in {w["status"] for w in grad}


def test_goal_years_are_relative_to_today(client):
    seed(client, today=TODAY)
    grad = goals_by_name(client)["test_Grad school"]
    assert (grad["start_year"], grad["end_year"]) == (2028, 2030)


def test_refuses_when_real_goals_exist_and_creates_nothing(client, conn):
    client.post("/goals", json=BINARY)  # a "real" goal: no test_ prefix
    with pytest.raises(SeedRefused, match="real data"):
        seed(client, today=TODAY)
    assert conn.execute("select count(*) from goals").fetchone()[0] == 1
    assert conn.execute("select count(*) from entries").fetchone()[0] == 0


def test_refuses_to_seed_twice_and_makes_no_duplicates(client, conn):
    seed(client, today=TODAY)
    with pytest.raises(SeedRefused, match="already has"):
        seed(client, today=TODAY)
    assert conn.execute("select count(*) from goals").fetchone()[0] == 6


def test_a_mix_of_real_and_test_goals_is_refused(client, conn):
    seed(client, today=TODAY)
    client.post("/goals", json=BINARY)
    with pytest.raises(SeedRefused):
        seed(client, today=TODAY)
    assert conn.execute("select count(*) from goals").fetchone()[0] == 7


# --- ENV_FILE ----------------------------------------------------------------

BACKEND_LOADER = "import backend.db, os; print(os.environ.get('SEED_TEST_MARKER'))"
SCRIPT_LOADER = (
    "import scripts.seed_dev_data as s, os; s.load_env(); "
    "print(os.environ.get('SEED_TEST_MARKER'))"
)


def read_marker(code, tmp_path, env_file_text=None, ambient=None, use_env_file=True):
    """Run `code` in a fresh process and return the marker setting it sees."""
    env = {k: v for k, v in os.environ.items() if k not in ("SEED_TEST_MARKER", "ENV_FILE")}
    if env_file_text is not None and use_env_file:
        path = tmp_path / "dev.env"
        path.write_text(env_file_text)
        env["ENV_FILE"] = str(path)
    if ambient is not None:
        env["SEED_TEST_MARKER"] = ambient
    result = subprocess.run(
        [sys.executable, "-c", code], cwd=ROOT, env=env, capture_output=True, text=True
    )
    assert result.returncode == 0, result.stderr
    return result.stdout.strip()


@pytest.mark.parametrize("code", [BACKEND_LOADER, SCRIPT_LOADER], ids=["backend", "script"])
class TestEnvFile:
    def test_the_named_file_is_loaded(self, code, tmp_path):
        assert read_marker(code, tmp_path, "SEED_TEST_MARKER=from-file\n") == "from-file"

    def test_the_named_file_beats_a_leftover_terminal_variable(self, code, tmp_path):
        # The bug this guards against: a stale SUPABASE_URL in the shell
        # silently winning over the file you named.
        value = read_marker(code, tmp_path, "SEED_TEST_MARKER=from-file\n", ambient="stale-shell")
        assert value == "from-file"

    def test_variables_the_file_does_not_define_are_left_alone(self, code, tmp_path):
        value = read_marker(code, tmp_path, "OTHER_SETTING=1\n", ambient="kept")
        assert value == "kept"

    def test_without_env_file_the_terminal_wins_over_dotenv(self, code, tmp_path):
        # The default .env must not override the environment (the tests and
        # deployments rely on that).
        value = read_marker(code, tmp_path, ambient="from-terminal", use_env_file=False)
        assert value == "from-terminal"
