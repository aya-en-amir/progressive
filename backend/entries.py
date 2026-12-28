"""Weekly entry routes: list weeks, read a week, save a week."""

from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any, Callable

import psycopg
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ValidationError

from .db import get_conn
from .entry_models import (
    BinaryRecord,
    EntrySummary,
    EntryUpdate,
    EntryUpdateResult,
    EntryView,
    GoalResult,
    MilestoneRecord,
    QuantityRecord,
)

router = APIRouter(prefix="/entries", tags=["entries"])


def week_start_for(day: date) -> date:
    """The Monday of the week containing `day`.

    The frontend sends the user's local calendar date, so the week boundary is
    in the user's time zone without the backend needing to know it.
    """
    return day - timedelta(days=day.weekday())


@dataclass(frozen=True)
class RecordKind:
    """How one goal type's records are validated, saved and read.

    The table and column names below are fixed constants, never user input,
    so building SQL from them is safe.
    """

    model: type[BaseModel]
    table: str
    columns: tuple[str, ...]
    read: Callable[[dict], dict]  # database row -> JSON-friendly record

    @property
    def upsert_sql(self) -> str:
        cols = ", ".join(self.columns)
        marks = ", ".join(["%s"] * (len(self.columns) + 2))
        updates = ", ".join(f"{c} = excluded.{c}" for c in self.columns)
        return (
            f"insert into {self.table} (entry_id, goal_id, {cols}) values ({marks}) "
            f"on conflict (entry_id, goal_id) do update set {updates}"
        )


KINDS: dict[str, RecordKind] = {
    "binary_habit": RecordKind(
        model=BinaryRecord,
        table="binary_habit_records",
        columns=("days", "note"),
        read=lambda r: {"type": "binary_habit", "days": r["days"], "note": r["note"]},
    ),
    "quantity_habit": RecordKind(
        model=QuantityRecord,
        table="quantity_habit_records",
        columns=("weekly_average", "note"),
        read=lambda r: {
            "type": "quantity_habit",
            "weekly_average": float(r["weekly_average"]),
            "note": r["note"],
        },
    ),
    "milestone": RecordKind(
        model=MilestoneRecord,
        table="milestone_records",
        columns=("status", "description", "next_steps"),
        read=lambda r: {
            "type": "milestone",
            "status": r["status"],
            "description": r["description"],
            "next_steps": r["next_steps"],
        },
    ),
}


def _describe(error: ValidationError) -> str:
    """A short, readable message from a validation error."""
    parts = []
    for item in error.errors(include_url=False, include_context=False, include_input=False):
        where = ".".join(str(p) for p in item["loc"])
        parts.append(f"{where}: {item['msg']}" if where else item["msg"])
    return "; ".join(parts)


@router.get("", response_model=list[EntrySummary])
def list_weeks(conn: psycopg.Connection = Depends(get_conn)):
    """Weeks that have an entry, newest first (for the history page)."""
    return conn.execute(
        "select week_start, general_notes from entries order by week_start desc"
    ).fetchall()


@router.get("/{day}", response_model=EntryView)
def get_week(day: date, conn: psycopg.Connection = Depends(get_conn)):
    """The saved entry for the week containing `day`, or an empty week."""
    week = week_start_for(day)
    entry = conn.execute(
        "select id, general_notes from entries where week_start = %s", (week,)
    ).fetchone()
    if entry is None:
        return EntryView(week_start=week)

    records: dict[int, dict[str, Any]] = {}
    for kind in KINDS.values():
        rows = conn.execute(
            f"select goal_id, {', '.join(kind.columns)} from {kind.table} "
            "where entry_id = %s",
            (entry["id"],),
        ).fetchall()
        for row in rows:
            records[row["goal_id"]] = kind.read(row)
    return EntryView(
        week_start=week, general_notes=entry["general_notes"], records=records
    )


@router.patch("/{day}", response_model=EntryUpdateResult)
def save_week(
    day: date, body: EntryUpdate, conn: psycopg.Connection = Depends(get_conn)
):
    """Save part or all of a week's slip.

    Each goal is checked on its own: valid ones are saved, invalid ones are
    reported as "failed" and not saved. All the writes then happen in ONE
    transaction. If the database fails, nothing is saved and the whole
    request returns 500, so the screen and the database never disagree.
    """
    week = week_start_for(day)
    results: dict[int, GoalResult] = {}
    upserts: list[tuple[int, RecordKind, BaseModel]] = []
    clears: list[tuple[int, RecordKind]] = []

    try:
        # --- 1. check each goal on its own (reads only) -----------------------
        goal_types = {
            row["id"]: row["type"]
            for row in conn.execute(
                "select id, type from goals "
                "where id = any(%s::bigint[]) and deleted_at is null",
                (list(body.goals),),
            ).fetchall()
        }
        for goal_id, value in body.goals.items():
            if goal_id not in goal_types:
                results[goal_id] = GoalResult(result="failed", message="Unknown goal")
                continue
            kind = KINDS[goal_types[goal_id]]
            if value is None:
                clears.append((goal_id, kind))
                continue
            if not isinstance(value, dict):
                results[goal_id] = GoalResult(
                    result="failed", message="Expected an object or null"
                )
                continue
            try:
                record = kind.model.model_validate(value)
            except ValidationError as error:
                results[goal_id] = GoalResult(result="failed", message=_describe(error))
                continue
            upserts.append((goal_id, kind, record))

        # --- 2. write everything valid, in one transaction ---------------------
        notes_given = "general_notes" in body.model_fields_set
        entry_id = None
        if upserts or notes_given:
            # Create the week's entry if needed. The no-op update makes
            # "returning" work when it already exists, so two tabs saving the
            # same new week at once cannot fail on the uniqueness rule.
            entry_id = conn.execute(
                "insert into entries (week_start) values (%s) "
                "on conflict (week_start) do update set week_start = excluded.week_start "
                "returning id",
                (week,),
            ).fetchone()["id"]
        elif clears:
            row = conn.execute(
                "select id from entries where week_start = %s", (week,)
            ).fetchone()
            entry_id = row["id"] if row else None

        if notes_given:
            conn.execute(
                "update entries set general_notes = %s where id = %s",
                (body.general_notes, entry_id),
            )
        for goal_id, kind, record in upserts:
            values = [getattr(record, c) for c in kind.columns]
            conn.execute(kind.upsert_sql, [entry_id, goal_id, *values])
            results[goal_id] = GoalResult(result="saved")
        for goal_id, kind in clears:
            if entry_id is not None:
                conn.execute(
                    f"delete from {kind.table} where entry_id = %s and goal_id = %s",
                    (entry_id, goal_id),
                )
            results[goal_id] = GoalResult(result="cleared")

        conn.commit()
    except psycopg.Error:
        conn.rollback()
        # Deliberately generic: no connection or query details.
        raise HTTPException(
            status_code=500, detail="Database error. Nothing was saved."
        )

    if not notes_given:
        notes_result = "unchanged"
    else:
        notes_result = "cleared" if body.general_notes is None else "saved"
    return EntryUpdateResult(week_start=week, general_notes=notes_result, goals=results)
