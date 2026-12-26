"""Shapes for weekly entries.

A goal's record has a different shape for each goal type, matching the three
record tables in db/schema.sql. The save route validates each goal's record
on its own, so one invalid goal fails alone instead of rejecting the request.
"""

from datetime import date
from typing import Any, Literal, Optional

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    field_validator,
)
from typing_extensions import Annotated


def _no_nul(text: str) -> str:
    # Postgres text cannot hold NUL characters; reject them as bad input
    # instead of letting them surface later as a database error.
    if "\x00" in text:
        raise ValueError("text cannot contain NUL characters")
    return text


Text = Annotated[str, AfterValidator(_no_nul)]


class BinaryRecord(BaseModel):
    """A binary habit's week: did it or not, Monday..Sunday, plus a note."""

    model_config = ConfigDict(extra="forbid")

    days: list[StrictBool] = Field(min_length=7, max_length=7)
    note: Optional[Text] = None


class QuantityRecord(BaseModel):
    """A quantity habit's week: the weekly average, plus a note."""

    model_config = ConfigDict(extra="forbid")

    weekly_average: float = Field(allow_inf_nan=False)
    note: Optional[Text] = None

    @field_validator("weekly_average", mode="before")
    @classmethod
    def _not_a_bool(cls, value: Any) -> Any:
        if isinstance(value, bool):
            raise ValueError("weekly_average must be a number")
        return value


class MilestoneRecord(BaseModel):
    """A milestone's week: how it went, what happened, what's next."""

    model_config = ConfigDict(extra="forbid")

    status: Literal["progress", "no_progress", "blocked"]
    description: Optional[Text] = None
    next_steps: Optional[Text] = None


# --- request and response bodies ---------------------------------------------


class EntryUpdate(BaseModel):
    """Body of PATCH /entries/{date}.

    general_notes: omitted = no change, null = clear.
    goals: object keyed by goal id. A goal left out = no change, a null value =
    clear that goal's record, an object = save it. The per-goal values are
    accepted loosely here (Any) and checked one by one in the route.
    """

    model_config = ConfigDict(extra="forbid")

    general_notes: Optional[Text] = None
    goals: dict[int, Any] = Field(default_factory=dict)


class GoalResult(BaseModel):
    result: Literal["saved", "cleared", "failed"]
    message: Optional[str] = None


class EntryUpdateResult(BaseModel):
    week_start: date
    general_notes: Literal["saved", "cleared", "unchanged"]
    goals: dict[int, GoalResult]


class EntryView(BaseModel):
    """A week's saved data. An empty week has no notes and no records."""

    week_start: date
    general_notes: Optional[str] = None
    records: dict[int, dict[str, Any]] = Field(default_factory=dict)


class EntrySummary(BaseModel):
    week_start: date
    general_notes: Optional[str] = None
