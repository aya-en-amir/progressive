-- Goals tracker database schema.
-- Run once in the Supabase SQL editor of a fresh project (also the setup
-- script for anyone running their own copy of the app).

-- ---------------------------------------------------------------------------
-- Goals: what the user is working toward.
-- ---------------------------------------------------------------------------
create table goals (
    id                   bigint generated always as identity primary key,
    name                 text not null check (length(trim(name)) > 0),
    type                 text not null
                         check (type in ('binary_habit', 'quantity_habit', 'milestone')),
    status               text not null default 'active'
                         check (status in ('active', 'paused', 'completed')),

    -- Completion year or range of years. A single year stores start = end.
    -- The latest year (end_year) decides the goal's color band.
    start_year           integer not null,
    end_year             integer not null,

    -- Habit targets. Which ones apply depends on the goal type (checked below).
    target_days_per_week smallint check (target_days_per_week between 1 and 7),
    target_value         numeric,
    unit                 text,
    target_streak        integer check (target_streak > 0),

    created_at           timestamptz not null default now(),

    -- "Deleting" a goal in the app only sets this. The goal and its records stay
    -- in the database; every route treats a goal with this set as not there.
    -- To bring one back, set it to null again.
    deleted_at           timestamptz,

    constraint year_range_valid check (end_year >= start_year),

    -- Each type carries exactly the target fields it uses.
    constraint targets_match_type check (
        (type = 'binary_habit'
            and target_days_per_week is not null
            and target_value is null and unit is null
            and target_streak is not null)
        or
        (type = 'quantity_habit'
            and target_value is not null and unit is not null
            and target_days_per_week is null
            and target_streak is not null)
        or
        (type = 'milestone'
            and target_days_per_week is null
            and target_value is null and unit is null
            and target_streak is null)
    )
);

-- ---------------------------------------------------------------------------
-- Entries: one weekly slip, identified by the Monday its week starts on.
-- ---------------------------------------------------------------------------
create table entries (
    id            bigint generated always as identity primary key,
    week_start    date not null unique
                  check (extract(isodow from week_start) = 1),  -- must be a Monday
    general_notes text,
    created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Per-goal records: one table per record shape.
-- Each is keyed by (entry_id, goal_id): one record per goal per weekly entry.
-- That key is what the save flow upserts on.
--
-- Deleting an entry deletes its records (on delete cascade).
-- A goal that has records cannot be deleted (on delete restrict);
-- pause or complete it instead.
--
-- Note: the database does not check that a record's table matches its goal's
-- type (e.g. a milestone goal in binary_habit_records). The backend checks that.
-- ---------------------------------------------------------------------------

-- Binary habit (e.g. gym): did it or not, for each day Monday..Sunday.
create table binary_habit_records (
    entry_id bigint not null references entries (id) on delete cascade,
    goal_id  bigint not null references goals (id) on delete restrict,
    days     boolean[] not null
             check (array_ndims(days) = 1
                    and cardinality(days) = 7
                    and array_position(days, null) is null),  -- no missing days
    note     text,
    primary key (entry_id, goal_id)
);

-- Quantity habit (e.g. steps): the week's average.
create table quantity_habit_records (
    entry_id       bigint not null references entries (id) on delete cascade,
    goal_id        bigint not null references goals (id) on delete restrict,
    weekly_average numeric not null,
    note           text,
    primary key (entry_id, goal_id)
);

-- Milestone (e.g. run a 5k): what kind of week it was, what happened, what's next.
create table milestone_records (
    entry_id    bigint not null references entries (id) on delete cascade,
    goal_id     bigint not null references goals (id) on delete restrict,
    status      text not null
                check (status in ('progress', 'no_progress', 'blocked')),
    description text,
    next_steps  text,
    primary key (entry_id, goal_id)
);
