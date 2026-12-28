// A small in-memory stand-in for the real backend, used by preview mode. It
// answers the same requests with the same shapes, from made-up sample data that
// is dated relative to today. Nothing here is ever sent or saved anywhere.
import { ApiError } from './apiError.js'
import { mondayOf, parseISODate, toISODate } from './chartData.js'

const WEEKS = 26

// Same numbers every time, so the sample charts look the same on each visit.
function random(seed) {
  let s = seed
  return () => (s = (s * 9301 + 49297) % 233280) / 233280
}

function invalid(message) {
  return new ApiError(422, JSON.stringify([{ msg: message }]))
}

export function createDemoBackend(now = new Date()) {
  const year = now.getFullYear()
  const thisMonday = mondayOf(now)
  const weeks = []
  for (let i = WEEKS; i >= 0; i--) {
    const day = new Date(thisMonday)
    day.setDate(day.getDate() - 7 * i)
    weeks.push(toISODate(day))
  }

  const goal = (id, name, type, extra) => ({
    id, name, type, status: 'active', start_year: year - 1, end_year: year,
    target_days_per_week: null, target_value: null, unit: null, target_streak: null,
    created_at: now.toISOString(), ...extra,
  })
  const goals = [
    goal(1, 'Gym', 'binary_habit', { target_days_per_week: 4, target_streak: 8 }),
    goal(2, 'Read before bed', 'binary_habit', { target_days_per_week: 5, target_streak: 6, end_year: year + 2 }),
    goal(3, 'No phone after 10pm', 'binary_habit', { target_days_per_week: 6, target_streak: 4 }),
    goal(4, 'Steps', 'quantity_habit', { target_value: 10000, unit: 'steps', target_streak: 8 }),
    goal(5, 'Meditation', 'quantity_habit', { target_value: 20, unit: 'minutes', target_streak: 4, end_year: year + 4 }),
    goal(6, 'Sleep', 'quantity_habit', { target_value: 8, unit: 'hours', target_streak: 4 }),
    goal(7, 'Run a 5k', 'milestone'),
    goal(8, 'Learn piano', 'milestone', { end_year: year + 2 }),
    goal(9, 'Apply to grad school', 'milestone', { start_year: year, end_year: year + 5 }),
    goal(10, 'Read 30 books', 'quantity_habit', { target_value: 30, unit: 'books', target_streak: 4, start_year: year - 2, end_year: year - 1 }), // overdue
    goal(11, 'Old sketchbook', 'quantity_habit', { status: 'paused', target_value: 10, unit: 'pages', target_streak: 4 }),
  ]
  let nextId = 12

  // records[goalId][week] = the record body; notes[week] = general notes
  const records = {}
  const notes = {}
  const rnd = random(42)
  const BASE = { 4: 6500, 5: 12, 6: 6.6, 10: 1, 11: 8 }
  for (const g of goals) {
    records[g.id] = {}
    weeks.forEach((week, i) => {
      const isThisWeek = i === weeks.length - 1
      if (g.type !== 'milestone' && rnd() < 0.08 && !isThisWeek) return // a missed week
      if (g.type === 'binary_habit') {
        const target = g.target_days_per_week
        const done = Math.max(0, Math.min(7, Math.round(target - 2 + i / 9 + rnd() * 2.6)))
        const count = isThisWeek ? Math.min(done, 3) : done
        records[g.id][week] = { days: Array.from({ length: 7 }, (_, k) => k < count), note: null }
      } else if (g.type === 'quantity_habit') {
        if (g.status === 'paused' && i > 8) return
        const value = BASE[g.id] * (1 + i / 45 + (rnd() - 0.5) * 0.35)
        records[g.id][week] = { weekly_average: Math.round(value * 10) / 10, note: null }
      } else if (i % 2 === 1 || i >= weeks.length - 3) {
        const roll = rnd()
        const status = roll < 0.55 ? 'progress' : roll < 0.8 ? 'no_progress' : 'blocked'
        records[g.id][week] = {
          status,
          description: ['Booked the race entry', 'Short easy run', 'Waiting on references', 'Practised scales', 'Drafted a plan'][i % 5],
          next_steps: ['Long run on Saturday', 'Email two professors', 'Practise 15 minutes daily'][i % 3],
        }
      }
    })
  }
  notes[weeks.at(-2)] = 'Travel ate the midweek runs, but sleep was the best it has been in months.'
  notes[weeks.at(-3)] = 'Two strength sessions and a long Saturday run. Reading slipped.'

  const live = () => goals.filter((g) => !g.deletedAt)
  const find = (id) => live().find((g) => g.id === Number(id))
  const strip = ({ deletedAt, ...g }) => g // eslint-disable-line no-unused-vars
  const weekOf = (day) => toISODate(mondayOf(parseISODate(day)))

  function checkRecord(g, value) {
    if (g.type === 'binary_habit') {
      if (!Array.isArray(value.days) || value.days.length !== 7 || value.days.some((d) => typeof d !== 'boolean')) {
        return 'days: needs seven yes/no values'
      }
    } else if (g.type === 'quantity_habit') {
      if (typeof value.weekly_average !== 'number' || !Number.isFinite(value.weekly_average)) {
        return 'weekly_average: must be a number'
      }
    } else if (!['progress', 'no_progress', 'blocked'].includes(value.status)) {
      return 'status: must be progress, no_progress or blocked'
    }
    return null
  }

  function request(path, { method = 'GET', body } = {}) {
    const url = new URL(path, 'http://preview.local')
    const parts = url.pathname.split('/').filter(Boolean)

    if (parts[0] === 'goals') {
      if (parts.length === 1 && method === 'GET') return live().map(strip)
      if (parts.length === 1 && method === 'POST') {
        if (!body.name || !body.name.trim()) throw invalid('name: must not be empty')
        if (body.end_year < body.start_year) throw invalid('end_year must not be before start_year')
        const created = goal(nextId++, body.name.trim(), body.type, {
          status: 'active', start_year: body.start_year, end_year: body.end_year,
          target_days_per_week: body.target_days_per_week ?? null,
          target_value: body.target_value ?? null, unit: body.unit ?? null,
          target_streak: body.target_streak ?? null,
        })
        goals.push(created)
        records[created.id] = {}
        return strip(created)
      }
      const g = find(parts[1])
      if (!g) throw new ApiError(404, 'Goal not found')
      if (method === 'PATCH') {
        const next = { ...g, ...body }
        if (next.end_year < next.start_year) throw invalid('end_year must not be before start_year')
        Object.assign(g, next)
        return strip(g)
      }
      if (method === 'DELETE') {
        g.deletedAt = now.toISOString()
        return null
      }
    }

    if (parts[0] === 'chart-data' && method === 'GET') {
      const ids = url.searchParams.getAll('goals').map(Number)
      const from = url.searchParams.get('from')
      const wanted = ids.length ? ids : live().map((g) => g.id)
      const out = {}
      for (const id of wanted) {
        const g = find(id)
        if (!g) { out[id] = { type: null, weeks: [] }; continue }
        const list = Object.entries(records[id] ?? {})
          .filter(([week]) => !from || week >= weekOf(from))
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([week, rec]) => {
            if (g.type === 'binary_habit') return { week_start: week, days: rec.days }
            if (g.type === 'quantity_habit') return { week_start: week, weekly_average: rec.weekly_average }
            return { week_start: week, status: rec.status, description: rec.description, next_steps: rec.next_steps }
          })
        out[id] = { type: g.type, weeks: list }
      }
      return { goals: out }
    }

    if (parts[0] === 'entries') {
      if (parts.length === 1 && method === 'GET') {
        const all = new Set([...Object.keys(notes), ...Object.values(records).flatMap((r) => Object.keys(r))])
        return [...all].sort().reverse().map((week) => ({ week_start: week, general_notes: notes[week] ?? null }))
      }
      const week = weekOf(parts[1])
      if (method === 'GET') {
        const out = {}
        for (const g of live()) {
          const rec = records[g.id]?.[week]
          if (rec) out[g.id] = { type: g.type, ...rec }
        }
        return { week_start: week, general_notes: notes[week] ?? null, records: out }
      }
      if (method === 'PATCH') {
        const result = { week_start: week, general_notes: 'unchanged', goals: {} }
        if ('general_notes' in body) {
          if (body.general_notes === null) { delete notes[week]; result.general_notes = 'cleared' }
          else { notes[week] = body.general_notes; result.general_notes = 'saved' }
        }
        for (const [id, value] of Object.entries(body.goals ?? {})) {
          const g = find(id)
          if (!g) { result.goals[id] = { result: 'failed', message: 'Unknown goal' }; continue }
          if (value === null) { delete records[g.id][week]; result.goals[id] = { result: 'cleared' }; continue }
          const problem = checkRecord(g, value)
          if (problem) { result.goals[id] = { result: 'failed', message: problem }; continue }
          records[g.id][week] = value
          result.goals[id] = { result: 'saved' }
        }
        return result
      }
    }
    throw new ApiError(404, 'Not found')
  }

  // Async like the real thing, so the app's loading states behave the same.
  return { request: async (path, options) => request(path, options) }
}
