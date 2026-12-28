"""Chart data: raw weekly records for the chosen goals and time range.

The backend only returns what was saved. Scaling, streaks and color bands are
worked out by the frontend from these records plus each goal's targets and
years (from /goals).
"""

from datetime import date
from typing import Any, Optional

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from .db import get_conn
from .entries import KINDS, week_start_for

router = APIRouter(tags=["charts"])

# Which saved fields each goal type contributes to charts. Notes are left out
# on purpose: charts don't need them, and /entries/{date} returns full weeks.
CHART_COLUMNS = {
    "binary_habit": ("days",),
    "quantity_habit": ("weekly_average",),
    "milestone": ("status", "description", "next_steps"),
}


class GoalSeries(BaseModel):
    """One goal's records, oldest week first. Weeks with no record are absent."""

    type: Optional[str] = None  # null if the goal id doesn't exist
    weeks: list[dict[str, Any]] = Field(default_factory=list)


class ChartData(BaseModel):
    goals: dict[int, GoalSeries]


@router.get("/chart-data", response_model=ChartData)
def chart_data(
    goals: Optional[list[int]] = Query(
        default=None, description="Goal ids (repeat the parameter). Omit for all goals."
    ),
    from_: Optional[date] = Query(
        default=None,
        alias="from",
        description="Any date in the first week wanted. Omit for no lower limit.",
    ),
    to: Optional[date] = Query(
        default=None,
        description="Any date in the last week wanted. Omit for no upper limit.",
    ),
    conn: psycopg.Connection = Depends(get_conn),
):
    first_week = week_start_for(from_) if from_ else None
    last_week = week_start_for(to) if to else None
    if first_week and last_week and first_week > last_week:
        raise HTTPException(status_code=422, detail="'from' must not be after 'to'")

    if goals is None:
        goal_rows = conn.execute("select id, type from goals where deleted_at is null order by id").fetchall()
        series = {row["id"]: GoalSeries(type=row["type"]) for row in goal_rows}
    else:
        goal_rows = conn.execute(
            "select id, type from goals "
            "where id = any(%s::bigint[]) and deleted_at is null", (goals,)
        ).fetchall()
        types = {row["id"]: row["type"] for row in goal_rows}
        # Unknown ids come back empty instead of failing the whole request.
        series = {gid: GoalSeries(type=types.get(gid)) for gid in sorted(set(goals))}

    for goal_type, columns in CHART_COLUMNS.items():
        wanted = [gid for gid, s in series.items() if s.type == goal_type]
        if not wanted:
            continue
        # The table name comes from a fixed mapping, never from the request.
        table = KINDS[goal_type].table
        rows = conn.execute(
            f"""
            select e.week_start, r.goal_id, {', '.join('r.' + c for c in columns)}
            from {table} r
            join entries e on e.id = r.entry_id
            where r.goal_id = any(%(ids)s::bigint[])
              and (%(first)s::date is null or e.week_start >= %(first)s::date)
              and (%(last)s::date is null or e.week_start <= %(last)s::date)
            order by e.week_start
            """,
            {"ids": wanted, "first": first_week, "last": last_week},
        ).fetchall()
        for row in rows:
            week: dict[str, Any] = {"week_start": row["week_start"].isoformat()}
            for column in columns:
                value = row[column]
                week[column] = float(value) if column == "weekly_average" else value
            series[row["goal_id"]].weeks.append(week)

    return ChartData(goals=series)
