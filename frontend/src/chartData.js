// Chart logic as plain functions (no React), so it can be tested directly.
// The backend only stores raw weekly records; scaling, color bands and the
// time ranges are all worked out here.

export const RANGES = [
  { key: '3m', label: '3 months', short: '3M', months: 3 },
  { key: '6m', label: '6 months', short: '6M', months: 6 },
  { key: '1y', label: '1 year', short: '1Y', months: 12 },
  { key: '2y', label: '2 years', short: '2Y', months: 24 },
  { key: '3y', label: '3 years', short: '3Y', months: 36 },
  { key: '5y', label: '5 years', short: '5Y', months: 60 },
  { key: 'all', label: 'All time', short: 'All', months: null },
]
export const DEFAULT_RANGE = '3m'

// Within a band, goals are told apart by line style (solid, dashed, dotted,
// dash-dot), cycling if a band has more than four goals.
export const LINE_STYLES = [undefined, '7 4', '2 3', '10 3 2 3']

export const BANDS = [
  { name: 'Due this year' },
  { name: 'Within 3 years' },
  { name: 'Within 5 years' },
  { name: '6+ years' },
]

// --- dates (all local calendar dates, never UTC) ---------------------------------

const pad = (n) => String(n).padStart(2, '0')

export function toISODate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function parseISODate(text) {
  const [year, month, day] = text.split('-').map(Number)
  return new Date(year, month - 1, day)
}

// The Monday of the week containing `date`, at local midnight.
export function mondayOf(date) {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
  return monday
}

// First day of the chosen range as 'YYYY-MM-DD', or null for "all time".
// Counts calendar months back from today; a day that doesn't exist in the
// earlier month (e.g. 31 -> a 30-day month) falls back to that month's last day.
export function rangeStart(today, key) {
  const range = RANGES.find((r) => r.key === key)
  if (!range || range.months === null) return null
  const target = new Date(today.getFullYear(), today.getMonth() - range.months, 1)
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  target.setDate(Math.min(today.getDate(), lastDay))
  return toISODate(target)
}

// --- goals ------------------------------------------------------------------

// 0 = due this year (or overdue), 1 = within 3 years, 2 = within 5, 3 = 6+.
// Based on the goal's LATEST year (end_year) and the current year.
export function bandFor(endYear, currentYear) {
  const remaining = endYear - currentYear
  if (remaining <= 0) return 0
  if (remaining <= 3) return 1
  if (remaining <= 5) return 2
  return 3
}

export function yearsLabel(goal) {
  return goal.start_year === goal.end_year
    ? `${goal.end_year}`
    : `${goal.start_year}–${goal.end_year}`
}

// Everywhere except the goal management panel only the completion year shows.
export const dueLabel = (goal) => `${goal.end_year}`

// --- scaling ----------------------------------------------------------------

// Each goal is scaled to its own range: its lowest value in view becomes 0 and
// its highest becomes 1. Missing values (null) stay missing. A line with no
// spread (one point, or all values equal) can't be scaled, so it sits mid-height.
export function minMaxScale(values) {
  const present = values.filter((v) => v !== null && v !== undefined)
  if (present.length === 0) return values.map(() => null)
  const min = Math.min(...present)
  const max = Math.max(...present)
  return values.map((v) => {
    if (v === null || v === undefined) return null
    return max === min ? 0.5 : (v - min) / (max - min)
  })
}

// --- putting it together ------------------------------------------------------

// goals:  the list from GET /goals
// series: the "goals" object from GET /chart-data, keyed by goal id
//
// Returns:
//   lines: one entry per goal shown, with its band, line style and labels
//   rows:  one row per week (every Monday in view); each line's scaled value
//          is under line.dataKey and its true value under line.rawKey, or null
//          where that goal has no record that week (so the line breaks there)
export function buildChart({ goals, series, today, rangeKey, showPaused = false, showCompleted = false }) {
  const currentYear = today.getFullYear()
  const start = rangeStart(today, rangeKey)
  const firstWantedWeek = start ? toISODate(mondayOf(parseISODate(start))) : null

  const shown = goals
    .filter(
      (g) =>
        g.type === 'quantity_habit' &&
        (g.status === 'active' ||
          (g.status === 'paused' && showPaused) ||
          (g.status === 'completed' && showCompleted)),
    )
    .sort((a, b) => a.id - b.id)

  const perBand = [0, 0, 0, 0]
  const byWeek = new Map() // week (ms) -> row
  const lines = shown.map((goal) => {
    const weeks = (series?.[goal.id]?.weeks ?? []).filter(
      (w) => !firstWantedWeek || w.week_start >= firstWantedWeek,
    )
    const raw = weeks.map((w) => w.weekly_average)
    const scaled = minMaxScale(raw)
    const band = bandFor(goal.end_year, currentYear)
    const line = {
      id: goal.id,
      name: goal.name,
      unit: goal.unit,
      status: goal.status,
      band,
      lineStyle: LINE_STYLES[perBand[band]++ % LINE_STYLES.length],
      years: dueLabel(goal),
      dataKey: `v${goal.id}`,
      rawKey: `raw${goal.id}`,
      pointCount: weeks.length,
      lastIndex: -1, // row index of its last point, filled in below
    }
    weeks.forEach((week, i) => {
      const ms = parseISODate(week.week_start).getTime()
      const row = byWeek.get(ms) ?? { t: ms }
      row[line.dataKey] = scaled[i]
      row[line.rawKey] = raw[i]
      byWeek.set(ms, row)
    })
    return line
  })

  if (byWeek.size === 0) return { lines, rows: [] }

  // A row for every Monday, so a week with no record is a visible gap.
  const times = [...byWeek.keys()]
  const first = start ? mondayOf(parseISODate(start)) : new Date(Math.min(...times))
  const last = new Date(Math.max(...times))
  const rows = []
  for (let week = new Date(first); week <= last; week.setDate(week.getDate() + 7)) {
    const row = { t: week.getTime() }
    for (const line of lines) {
      row[line.dataKey] = null
      row[line.rawKey] = null
    }
    rows.push({ ...row, ...byWeek.get(week.getTime()) })
  }
  for (const line of lines) {
    for (let i = rows.length - 1; i >= 0; i--) {
      if (rows[i][line.dataKey] !== null) {
        line.lastIndex = i
        break
      }
    }
  }
  return { lines, rows }
}

// Lines grouped by band, for the key under the chart.
export function groupByBand(lines) {
  return BANDS.map((band, index) => ({
    band: index,
    name: band.name,
    lines: lines.filter((line) => line.band === index),
  })).filter((group) => group.lines.length > 0)
}

// --- binary habits --------------------------------------------------------------

// How many days of a week's record were done.
export const daysDone = (week) => week.days.filter(Boolean).length

// A week "hits" when it reaches the goal's target days (more is fine).
export const hitsTarget = (week, target) => daysDone(week) >= target

// The most recent week (YYYY-MM-DD) with a record for any of the given goals.
export function latestWeek(series, ids) {
  let latest = null
  for (const id of ids) {
    for (const week of series?.[id]?.weeks ?? []) {
      if (latest === null || week.week_start > latest) latest = week.week_start
    }
  }
  return latest
}

// Consecutive weeks hitting the target, counting back from `weekStart`.
// A week with no record, or one that missed, ends the streak.
export function streakEndingAt(weeks, weekStart, target) {
  const byWeek = new Map(weeks.map((w) => [w.week_start, w]))
  let streak = 0
  for (
    let day = parseISODate(weekStart);
    byWeek.has(toISODate(day)) && hitsTarget(byWeek.get(toISODate(day)), target);
    day.setDate(day.getDate() - 7)
  ) {
    streak++
  }
  return streak
}

// --- milestones -----------------------------------------------------------------

export const MILESTONE_STATUSES = {
  progress: { label: 'Progress', symbol: '✓' },
  no_progress: { label: 'No progress', symbol: '–' },
  blocked: { label: 'Blocked', symbol: '✕' },
}

// Every Monday (YYYY-MM-DD) from the start of the range to this week. For "all
// time" the start is the earliest record (none -> no columns).
export function weekColumns(today, rangeKey, earliestWeek) {
  const start = rangeStart(today, rangeKey)
  const first = start ? mondayOf(parseISODate(start)) : earliestWeek ? parseISODate(earliestWeek) : null
  if (!first) return []
  const last = mondayOf(today)
  const weeks = []
  for (const day = new Date(first); day <= last; day.setDate(day.getDate() + 7)) {
    weeks.push(toISODate(day))
  }
  return weeks
}

// The goal's most recent record (with its week_start), or null.
export function latestRecord(weeks) {
  return weeks.reduce((best, w) => (!best || w.week_start > best.week_start ? w : best), null)
}
