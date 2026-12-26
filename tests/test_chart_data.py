import pytest

from tests.test_goals import BINARY, MILESTONE, QUANTITY

# Four consecutive weeks (Mondays).
W1, W2, W3, W4 = "2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07"

DAYS_A = [True, True, False, False, True, False, False]
DAYS_B = [True] * 7


@pytest.fixture
def goals(client):
    """Goal 1 binary habit, 2 quantity habit, 3 milestone."""
    for body in (BINARY, QUANTITY, MILESTONE):
        assert client.post("/goals", json=body).status_code == 201


def save(client, week, goals):
    response = client.patch(f"/entries/{week}", json={"goals": goals})
    assert response.status_code == 200
    assert all(g["result"] == "saved" for g in response.json()["goals"].values())


@pytest.fixture
def history(client, goals):
    """Weeks W1, W2, W4 saved for every goal; W3 saved for the quantity habit
    only. (So the binary habit and milestone have a gap at W3.)"""
    save(client, W1, {
        "1": {"days": DAYS_A, "note": "private note"},
        "2": {"weekly_average": 6000, "note": "private note"},
        "3": {"status": "progress", "description": "started", "next_steps": "book venue"},
    })
    save(client, W2, {
        "1": {"days": DAYS_B},
        "2": {"weekly_average": 9500.5},
        "3": {"status": "no_progress"},
    })
    save(client, W3, {"2": {"weekly_average": 7000}})
    save(client, W4, {
        "1": {"days": DAYS_A},
        "2": {"weekly_average": 12000},
        "3": {"status": "blocked", "description": "waiting"},
    })


def weeks_of(response, goal_id):
    return [w["week_start"] for w in response.json()["goals"][str(goal_id)]["weeks"]]


# --- shape -------------------------------------------------------------------


def test_no_goals_gives_an_empty_result(client):
    response = client.get("/chart-data")
    assert response.status_code == 200
    assert response.json() == {"goals": {}}


def test_goal_with_no_records_has_an_empty_week_list(client, goals):
    body = client.get("/chart-data").json()
    assert body["goals"]["2"] == {"type": "quantity_habit", "weeks": []}


def test_each_type_returns_its_own_fields_and_no_notes(client, history):
    goals = client.get("/chart-data").json()["goals"]

    assert goals["1"]["type"] == "binary_habit"
    assert goals["1"]["weeks"][0] == {"week_start": W1, "days": DAYS_A}

    assert goals["2"]["type"] == "quantity_habit"
    assert goals["2"]["weeks"][0] == {"week_start": W1, "weekly_average": 6000.0}
    assert goals["2"]["weeks"][1]["weekly_average"] == 9500.5

    assert goals["3"]["type"] == "milestone"
    assert goals["3"]["weeks"][0] == {
        "week_start": W1,
        "status": "progress",
        "description": "started",
        "next_steps": "book venue",
    }
    assert goals["3"]["weeks"][1] == {
        "week_start": W2,
        "status": "no_progress",
        "description": None,
        "next_steps": None,
    }
    assert "private note" not in client.get("/chart-data").text


def test_weeks_come_oldest_first_whatever_the_save_order(client, goals):
    for week in (W3, W1, W4, W2):
        save(client, week, {"2": {"weekly_average": 1}})
    assert weeks_of(client.get("/chart-data"), 2) == [W1, W2, W3, W4]


def test_missing_weeks_are_gaps_not_zeros(client, history):
    response = client.get("/chart-data")
    assert weeks_of(response, 1) == [W1, W2, W4]  # nothing for W3
    assert weeks_of(response, 3) == [W1, W2, W4]
    assert weeks_of(response, 2) == [W1, W2, W3, W4]


# --- choosing goals ----------------------------------------------------------


def test_goals_can_be_chosen(client, history):
    body = client.get("/chart-data?goals=2&goals=3").json()
    assert set(body["goals"]) == {"2", "3"}


def test_one_goal(client, history):
    body = client.get("/chart-data?goals=1").json()
    assert set(body["goals"]) == {"1"}
    assert len(body["goals"]["1"]["weeks"]) == 3


def test_unknown_goal_ids_come_back_empty_without_failing(client, history):
    body = client.get("/chart-data?goals=2&goals=999").json()
    assert body["goals"]["999"] == {"type": None, "weeks": []}
    assert len(body["goals"]["2"]["weeks"]) == 4


def test_duplicate_goal_ids_are_returned_once(client, history):
    body = client.get("/chart-data?goals=2&goals=2").json()
    assert list(body["goals"]) == ["2"]
    assert len(body["goals"]["2"]["weeks"]) == 4


def test_non_numeric_goal_id_is_422(client, history):
    assert client.get("/chart-data?goals=abc").status_code == 422


# --- time range --------------------------------------------------------------


def test_any_date_in_a_week_counts_as_that_week_and_both_ends_are_inclusive(client, history):
    # Thursday of W2 through Sunday of W3 -> W2 and W3 included, W1 and W4 not.
    response = client.get("/chart-data?goals=2&from=2026-11-26&to=2026-12-06")
    assert weeks_of(response, 2) == [W2, W3]


def test_the_range_applies_to_every_type(client, history):
    response = client.get("/chart-data?from=2026-11-23&to=2026-12-01")
    assert weeks_of(response, 1) == [W2]  # W3 is a gap for goal 1
    assert weeks_of(response, 2) == [W2, W3]
    assert weeks_of(response, 3) == [W2]


def test_from_alone_has_no_upper_limit(client, history):
    assert weeks_of(client.get("/chart-data?from=2026-11-30"), 2) == [W3, W4]


def test_to_alone_has_no_lower_limit(client, history):
    assert weeks_of(client.get("/chart-data?to=2026-11-24"), 2) == [W1, W2]


def test_a_range_with_no_records_is_empty(client, history):
    response = client.get("/chart-data?from=2025-01-01&to=2025-12-31")
    assert response.status_code == 200
    assert all(g["weeks"] == [] for g in response.json()["goals"].values())


def test_single_week_range(client, history):
    assert weeks_of(client.get("/chart-data?from=2026-12-07&to=2026-12-07"), 2) == [W4]


def test_from_after_to_is_422(client, history):
    assert client.get("/chart-data?from=2026-12-07&to=2026-11-16").status_code == 422


def test_bad_dates_are_422(client):
    assert client.get("/chart-data?from=yesterday").status_code == 422
    assert client.get("/chart-data?to=2026-13-01").status_code == 422


# --- stays in step with edits (nothing is stored twice) ----------------------


def test_edits_and_clears_show_up_immediately(client, history):
    save(client, W2, {"2": {"weekly_average": 1234}})
    client.patch(f"/entries/{W1}", json={"goals": {"2": None}})
    response = client.get("/chart-data?goals=2").json()
    assert [(w["week_start"], w["weekly_average"]) for w in response["goals"]["2"]["weeks"]] == [
        (W2, 1234.0),
        (W3, 7000.0),
        (W4, 12000.0),
    ]
