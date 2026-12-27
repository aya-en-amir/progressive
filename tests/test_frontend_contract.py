"""The exact requests the React pages send, replayed against the real backend.

The frontend tests use a mocked API, so these check the other half: that the
backend accepts the bodies the entry slip and all-weeks editor build, and
returns what the grid, charts and slip read.
"""

import pytest

from tests.test_goals import BINARY, MILESTONE, QUANTITY

SUNDAY = "2026-12-27"  # the slip sends TODAY's date, not the Monday
MONDAY = "2026-12-21"
DAYS = [True, True, False, False, False, False, False]


@pytest.fixture
def goals(client):
    for body in (BINARY, QUANTITY, MILESTONE):
        assert client.post("/goals", json=body).status_code == 201


def test_slip_loads_an_empty_current_week(client, goals):
    week = client.get(f"/entries/{SUNDAY}").json()
    assert week == {"week_start": MONDAY, "general_notes": None, "records": {}}


def test_slip_saves_only_what_changed_then_reloads_it(client, goals):
    # first save: one quantity goal only, goals keyed by id
    r = client.patch(f"/entries/{SUNDAY}", json={"goals": {"2": {"weekly_average": 9000, "note": None}}})
    assert r.status_code == 200 and r.json()["goals"]["2"]["result"] == "saved"
    # second save: milestone with empty texts as null, plus notes
    body = {
        "general_notes": "hello",
        "goals": {"3": {"status": "progress", "description": None, "next_steps": None}},
    }
    r = client.patch(f"/entries/{SUNDAY}", json=body)
    assert r.json()["general_notes"] == "saved"
    week = client.get(f"/entries/{SUNDAY}").json()
    assert week["week_start"] == MONDAY and week["general_notes"] == "hello"
    assert week["records"]["2"]["weekly_average"] == 9000
    assert week["records"]["3"]["status"] == "progress"


def test_failed_goal_is_reported_and_the_others_still_save(client, goals):
    body = {"goals": {"1": {"days": DAYS, "note": None}, "3": {"status": "bad"}}}
    r = client.patch(f"/entries/{SUNDAY}", json=body).json()
    assert r["goals"]["1"]["result"] == "saved"
    assert r["goals"]["3"]["result"] == "failed" and r["goals"]["3"]["message"]
    assert list(client.get(f"/entries/{SUNDAY}").json()["records"]) == ["1"]


def test_clear_button_sends_null_and_deletes_the_record(client, goals):
    client.patch(f"/entries/{SUNDAY}", json={"goals": {"1": {"days": DAYS, "note": "x"}}})
    r = client.patch(f"/entries/{SUNDAY}", json={"goals": {"1": None}}).json()
    assert r["goals"]["1"]["result"] == "cleared"
    assert client.get(f"/entries/{SUNDAY}").json()["records"] == {}


def test_all_weeks_editor_edits_an_old_week_and_its_notes(client, goals):
    old = "2026-03-04"  # a Wednesday; its Monday is 2026-03-02
    client.patch(f"/entries/{old}", json={"goals": {"2": {"weekly_average": 1, "note": None}}})
    # notes only, with an empty goals object (what the notes cell sends)
    r = client.patch(f"/entries/{old}", json={"goals": {}, "general_notes": "old note"})
    assert r.status_code == 200 and r.json()["general_notes"] == "saved"
    assert {w["week_start"]: w["general_notes"] for w in client.get("/entries").json()} == {
        "2026-03-02": "old note"
    }
    # clearing the notes sends null
    client.patch(f"/entries/{old}", json={"goals": {}, "general_notes": None})
    assert client.get(f"/entries/{old}").json()["general_notes"] is None


def test_grid_reads_every_goal_incl_paused_and_completed_with_no_from(client, goals):
    client.patch(f"/goals/2", json={"status": "paused"})
    client.patch(f"/entries/{SUNDAY}", json={"goals": {"2": {"weekly_average": 5, "note": None}}})
    client.patch(f"/entries/{SUNDAY}", json={"goals": {"1": {"days": DAYS, "note": None}}})
    data = client.get("/chart-data?goals=1&goals=2&goals=3").json()["goals"]
    assert data["1"]["weeks"][0]["days"] == DAYS
    assert data["2"]["weeks"][0]["weekly_average"] == 5
    assert data["3"] == {"type": "milestone", "weeks": []}


def test_overdue_prompt_changes(client, goals):
    # new end year, then completed / paused: the three bodies the prompt sends
    assert client.patch("/goals/3", json={"end_year": 2031}).json()["end_year"] == 2031
    assert client.patch("/goals/3", json={"status": "completed"}).json()["status"] == "completed"
    assert client.patch("/goals/1", json={"status": "paused"}).json()["status"] == "paused"
    # a year before the start year is refused with a JSON list of messages
    start = client.get("/goals").json()[0]["start_year"]
    r = client.patch("/goals/2", json={"end_year": start - 1})
    assert r.status_code == 422
    assert "end_year" in r.json()["detail"][0]["msg"]
