import psycopg
import pytest

from tests.test_goals import BINARY, MILESTONE, QUANTITY

WEEK = "2026-12-07"  # a Monday
THURSDAY = "2026-12-10"  # same week
NEXT_MONDAY = "2026-12-14"

GYM_DAYS = [True, False, True, False, True, True, False]


@pytest.fixture
def goals(client):
    """Three goals, ids 1 (binary), 2 (quantity), 3 (milestone)."""
    for body in (BINARY, QUANTITY, MILESTONE):
        assert client.post("/goals", json=body).status_code == 201
    return {"gym": 1, "steps": 2, "grad": 3}


def full_slip():
    return {
        "general_notes": "Focus on sleep",
        "goals": {
            "1": {"days": GYM_DAYS, "note": "good week"},
            "2": {"weekly_average": 8500, "note": "meh"},
            "3": {"status": "blocked", "description": "waiting", "next_steps": "email"},
        },
    }


def count(conn, table):
    return conn.execute(f"select count(*) from {table}").fetchone()[0]


def all_records(conn):
    return sum(
        count(conn, t)
        for t in ("binary_habit_records", "quantity_habit_records", "milestone_records")
    )


# --- reading -----------------------------------------------------------------


def test_list_weeks_starts_empty(client):
    assert client.get("/entries").json() == []


def test_empty_week_is_200_with_nothing_in_it(client):
    response = client.get(f"/entries/{THURSDAY}")
    assert response.status_code == 200
    assert response.json() == {"week_start": WEEK, "general_notes": None, "records": {}}


def test_bad_date_is_422(client):
    assert client.get("/entries/not-a-date").status_code == 422
    assert client.patch("/entries/2026-13-45", json={}).status_code == 422


# --- saving ------------------------------------------------------------------


def test_save_all_three_types_and_read_them_back(client, goals):
    response = client.patch(f"/entries/{WEEK}", json=full_slip())
    assert response.status_code == 200
    body = response.json()
    assert body["week_start"] == WEEK
    assert body["general_notes"] == "saved"
    assert {k: v["result"] for k, v in body["goals"].items()} == {
        "1": "saved",
        "2": "saved",
        "3": "saved",
    }

    week = client.get(f"/entries/{WEEK}").json()
    assert week["general_notes"] == "Focus on sleep"
    assert week["records"]["1"] == {"type": "binary_habit", "days": GYM_DAYS, "note": "good week"}
    assert week["records"]["2"] == {"type": "quantity_habit", "weekly_average": 8500.0, "note": "meh"}
    assert week["records"]["3"] == {
        "type": "milestone",
        "status": "blocked",
        "description": "waiting",
        "next_steps": "email",
    }


def test_any_day_of_the_week_saves_to_that_weeks_monday(client, conn, goals):
    client.patch(f"/entries/{THURSDAY}", json={"goals": {"1": {"days": GYM_DAYS}}})
    client.patch(f"/entries/{WEEK}", json={"goals": {"2": {"weekly_average": 1}}})
    weeks = conn.execute("select week_start from entries").fetchall()
    assert [str(w[0]) for w in weeks] == [WEEK]  # one entry, not two
    assert set(client.get(f"/entries/{WEEK}").json()["records"]) == {"1", "2"}


def test_a_new_week_is_a_separate_entry(client, goals):
    client.patch(f"/entries/{WEEK}", json={"goals": {"1": {"days": GYM_DAYS}}})
    client.patch(f"/entries/{NEXT_MONDAY}", json={"goals": {"1": {"days": [True] * 7}}})
    assert [w["week_start"] for w in client.get("/entries").json()] == [NEXT_MONDAY, WEEK]
    assert client.get(f"/entries/{WEEK}").json()["records"]["1"]["days"] == GYM_DAYS


def test_editing_overwrites_and_omitted_goals_are_untouched(client, goals):
    client.patch(f"/entries/{WEEK}", json=full_slip())
    client.patch(f"/entries/{WEEK}", json={"goals": {"2": {"weekly_average": 12000}}})
    records = client.get(f"/entries/{WEEK}").json()["records"]
    assert records["2"] == {"type": "quantity_habit", "weekly_average": 12000.0, "note": None}
    assert records["1"]["days"] == GYM_DAYS  # not mentioned, not changed
    assert records["3"]["status"] == "blocked"


def test_null_clears_a_goals_record(client, conn, goals):
    client.patch(f"/entries/{WEEK}", json=full_slip())
    response = client.patch(f"/entries/{WEEK}", json={"goals": {"1": None}})
    assert response.json()["goals"]["1"]["result"] == "cleared"
    records = client.get(f"/entries/{WEEK}").json()["records"]
    assert set(records) == {"2", "3"}
    assert count(conn, "entries") == 1  # the entry itself stays


def test_clearing_in_a_week_with_no_entry_creates_nothing(client, conn, goals):
    response = client.patch(f"/entries/{WEEK}", json={"goals": {"1": None}})
    assert response.json()["goals"]["1"]["result"] == "cleared"
    assert count(conn, "entries") == 0


def test_empty_request_changes_and_creates_nothing(client, conn, goals):
    response = client.patch(f"/entries/{WEEK}", json={})
    assert response.status_code == 200
    assert response.json()["general_notes"] == "unchanged"
    assert count(conn, "entries") == 0


# --- general notes -----------------------------------------------------------


def test_general_notes_can_be_saved_alone(client, conn, goals):
    response = client.patch(f"/entries/{WEEK}", json={"general_notes": "Rest more"})
    assert response.json()["general_notes"] == "saved"
    assert client.get(f"/entries/{WEEK}").json()["general_notes"] == "Rest more"
    assert count(conn, "entries") == 1


def test_general_notes_omitted_means_unchanged_and_null_clears(client, goals):
    client.patch(f"/entries/{WEEK}", json={"general_notes": "Rest more"})
    response = client.patch(f"/entries/{WEEK}", json={"goals": {"1": {"days": GYM_DAYS}}})
    assert response.json()["general_notes"] == "unchanged"
    assert client.get(f"/entries/{WEEK}").json()["general_notes"] == "Rest more"
    response = client.patch(f"/entries/{WEEK}", json={"general_notes": None})
    assert response.json()["general_notes"] == "cleared"
    assert client.get(f"/entries/{WEEK}").json()["general_notes"] is None


# --- one bad goal fails alone ------------------------------------------------


@pytest.mark.parametrize(
    "goal_id, value",
    [
        ("999", {"days": GYM_DAYS}),  # unknown goal
        ("999", None),  # clearing an unknown goal
        ("1", {"days": [True] * 5}),  # five days, not seven
        ("1", {"days": [1, 0, 1, 0, 1, 1, 0]}),  # not real booleans
        ("1", {"days": GYM_DAYS, "colour": "red"}),  # unknown field
        ("1", {"weekly_average": 5}),  # a quantity record for a binary habit
        ("2", {"days": GYM_DAYS}),  # a binary record for a quantity habit
        ("2", {"weekly_average": "lots"}),
        ("2", {"weekly_average": True}),
        ("3", {"status": "maybe"}),
        ("3", {"status": "progress", "note": "milestones have no note field"}),
        ("3", "progress"),  # not an object
        ("1", {"days": GYM_DAYS, "note": "a\u0000b"}),  # NUL character
    ],
)
def test_invalid_goal_fails_and_the_valid_ones_still_save(client, conn, goals, goal_id, value):
    # A different, valid goal rides along in the same request.
    if goal_id == "3":
        companion, companion_value = "2", {"weekly_average": 9000}
    else:
        companion, companion_value = "3", {"status": "progress"}
    response = client.patch(
        f"/entries/{WEEK}",
        json={"goals": {goal_id: value, companion: companion_value}},
    )
    assert response.status_code == 200
    results = response.json()["goals"]
    assert results[goal_id]["result"] == "failed"
    assert results[goal_id]["message"]
    assert results[companion]["result"] == "saved"
    assert set(client.get(f"/entries/{WEEK}").json()["records"]) == {companion}


def test_a_request_with_only_failed_goals_creates_no_entry(client, conn, goals):
    response = client.patch(f"/entries/{WEEK}", json={"goals": {"1": {"days": [True]}}})
    assert response.json()["goals"]["1"]["result"] == "failed"
    assert count(conn, "entries") == 0


def test_failed_edit_leaves_the_saved_record_alone(client, goals):
    client.patch(f"/entries/{WEEK}", json={"goals": {"1": {"days": GYM_DAYS, "note": "x"}}})
    client.patch(f"/entries/{WEEK}", json={"goals": {"1": {"days": [True]}}})
    record = client.get(f"/entries/{WEEK}").json()["records"]["1"]
    assert record["days"] == GYM_DAYS and record["note"] == "x"


@pytest.mark.parametrize(
    "body",
    [
        {"goals": {"abc": None}},  # key is not a goal id
        {"goals": [1, 2]},  # goals must be an object
        {"colour": "red"},  # unknown top-level field
        {"general_notes": "a\u0000b"},
    ],
)
def test_malformed_requests_are_rejected_whole(client, conn, goals, body):
    assert client.patch(f"/entries/{WEEK}", json=body).status_code == 422
    assert count(conn, "entries") == 0


# --- the transaction ---------------------------------------------------------


def test_a_database_problem_saves_nothing_at_all(client, conn, goals, monkeypatch):
    """Goal 1 is written first; the milestone write then fails. All of it
    must roll back, including the new entry row."""
    real_execute = psycopg.Connection.execute

    def failing_execute(self, query, *args, **kwargs):
        if "insert into milestone_records" in str(query):
            raise psycopg.OperationalError("simulated lost connection")
        return real_execute(self, query, *args, **kwargs)

    with monkeypatch.context() as patch:
        patch.setattr(psycopg.Connection, "execute", failing_execute)
        response = client.patch(f"/entries/{WEEK}", json=full_slip())

    assert response.status_code == 500
    assert "lost connection" not in response.text  # no details leaked
    assert count(conn, "entries") == 0
    assert all_records(conn) == 0
    assert client.get(f"/entries/{WEEK}").json()["records"] == {}
