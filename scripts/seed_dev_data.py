"""Fill a DEVELOPMENT database with fake goals and weeks of entries.

Goes through the real API, so it exercises your login too. The data is fixed
(not random) and dated relative to today, so charts look the same every run.

Before running:
  1. The backend is running against your DEV Supabase project, e.g.
         ENV_FILE=.env.dev APP_ENV=local .venv/bin/uvicorn backend.main:app
  2. Your dev settings file (.env.dev) has SUPABASE_URL, SUPABASE_ANON_KEY
     (the public "anon" key), and the usual backend settings.

Run it (it asks for your email and password; neither is saved or printed):
         ENV_FILE=.env.dev .venv/bin/python -m scripts.seed_dev_data

Safety: every goal it makes starts with "test_", and it REFUSES to run if the
database already holds any goal that doesn't start with "test_" (so it can't
be pointed at real data by mistake) or any "test_" goal (so it can't create
duplicates). There is no wipe command: to start over, recreate the dev
database's tables in its Supabase SQL editor.
"""

import argparse
import getpass
import os
import sys
from datetime import date, timedelta
from typing import Any, Optional

PREFIX = "test_"
WEEKS = 16  # oldest first; the newest is LAST week

# Per-week values, oldest first. None = no record that week (a gap).
GYM = [3, 4, 2, 5, 4, None, 4, 3, 3, 5, 4, 4, 5, 4, 4, 6]  # target 4/wk: ends on a 7-week streak
READING = [5, 6, 5, 7, 4, 3, None, 5, 2, 5, 6, 3, 4, 5, 5, 6]  # target 5/wk: ends on a 3-week streak
STEPS = [6200, 7400, None, 8800, 9100, 10400, 11200, 9700,
         12800, 10100, None, 8900, 10600, 11800, 10300, 12600]  # target 10,000
MEDITATION = [5, 8, 12, None, 15, 18, 22, 19,
              25, 28, 31, None, 24, 27, 35, 30]  # target 20 minutes
RUN = ["progress", "progress", "no_progress", None, "progress", "progress", "progress", "blocked",
       "no_progress", "progress", "progress", None, "progress", "progress", "progress", "progress"]
GRAD = ["no_progress", "no_progress", None, "no_progress", "blocked", "blocked", "no_progress", None,
        "progress", "no_progress", "no_progress", "blocked", None, "no_progress", "progress", "no_progress"]

DESCRIPTIONS = {
    "progress": "Made steady progress this week.",
    "no_progress": "Nothing moved this week.",
    "blocked": "Stuck waiting on something outside my control.",
}
NEXT_STEPS = {
    "progress": "Keep the momentum going.",
    "no_progress": "Pick one small step and do it early in the week.",
    "blocked": "Follow up and find a way around the blocker.",
}


class SeedRefused(Exception):
    """The database isn't in a state where seeding is safe."""


def day_flags(count: int, shift: int) -> list[bool]:
    """Seven booleans with exactly `count` true, spread by a week-dependent shift."""
    return [((day + shift) % 7) < count for day in range(7)]


def goal_definitions(year: int) -> list[dict[str, Any]]:
    """The six fake goals, each with its fixed per-week values."""
    return [
        {"body": {"name": f"{PREFIX}Gym", "type": "binary_habit", "start_year": year,
                  "end_year": year, "target_days_per_week": 4, "target_streak": 8},
         "weeks": GYM},
        {"body": {"name": f"{PREFIX}Reading", "type": "binary_habit", "start_year": year,
                  "end_year": year + 1, "target_days_per_week": 5, "target_streak": 6},
         "weeks": READING},
        {"body": {"name": f"{PREFIX}Steps", "type": "quantity_habit", "start_year": year,
                  "end_year": year, "target_value": 10000, "unit": "steps", "target_streak": 8},
         "weeks": STEPS},
        {"body": {"name": f"{PREFIX}Meditation", "type": "quantity_habit", "start_year": year,
                  "end_year": year + 1, "target_value": 20, "unit": "minutes", "target_streak": 6},
         "weeks": MEDITATION},
        {"body": {"name": f"{PREFIX}Run a 5k", "type": "milestone",
                  "start_year": year + 1, "end_year": year + 1},
         "weeks": RUN},
        {"body": {"name": f"{PREFIX}Grad school", "type": "milestone",
                  "start_year": year + 2, "end_year": year + 4},
         "weeks": GRAD},
    ]


def record_for(goal_type: str, value: Any, week_index: int) -> dict[str, Any]:
    if goal_type == "binary_habit":
        return {"days": day_flags(value, week_index), "note": f"{value} days this week"}
    if goal_type == "quantity_habit":
        return {"weekly_average": value}
    return {
        "status": value,
        "description": DESCRIPTIONS[value],
        "next_steps": NEXT_STEPS[value],
    }


def week_starts(today: date) -> list[date]:
    """WEEKS Mondays, oldest first, ending with last week's Monday."""
    this_monday = today - timedelta(days=today.weekday())
    last_monday = this_monday - timedelta(days=7)
    return [last_monday - timedelta(days=7 * (WEEKS - 1 - i)) for i in range(WEEKS)]


def seed(client, today: Optional[date] = None) -> dict[str, int]:
    """Create the fake goals and entries through the API.

    `client` is anything with get/post/patch returning responses with
    .status_code and .json() (an httpx.Client or a FastAPI TestClient).
    """
    today = today or date.today()

    existing = client.get("/goals")
    if existing.status_code != 200:
        raise SeedRefused(f"Could not list goals (HTTP {existing.status_code}).")
    names = [goal["name"] for goal in existing.json()]
    if any(not name.startswith(PREFIX) for name in names):
        raise SeedRefused(
            "This database already has goals that don't start with "
            f"'{PREFIX}', so it may be your real data. Nothing was created."
        )
    if names:
        raise SeedRefused(
            f"This database already has '{PREFIX}' goals. Recreate the dev "
            "tables to start over. Nothing was created."
        )

    definitions = goal_definitions(today.year)
    ids: list[int] = []
    for definition in definitions:
        response = client.post("/goals", json=definition["body"])
        if response.status_code != 201:
            raise RuntimeError(f"Creating {definition['body']['name']} failed: {response.text}")
        ids.append(response.json()["id"])

    entries = 0
    for index, monday in enumerate(week_starts(today)):
        goals: dict[str, Any] = {}
        for goal_id, definition in zip(ids, definitions):
            value = definition["weeks"][index]
            if value is not None:
                goals[str(goal_id)] = record_for(definition["body"]["type"], value, index)
        if not goals:
            continue
        response = client.patch(f"/entries/{monday.isoformat()}", json={"goals": goals})
        if response.status_code != 200:
            raise RuntimeError(f"Saving week {monday} failed: {response.text}")
        failed = {k: v for k, v in response.json()["goals"].items() if v["result"] != "saved"}
        if failed:
            raise RuntimeError(f"Week {monday}: some goals were not saved: {failed}")
        entries += 1
    return {"goals": len(ids), "weeks": entries}


def sign_in(url: str, anon_key: str, email: str, password: str) -> str:
    """Sign in with Supabase Auth and return the access token."""
    from supabase import create_client

    session = create_client(url, anon_key).auth.sign_in_with_password(
        {"email": email, "password": password}
    ).session
    if session is None:
        raise RuntimeError("Sign-in did not return a session.")
    return session.access_token


def load_env() -> None:
    """Load settings from .env, or from the file named by ENV_FILE.

    Same rule as the backend: a file named by ENV_FILE wins over variables
    already set in the terminal, so a leftover SUPABASE_URL can't silently
    point this script at a different project than the file says.
    """
    from dotenv import load_dotenv

    env_file = os.environ.get("ENV_FILE") or None
    load_dotenv(env_file, override=env_file is not None)


def main() -> int:
    from urllib.parse import urlparse

    import httpx

    parser = argparse.ArgumentParser(description="Seed a DEV database with fake data.")
    parser.add_argument("--api", default="http://127.0.0.1:8000", help="backend address")
    args = parser.parse_args()

    load_env()
    missing = [n for n in ("SUPABASE_URL", "SUPABASE_ANON_KEY") if not os.environ.get(n)]
    if missing:
        print(f"Missing settings: {', '.join(missing)} (set them in your dev env file).")
        return 1

    project = urlparse(os.environ["SUPABASE_URL"]).hostname
    print(f"Backend: {args.api}")
    print(f"Supabase project (for sign-in): {project}")
    print("The backend must be running against the SAME dev project.")
    if input("Seed fake data? [y/N] ").strip().lower() != "y":
        print("Cancelled.")
        return 1

    email = input("Email: ").strip()
    password = getpass.getpass("Password: ")
    try:
        token = sign_in(os.environ["SUPABASE_URL"], os.environ["SUPABASE_ANON_KEY"], email, password)
    except Exception as error:  # the library's messages don't contain the password
        print(f"Sign-in failed: {error}")
        return 1

    with httpx.Client(
        base_url=args.api, headers={"Authorization": f"Bearer {token}"}, timeout=30
    ) as client:
        try:
            summary = seed(client)
        except SeedRefused as refusal:
            print(f"Refused: {refusal}")
            return 1
        except httpx.ConnectError:
            print(f"Could not reach the backend at {args.api}. Is it running?")
            return 1
    print(f"Done: {summary['goals']} goals, {summary['weeks']} weeks of entries.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
