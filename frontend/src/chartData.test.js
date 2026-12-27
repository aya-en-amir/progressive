import { describe, expect, it } from 'vitest'
import {
  bandFor,
  daysDone,
  hitsTarget,
  latestRecord,
  latestWeek,
  weekColumns,
  streakEndingAt,
  buildChart,
  groupByBand,
  LINE_STYLES,
  minMaxScale,
  mondayOf,
  parseISODate,
  rangeStart,
  toISODate,
  yearsLabel,
} from './chartData.js'

const TODAY = new Date(2026, 11, 27) // Sunday 27 Dec 2026

describe('rangeStart', () => {
  it.each([
    ['3m', '2026-09-27'],
    ['6m', '2026-06-27'],
    ['1y', '2025-12-27'],
    ['2y', '2024-12-27'],
    ['3y', '2023-12-27'],
    ['5y', '2021-12-27'],
    ['all', null],
  ])('%s', (key, expected) => {
    expect(rangeStart(TODAY, key)).toBe(expected)
  })

  it('falls back to the last day of a shorter month', () => {
    expect(rangeStart(new Date(2026, 4, 31), '3m')).toBe('2026-02-28')
    expect(rangeStart(new Date(2028, 4, 31), '3m')).toBe('2028-02-29') // leap year
    expect(rangeStart(new Date(2028, 1, 29), '1y')).toBe('2027-02-28')
  })

  it('treats an unknown key as all time', () => {
    expect(rangeStart(TODAY, 'nonsense')).toBeNull()
  })
})

describe('dates', () => {
  it('round-trips a local calendar date', () => {
    expect(toISODate(parseISODate('2026-03-08'))).toBe('2026-03-08') // US daylight-saving day
  })
  it.each([
    ['2026-12-13', '2026-12-07'], // Sunday -> the Monday before
    ['2026-12-07', '2026-12-07'], // Monday itself
    ['2026-12-10', '2026-12-07'], // Thursday
  ])('mondayOf(%s) is %s', (day, monday) => {
    expect(toISODate(mondayOf(parseISODate(day)))).toBe(monday)
  })
})

describe('bandFor (latest year vs current year)', () => {
  it.each([
    [2025, 0], // overdue counts as the most urgent band
    [2026, 0],
    [2027, 1],
    [2029, 1],
    [2030, 2],
    [2031, 2],
    [2032, 3],
    [2040, 3],
  ])('due %i -> band %i', (end, band) => {
    expect(bandFor(end, 2026)).toBe(band)
  })
})

describe('yearsLabel', () => {
  it('shows one year or a range', () => {
    expect(yearsLabel({ start_year: 2026, end_year: 2026 })).toBe('2026')
    expect(yearsLabel({ start_year: 2028, end_year: 2030 })).toBe('2028–2030')
  })
})

describe('minMaxScale', () => {
  it('maps the lowest to 0 and the highest to 1', () => {
    expect(minMaxScale([10, 20, 15])).toEqual([0, 1, 0.5])
  })
  it('keeps missing values missing and ignores them when scaling', () => {
    expect(minMaxScale([null, 5, null, 15])).toEqual([null, 0, null, 1])
  })
  it('puts a flat line mid-height instead of dividing by zero', () => {
    expect(minMaxScale([7, 7, 7])).toEqual([0.5, 0.5, 0.5])
  })
  it('puts a single point mid-height', () => {
    expect(minMaxScale([42])).toEqual([0.5])
  })
  it('handles no data at all', () => {
    expect(minMaxScale([])).toEqual([])
    expect(minMaxScale([null, null])).toEqual([null, null])
  })
  it('works with negative values', () => {
    expect(minMaxScale([-10, 0, 10])).toEqual([0, 0.5, 1])
  })
  it('puts goals on one shared 0..1 scale whatever their units', () => {
    const steps = minMaxScale([6000, 9000, 12000])
    const minutes = minMaxScale([5, 20, 35])
    expect(steps).toEqual(minutes)
  })
})

// --- buildChart -------------------------------------------------------------------

const goal = (id, extra = {}) => ({
  id,
  name: `goal${id}`,
  type: 'quantity_habit',
  status: 'active',
  start_year: 2026,
  end_year: 2026,
  unit: 'u',
  ...extra,
})
const week = (week_start, weekly_average) => ({ week_start, weekly_average })

describe('buildChart', () => {
  const goals = [
    goal(2, { name: 'Steps', unit: 'steps' }),
    goal(4, { name: 'Meditation', unit: 'minutes', end_year: 2027 }),
    goal(1, { type: 'binary_habit' }),
    goal(3, { type: 'milestone' }),
    goal(5, { name: 'Old', status: 'completed' }),
  ]
  const series = {
    2: { weeks: [week('2026-10-05', 6000), week('2026-10-12', 9000), week('2026-10-26', 12000)] },
    4: { weeks: [week('2026-10-05', 5), week('2026-10-19', 35)] },
    5: { weeks: [week('2026-10-12', 1)] },
  }
  const build = (extra = {}) =>
    buildChart({ goals, series, today: TODAY, rangeKey: '3m', showPaused: false, showCompleted: false, ...extra })

  it('includes only active quantity goals, in id order', () => {
    expect(build().lines.map((l) => l.name)).toEqual(['Steps', 'Meditation'])
  })

  it('includes paused and completed goals when asked', () => {
    expect(build({ showPaused: true, showCompleted: true }).lines.map((l) => l.name)).toEqual([
      'Steps',
      'Meditation',
      'Old',
    ])
  })

  it('has a row for every Monday, from the range start to the last record', () => {
    const { rows } = build()
    const days = rows.map((r) => toISODate(new Date(r.t)))
    expect(days[0]).toBe('2026-09-21') // Monday of the range start (27 Sep)
    expect(days.at(-1)).toBe('2026-10-26')
    expect(days).toHaveLength(6) // 21 Sep, 28 Sep, 5, 12, 19, 26 Oct
    expect(rows.every((r) => new Date(r.t).getDay() === 1)).toBe(true)
  })

  it('leaves null where a goal has no record, so its line breaks there', () => {
    const { rows, lines } = build()
    const steps = lines.find((l) => l.name === 'Steps')
    const byDay = Object.fromEntries(rows.map((r) => [toISODate(new Date(r.t)), r]))
    expect(byDay['2026-10-19'][steps.dataKey]).toBeNull() // Steps skipped this week
    expect(byDay['2026-10-19'][steps.rawKey]).toBeNull()
    expect(byDay['2026-09-21'][steps.dataKey]).toBeNull() // before its first record
    expect(byDay['2026-10-12'][steps.rawKey]).toBe(9000) // true value kept for hover
  })

  it('scales every goal over its own range, 0 to 1', () => {
    const { rows, lines } = build()
    for (const line of lines) {
      const scaled = rows.map((r) => r[line.dataKey]).filter((v) => v !== null)
      expect(Math.min(...scaled)).toBe(0)
      expect(Math.max(...scaled)).toBe(1)
    }
  })

  it('scales over only the weeks inside the chosen range', () => {
    const wide = {
      2: { weeks: [week('2026-01-05', 100000), week('2026-10-05', 6000), week('2026-10-12', 9000)] },
    }
    const { rows, lines } = buildChart({
      goals: [goal(2)],
      series: wide,
      today: TODAY,
      rangeKey: '3m',
      showPaused: false,
      showCompleted: false,
    })
    const values = rows.map((r) => r[lines[0].dataKey]).filter((v) => v !== null)
    expect(values).toEqual([0, 1]) // the January outlier does not squash these
  })

  it('records the row index of each line\'s last point (for its end label)', () => {
    const { lines, rows } = build()
    const [steps, meditation] = lines
    expect(rows[steps.lastIndex].t).toBe(new Date(2026, 9, 26).getTime())
    expect(rows[meditation.lastIndex].t).toBe(new Date(2026, 9, 19).getTime())
  })

  it('gives each goal its band color index and a year label', () => {
    const [steps, meditation] = build().lines
    expect(steps.band).toBe(0) // due 2026, current year 2026
    expect(meditation.band).toBe(1) // due 2027
    expect(steps.years).toBe('2026')
  })

  it('tells goals apart within a band by line style, cycling after four', () => {
    const many = [1, 2, 3, 4, 5].map((id) => goal(id))
    const { lines } = buildChart({
      goals: many,
      series: {},
      today: TODAY,
      rangeKey: '3m',
      showPaused: false,
      showCompleted: false,
    })
    expect(lines.every((l) => l.band === 0)).toBe(true)
    expect(lines.slice(0, 4).map((l) => l.lineStyle)).toEqual(LINE_STYLES)
    expect(lines[4].lineStyle).toBe(LINE_STYLES[0])
  })

  it('keeps a goal with no records in range in the key, with no rows for it', () => {
    const { lines, rows } = buildChart({
      goals: [goal(2)],
      series: { 2: { weeks: [] } },
      today: TODAY,
      rangeKey: '3m',
      showPaused: false,
      showCompleted: false,
    })
    expect(lines).toHaveLength(1)
    expect(lines[0].pointCount).toBe(0)
    expect(rows).toEqual([])
  })

  it('in "all time" starts at the earliest record', () => {
    const { rows } = build({ rangeKey: 'all' })
    expect(toISODate(new Date(rows[0].t))).toBe('2026-10-05')
  })

  it('copes with no goals and with a missing series', () => {
    expect(buildChart({ goals: [], series: {}, today: TODAY, rangeKey: '3m' })).toEqual({
      lines: [],
      rows: [],
    })
    expect(
      buildChart({ goals: [goal(2)], series: undefined, today: TODAY, rangeKey: '3m' }).rows,
    ).toEqual([])
  })
})

describe('groupByBand', () => {
  it('groups lines under band names and drops empty bands', () => {
    const groups = groupByBand([
      { id: 1, band: 1 },
      { id: 2, band: 0 },
      { id: 3, band: 1 },
    ])
    expect(groups.map((g) => [g.name, g.lines.map((l) => l.id)])).toEqual([
      ['Due this year', [2]],
      ['Within 3 years', [1, 3]],
    ])
  })
})

describe('binary habit helpers', () => {
  const wk = (week_start, n) => ({ week_start, days: Array.from({ length: 7 }, (_, i) => i < n) })

  it('counts done days and compares with the target', () => {
    expect(daysDone(wk('2026-12-21', 3))).toBe(3)
    expect(hitsTarget(wk('2026-12-21', 3), 3)).toBe(true)
    expect(hitsTarget(wk('2026-12-21', 5), 3)).toBe(true) // more than target still hits
    expect(hitsTarget(wk('2026-12-21', 2), 3)).toBe(false)
  })

  it('finds the latest recorded week across goals', () => {
    const series = { 1: { weeks: [wk('2026-12-07', 1)] }, 2: { weeks: [wk('2026-12-14', 1), wk('2026-12-21', 1)] } }
    expect(latestWeek(series, [1, 2])).toBe('2026-12-21')
    expect(latestWeek(series, [1])).toBe('2026-12-07')
    expect(latestWeek({}, [1])).toBeNull()
  })

  it('counts consecutive hit weeks back from the shown week', () => {
    const weeks = [wk('2026-12-07', 4), wk('2026-12-14', 4), wk('2026-12-21', 4)]
    expect(streakEndingAt(weeks, '2026-12-21', 4)).toBe(3)
  })

  it('a missed week or a week with no record ends the streak', () => {
    expect(streakEndingAt([wk('2026-12-07', 4), wk('2026-12-14', 1), wk('2026-12-21', 4)], '2026-12-21', 4)).toBe(1)
    expect(streakEndingAt([wk('2026-12-07', 4), wk('2026-12-21', 4)], '2026-12-21', 4)).toBe(1)
    expect(streakEndingAt([wk('2026-12-21', 2)], '2026-12-21', 4)).toBe(0)
  })
})

describe('milestone helpers', () => {
  it('lists every Monday from the range start to this week', () => {
    const weeks = weekColumns(new Date(2026, 11, 27), '3m', null)
    expect(weeks[0]).toBe('2026-09-21')
    expect(weeks.at(-1)).toBe('2026-12-21')
    expect(weeks).toHaveLength(14)
  })
  it('for all time starts at the earliest record, or has no columns', () => {
    expect(weekColumns(new Date(2026, 11, 27), 'all', '2026-12-07')).toEqual(['2026-12-07', '2026-12-14', '2026-12-21'])
    expect(weekColumns(new Date(2026, 11, 27), 'all', null)).toEqual([])
  })
  it('finds the latest record', () => {
    expect(latestRecord([{ week_start: '2026-12-07' }, { week_start: '2026-12-21' }, { week_start: '2026-12-14' }]).week_start).toBe('2026-12-21')
    expect(latestRecord([])).toBeNull()
  })
})
