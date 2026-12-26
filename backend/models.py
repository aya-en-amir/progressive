"""Request and response shapes for goals.

These mirror the rules in db/schema.sql so bad input is rejected with a clear
message before the database is touched. The database enforces the same rules
as a safety net.
"""

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from typing_extensions import Annotated

GoalType = Literal["binary_habit", "quantity_habit", "milestone"]
GoalStatus = Literal["active", "paused", "completed"]

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class GoalData(BaseModel):
    """A goal's fields, with the cross-field rules checked."""

    name: Name
    type: GoalType
    status: GoalStatus = "active"

    # Completion year, or a range of years. A single year has start == end.
    start_year: int
    end_year: int

    # Targets. Which ones apply depends on the type (checked below).
    target_days_per_week: Optional[int] = Field(default=None, ge=1, le=7)
    target_value: Optional[float] = None
    unit: Optional[Name] = None
    target_streak: Optional[int] = Field(default=None, gt=0)

    @model_validator(mode="after")
    def check_rules(self) -> "GoalData":
        if self.end_year < self.start_year:
            raise ValueError("end_year must not be before start_year")

        if self.type == "binary_habit":
            if self.target_days_per_week is None:
                raise ValueError("a binary habit needs target_days_per_week")
            if self.target_value is not None or self.unit is not None:
                raise ValueError("a binary habit cannot have target_value or unit")
            if self.target_streak is None:
                raise ValueError("a habit needs target_streak")
        elif self.type == "quantity_habit":
            if self.target_value is None or self.unit is None:
                raise ValueError("a quantity habit needs target_value and unit")
            if self.target_days_per_week is not None:
                raise ValueError("a quantity habit cannot have target_days_per_week")
            if self.target_streak is None:
                raise ValueError("a habit needs target_streak")
        else:  # milestone
            if (
                self.target_days_per_week is not None
                or self.target_value is not None
                or self.unit is not None
                or self.target_streak is not None
            ):
                raise ValueError("a milestone cannot have habit targets")
        return self


class GoalCreate(GoalData):
    """Body of POST /goals."""

    model_config = ConfigDict(extra="forbid")


class GoalUpdate(BaseModel):
    """Body of PATCH /goals/{id}: only the fields sent are changed.

    The type is deliberately not here, and extra="forbid" turns an attempt to
    send it into a validation error: a goal's type cannot change after
    creation, because its records live in a table chosen by type.
    """

    model_config = ConfigDict(extra="forbid")

    name: Optional[Name] = None
    status: Optional[GoalStatus] = None
    start_year: Optional[int] = None
    end_year: Optional[int] = None
    target_days_per_week: Optional[int] = Field(default=None, ge=1, le=7)
    target_value: Optional[float] = None
    unit: Optional[Name] = None
    target_streak: Optional[int] = Field(default=None, gt=0)


class Goal(GoalData):
    """A goal as returned by the API."""

    id: int
    created_at: datetime
