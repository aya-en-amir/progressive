"""Goals tracker API.

Run from the project root:  uvicorn backend.main:app --reload

Every route requires the owner's login token (see auth.py).

Interactive docs (http://127.0.0.1:8000/docs) exist only when APP_ENV=local.
With APP_ENV unset or anything else, /docs, /redoc and /openapi.json are off.
The docs pages are served outside the login check so a browser can open
them, which is why they are never enabled by default.
"""

import json
import os
from contextlib import asynccontextmanager

import psycopg
from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import ValidationError

from .auth import missing_settings, require_owner
from .charts import router as charts_router
from .db import get_conn  # also loads .env, which must happen before APP_ENV is read
from .entries import router as entries_router
from .models import Goal, GoalCreate, GoalData, GoalUpdate

LOCAL = os.environ.get("APP_ENV") == "local"


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Refuse to start with the login settings missing (names only, no values)."""
    missing = missing_settings()
    if missing:
        raise RuntimeError(f"Missing required settings: {', '.join(missing)} (see .env)")
    yield


app = FastAPI(
    title="Goals tracker",
    lifespan=lifespan,
    # Applied to every route, including ones added later.
    dependencies=[Depends(require_owner)],
    docs_url="/docs" if LOCAL else None,
    redoc_url="/redoc" if LOCAL else None,
    openapi_url="/openapi.json" if LOCAL else None,
)
app.include_router(entries_router)
app.include_router(charts_router)

# CORS: lets the React app (a different address) call this API from the browser.
# Only the exact addresses listed are allowed, never "*". The token travels in
# the Authorization header, not a cookie, so credentials stay off. The browser's
# automatic "preflight" check is answered here, before the login check runs.
# CORS_ORIGINS: comma-separated frontend addresses; the default is Vite's dev server.
CORS_ORIGINS = [
    origin.strip()
    for origin in os.environ.get(
        "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
    ).split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
    allow_credentials=False,
)

GOAL_COLUMNS = (
    "id, name, type, status, start_year, end_year, target_days_per_week, "
    "target_value, unit, target_streak, created_at"
)


@app.get("/goals", response_model=list[Goal])
def list_goals(conn: psycopg.Connection = Depends(get_conn)):
    """All goals except deleted ones, oldest first. The frontend filters by status."""
    return conn.execute(
        f"select {GOAL_COLUMNS} from goals where deleted_at is null order by id"
    ).fetchall()


@app.post("/goals", response_model=Goal, status_code=201)
def create_goal(goal: GoalCreate, conn: psycopg.Connection = Depends(get_conn)):
    row = conn.execute(
        f"""
        insert into goals (name, type, status, start_year, end_year,
                           target_days_per_week, target_value, unit, target_streak)
        values (%(name)s, %(type)s, %(status)s, %(start_year)s, %(end_year)s,
                %(target_days_per_week)s, %(target_value)s, %(unit)s, %(target_streak)s)
        returning {GOAL_COLUMNS}
        """,
        goal.model_dump(),
    ).fetchone()
    conn.commit()
    return row


@app.patch("/goals/{goal_id}", response_model=Goal)
def update_goal(
    goal_id: int, changes: GoalUpdate, conn: psycopg.Connection = Depends(get_conn)
):
    """Change only the fields sent. Also used to set status or a new deadline."""
    # Lock the row so two edits to the same goal can't interleave.
    current = conn.execute(
        f"select {GOAL_COLUMNS} from goals where id = %s and deleted_at is null for update",
        (goal_id,),
    ).fetchone()
    if current is None:
        raise HTTPException(status_code=404, detail="Goal not found")

    # Apply the changes to the current values, then validate the *result*, so
    # rules that span fields (e.g. year range, targets for this type) hold.
    merged = {
        field: current[field] for field in GoalData.model_fields
    } | changes.model_dump(exclude_unset=True)
    try:
        goal = GoalData(**merged)
    except ValidationError as error:
        raise HTTPException(
            status_code=422,
            detail=json.loads(
                error.json(include_url=False, include_context=False, include_input=False)
            ),
        )

    row = conn.execute(
        f"""
        update goals set name = %(name)s, status = %(status)s,
               start_year = %(start_year)s, end_year = %(end_year)s,
               target_days_per_week = %(target_days_per_week)s,
               target_value = %(target_value)s, unit = %(unit)s,
               target_streak = %(target_streak)s
        where id = %(id)s
        returning {GOAL_COLUMNS}
        """,
        goal.model_dump() | {"id": goal_id},
    ).fetchone()
    conn.commit()
    return row


@app.delete("/goals/{goal_id}", status_code=204)
def delete_goal(goal_id: int, conn: psycopg.Connection = Depends(get_conn)):
    """Hide a goal everywhere. Nothing is erased: the goal and all its records
    stay in the database (deleted_at is set), so history is never lost."""
    row = conn.execute(
        "update goals set deleted_at = now() where id = %s and deleted_at is null returning id",
        (goal_id,),
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Goal not found")
    conn.commit()
