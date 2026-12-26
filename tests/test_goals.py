import pytest

BINARY = {
    "name": "Gym",
    "type": "binary_habit",
    "start_year": 2026,
    "end_year": 2026,
    "target_days_per_week": 4,
    "target_streak": 8,
}
QUANTITY = {
    "name": "Steps",
    "type": "quantity_habit",
    "start_year": 2026,
    "end_year": 2027,
    "target_value": 10000,
    "unit": "steps",
    "target_streak": 8,
}
MILESTONE = {
    "name": "Grad school",
    "type": "milestone",
    "start_year": 2027,
    "end_year": 2029,
}


def goal_count(conn):
    return conn.execute("select count(*) from goals").fetchone()[0]


# --- listing and creating ---------------------------------------------------


def test_list_is_empty_at_first(client):
    response = client.get("/goals")
    assert response.status_code == 200
    assert response.json() == []


@pytest.mark.parametrize("body", [BINARY, QUANTITY, MILESTONE])
def test_create_each_type(client, body):
    response = client.post("/goals", json=body)
    assert response.status_code == 201
    goal = response.json()
    assert goal["id"] == 1
    assert goal["status"] == "active"
    for field, value in body.items():
        assert goal[field] == value


def test_created_goals_are_listed_in_order(client):
    client.post("/goals", json=BINARY)
    client.post("/goals", json=MILESTONE)
    names = [g["name"] for g in client.get("/goals").json()]
    assert names == ["Gym", "Grad school"]


def test_name_is_trimmed(client):
    response = client.post("/goals", json={**MILESTONE, "name": "  Run a 5k  "})
    assert response.json()["name"] == "Run a 5k"


@pytest.mark.parametrize(
    "bad",
    [
        {**MILESTONE, "name": "   "},  # blank name
        {**MILESTONE, "type": "wish"},  # unknown type
        {**MILESTONE, "end_year": 2025},  # end before start
        {**MILESTONE, "target_value": 5},  # milestone with a habit target
        {**MILESTONE, "target_streak": 3},  # milestone with a streak
        {**{k: v for k, v in BINARY.items() if k != "target_days_per_week"}},
        {**{k: v for k, v in BINARY.items() if k != "target_streak"}},
        {**BINARY, "target_days_per_week": 8},  # more days than a week
        {**BINARY, "target_days_per_week": 0},
        {**BINARY, "unit": "steps"},  # binary habit with a unit
        {**{k: v for k, v in QUANTITY.items() if k != "unit"}},
        {**{k: v for k, v in QUANTITY.items() if k != "target_value"}},
        {**QUANTITY, "target_days_per_week": 3},
        {**BINARY, "status": "archived"},  # unknown status
        {**MILESTONE, "colour": "red"},  # unknown field
    ],
)
def test_invalid_goals_are_rejected_before_the_database(client, conn, bad):
    response = client.post("/goals", json=bad)
    assert response.status_code == 422
    assert goal_count(conn) == 0


# --- editing -----------------------------------------------------------------


def test_edit_only_changes_fields_sent(client):
    client.post("/goals", json=QUANTITY)
    response = client.patch("/goals/1", json={"name": "Daily steps"})
    assert response.status_code == 200
    goal = response.json()
    assert goal["name"] == "Daily steps"
    assert goal["target_value"] == 10000
    assert goal["unit"] == "steps"
    assert goal["end_year"] == 2027


def test_edit_persists(client):
    client.post("/goals", json=BINARY)
    client.patch("/goals/1", json={"target_days_per_week": 5})
    assert client.get("/goals").json()[0]["target_days_per_week"] == 5


@pytest.mark.parametrize("status", ["paused", "completed", "active"])
def test_change_status(client, status):
    client.post("/goals", json=MILESTONE)
    response = client.patch("/goals/1", json={"status": status})
    assert response.status_code == 200
    assert response.json()["status"] == status


def test_set_a_new_deadline(client):
    client.post("/goals", json=MILESTONE)
    response = client.patch("/goals/1", json={"start_year": 2028, "end_year": 2031})
    assert response.status_code == 200
    assert (response.json()["start_year"], response.json()["end_year"]) == (2028, 2031)


def test_type_cannot_be_changed(client):
    client.post("/goals", json=MILESTONE)
    response = client.patch("/goals/1", json={"type": "binary_habit"})
    assert response.status_code == 422
    assert client.get("/goals").json()[0]["type"] == "milestone"


@pytest.mark.parametrize(
    "changes",
    [
        {"end_year": 2000},  # before the existing start year
        {"start_year": 2040},  # after the existing end year
        {"name": None},
        {"target_value": 5},  # milestone has no targets
        {"status": "archived"},
    ],
)
def test_invalid_edits_are_rejected_and_change_nothing(client, changes):
    client.post("/goals", json=MILESTONE)
    response = client.patch("/goals/1", json=changes)
    assert response.status_code == 422
    assert client.get("/goals").json()[0]["end_year"] == 2029
    assert client.get("/goals").json()[0]["name"] == "Grad school"


def test_edit_that_breaks_the_types_rules_is_rejected(client):
    client.post("/goals", json=BINARY)
    # Removing a binary habit's required target must fail.
    assert client.patch("/goals/1", json={"target_days_per_week": None}).status_code == 422


def test_editing_a_missing_goal_is_404(client):
    assert client.patch("/goals/999", json={"name": "x"}).status_code == 404


def test_empty_edit_changes_nothing(client):
    client.post("/goals", json=BINARY)
    response = client.patch("/goals/1", json={})
    assert response.status_code == 200
    assert response.json()["name"] == "Gym"
