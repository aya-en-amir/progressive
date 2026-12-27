import { useEffect, useMemo, useState } from 'react'
import { api } from './api.js'
import {
  bandFor,
  daysDone,
  hitsTarget,
  latestWeek,
  parseISODate,
  streakEndingAt,
  yearsLabel,
} from './chartData.js'

// One row per active binary (yes/no per day) goal, for the latest recorded week.
export function HabitRow({ goal, week, weeks, band }) {
  const target = goal.target_days_per_week
  const done = week ? daysDone(week) : 0
  const hit = week ? hitsTarget(week, target) : false
  const streak = week ? streakEndingAt(weeks, week.week_start, target) : 0
  return (
    <li className="habit-row">
      <span className="habit-name">
        {goal.name} <small>({yearsLabel(goal)})</small>
      </span>
      <span
        className="slots"
        role="img"
        aria-label={week ? `${done} of ${target} days done` : 'no record for this week'}
        style={{ color: `var(--band-${band})` }}
      >
        {Array.from({ length: target }, (_, i) => (
          <span key={i} className={i < done ? 'slot filled' : 'slot'} />
        ))}
      </span>
      <span className="habit-count">
        {week ? `${done}/${target}` : '–'}
        {hit && <span aria-label="target reached"> ✓</span>}
      </span>
      <span className="habit-streak">
        Streak: {streak}
        {goal.target_streak ? ` of ${goal.target_streak}` : ''} weeks
      </span>
    </li>
  )
}

export default function BinaryHabitView({ today = new Date(), refreshKey = 0 }) {
  const [goals, setGoals] = useState(null)
  const [series, setSeries] = useState(null)
  const [showPaused, setShowPaused] = useState(false)
  const [showCompleted, setShowCompleted] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    let cancelled = false
    api('/goals')
      .then(async (all) => {
        const binary = all
          .filter((g) => g.type === 'binary_habit')
          .sort((a, b) => a.id - b.id)
        let data = {}
        if (binary.length > 0) {
          const params = new URLSearchParams()
          binary.forEach((g) => params.append('goals', g.id))
          data = (await api(`/chart-data?${params}`)).goals
        }
        if (!cancelled) {
          setGoals(binary)
          setSeries(data)
        }
      })
      .catch((e) => !cancelled && setError(e))
    return () => {
      cancelled = true
    }
  }, [refreshKey])

  // Records load for every binary goal once; the toggles only filter.
  const shown = useMemo(
    () =>
      (goals ?? []).filter(
        (g) =>
          g.status === 'active' ||
          (g.status === 'paused' && showPaused) ||
          (g.status === 'completed' && showCompleted),
      ),
    [goals, showPaused, showCompleted],
  )
  const weekStart = useMemo(
    () => latestWeek(series, shown.map((g) => g.id)),
    [shown, series],
  )
  const onTarget = shown.filter((g) => {
    const week = (series?.[g.id]?.weeks ?? []).find((w) => w.week_start === weekStart)
    return week && hitsTarget(week, g.target_days_per_week)
  }).length
  const loading = !error && goals === null

  return (
    <section aria-labelledby="binary-heading">
      <div className="section-head">
        <h2 id="binary-heading">Habits</h2>
        {!error && shown.length > 0 && weekStart && (
          <p className="figure" role="img" aria-label={`${onTarget} of ${shown.length} habits on target`}>
            <span className="figure-number">{onTarget}<small>/{shown.length}</small></span>
            <span className="figure-label">on target</span>
          </p>
        )}
      </div>
      <div className="controls">
        <label className="checkbox">
          <input type="checkbox" checked={showPaused} onChange={(e) => setShowPaused(e.target.checked)} />
          Show paused goals
        </label>
        <label className="checkbox">
          <input type="checkbox" checked={showCompleted} onChange={(e) => setShowCompleted(e.target.checked)} />
          Show completed goals
        </label>
      </div>
      {error && (
        <p role="alert" className="error">
          {error.status === 403 ? 'This account is not allowed to use this app.' : error.message}
        </p>
      )}
      {loading && <p>Loading…</p>}
      {!error && goals && shown.length === 0 && (
        <p>
          No active daily habits.
          {goals.length > 0 && ' Tick a box above to include paused or completed ones.'}
        </p>
      )}
      {!error && goals && shown.length > 0 && (
        <div className="chart">
          <p className="week-label">
            {weekStart
              ? `Week of ${parseISODate(weekStart).toLocaleDateString(undefined, {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })}`
              : 'No records yet'}
          </p>
          <ul className="habit-list">
            {shown.map((goal) => {
              const weeks = series?.[goal.id]?.weeks ?? []
              return (
                <HabitRow
                  key={goal.id}
                  goal={goal}
                  weeks={weeks}
                  week={weeks.find((w) => w.week_start === weekStart)}
                  band={bandFor(goal.end_year, today.getFullYear())}
                />
              )
            })}
          </ul>
        </div>
      )}
    </section>
  )
}
