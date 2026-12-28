"""Deleting a goal hides it everywhere but erases nothing."""

from tests.test_goals import BINARY, MILESTONE, QUANTITY

WEEK = "2026-12-07"
DAYS = [True, True, False, False, False, False, False]


def make(client, body):
    return client.post("/goals", json=body).json()["id"]


def test_deleted_goal_disappears_from_the_list(client):
    keep, gone = make(client, BINARY), make(client, QUANTITY)
    assert client.delete(f"/goals/{gone}").status_code == 204
    assert [g["id"] for g in client.get("/goals").json()] == [keep]


def test_delete_keeps_the_goal_and_its_history_in_the_database(client, conn):
    gym = make(client, BINARY)
    client.patch(f"/entries/{WEEK}", json={"goals": {str(gym): {"days": DAYS, "note": "x"}}})
    client.delete(f"/goals/{gym}")
    row = conn.execute("select deleted_at from goals where id = %s", (gym,)).fetchone()
    assert row is not None and row[0] is not None  # still there, marked deleted
    assert conn.execute("select count(*) from binary_habit_records").fetchone()[0] == 1


def test_deleting_twice_or_an_unknown_goal_is_404(client):
    gym = make(client, BINARY)
    assert client.delete(f"/goals/{gym}").status_code == 204
    assert client.delete(f"/goals/{gym}").status_code == 404
    assert client.delete("/goals/9999").status_code == 404


def test_a_deleted_goal_cannot_be_edited(client):
    gym = make(client, BINARY)
    client.delete(f"/goals/{gym}")
    assert client.patch(f"/goals/{gym}", json={"status": "paused"}).status_code == 404


def test_entries_cannot_be_saved_for_a_deleted_goal(client, conn):
    gym, steps = make(client, BINARY), make(client, QUANTITY)
    client.delete(f"/goals/{gym}")
    body = {"goals": {str(gym): {"days": DAYS, "note": None}, str(steps): {"weekly_average": 5, "note": None}}}
    result = client.patch(f"/entries/{WEEK}", json=body).json()["goals"]
    assert result[str(gym)]["result"] == "failed"
    assert result[str(steps)]["result"] == "saved"
    assert conn.execute("select count(*) from binary_habit_records").fetchone()[0] == 0


def test_chart_data_treats_a_deleted_goal_as_unknown(client):
    gym = make(client, BINARY)
    client.patch(f"/entries/{WEEK}", json={"goals": {str(gym): {"days": DAYS, "note": None}}})
    client.delete(f"/goals/{gym}")
    data = client.get(f"/chart-data?goals={gym}").json()["goals"]
    assert data[str(gym)] == {"type": None, "weeks": []}
    assert client.get("/chart-data").json()["goals"] == {}


def test_other_goals_are_unaffected(client):
    a, b = make(client, MILESTONE), make(client, BINARY)
    client.delete(f"/goals/{a}")
    assert client.patch(f"/goals/{b}", json={"status": "paused"}).json()["status"] == "paused"
