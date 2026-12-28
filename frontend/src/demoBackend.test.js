import { describe, expect, it } from 'vitest'
import { ApiError } from './apiError.js'
import { createDemoBackend } from './demoBackend.js'

const NOW = new Date(2026, 11, 28) // a Monday
const fresh = () => createDemoBackend(NOW).request
const goalsOf = async (req) => req('/goals')

describe('the sample data', () => {
  it('has every goal type, a paused goal, and one overdue active goal', async () => {
    const goals = await goalsOf(fresh())
    expect(new Set(goals.map((g) => g.type))).toEqual(new Set(['binary_habit', 'quantity_habit', 'milestone']))
    expect(goals.some((g) => g.status === 'paused')).toBe(true)
    expect(goals.some((g) => g.status === 'active' && g.end_year < 2026)).toBe(true)
  })

  it('is the same every time (so the charts look the same on each visit)', async () => {
    const a = await fresh()('/chart-data?goals=4')
    const b = await fresh()('/chart-data?goals=4')
    expect(a).toEqual(b)
  })

  it('follows the real backend\'s shapes for chart data, with gaps and a from limit', async () => {
    const req = fresh()
    const { goals } = await req('/chart-data?goals=1&goals=4&goals=7&goals=999')
    expect(goals[1].type).toBe('binary_habit')
    expect(goals[1].weeks[0]).toEqual({ week_start: expect.any(String), days: expect.any(Array) })
    expect(goals[4].weeks[0]).toHaveProperty('weekly_average')
    expect(goals[7].weeks[0]).toHaveProperty('status')
    expect(goals[999]).toEqual({ type: null, weeks: [] })
    const limited = await req('/chart-data?goals=4&from=2026-12-01')
    expect(limited.goals[4].weeks.every((w) => w.week_start >= '2026-11-30')).toBe(true) // Monday of that week
  })
})

describe('saving (in memory only)', () => {
  it('saves a week, reads it back, and lists the week', async () => {
    const req = fresh()
    const body = { general_notes: 'hi', goals: { 4: { weekly_average: 9000, note: null } } }
    const result = await req('/entries/2026-12-30', { method: 'PATCH', body }) // a Wednesday
    expect(result).toEqual({ week_start: '2026-12-28', general_notes: 'saved', goals: { 4: { result: 'saved' } } })
    const week = await req('/entries/2026-12-28')
    expect(week.general_notes).toBe('hi')
    expect(week.records[4].weekly_average).toBe(9000)
    expect((await req('/entries'))[0].week_start).toBe('2026-12-28')
  })

  it('reports an invalid goal as failed while saving the others', async () => {
    const req = fresh()
    const body = { goals: { 4: { weekly_average: 'lots' }, 8: { status: 'progress', description: null, next_steps: null } } }
    const { goals } = await req('/entries/2026-12-28', { method: 'PATCH', body })
    expect(goals[4].result).toBe('failed')
    expect(goals[8].result).toBe('saved')
  })

  it('null clears a record and a null note clears the notes', async () => {
    const req = fresh()
    await req('/entries/2026-12-28', { method: 'PATCH', body: { general_notes: 'x', goals: { 4: { weekly_average: 1, note: null } } } })
    const result = await req('/entries/2026-12-28', { method: 'PATCH', body: { general_notes: null, goals: { 4: null } } })
    expect(result).toMatchObject({ general_notes: 'cleared', goals: { 4: { result: 'cleared' } } })
    const week = await req('/entries/2026-12-28')
    expect(week.records[4]).toBeUndefined()
    expect(week.general_notes).toBeNull()
  })

  it('changes do not leak between separate previews', async () => {
    const one = fresh()
    await one('/entries/2026-12-28', { method: 'PATCH', body: { general_notes: 'mine', goals: {} } })
    const two = fresh()
    expect((await two('/entries/2026-12-28')).general_notes).toBeNull()
  })
})

describe('managing goals (in memory only)', () => {
  it('adds, pauses and deletes a goal; deleted goals vanish everywhere', async () => {
    const req = fresh()
    const created = await req('/goals', { method: 'POST', body: { name: ' Stretch ', type: 'binary_habit', start_year: 2026, end_year: 2026, target_days_per_week: 5, target_streak: 8 } })
    expect(created).toMatchObject({ name: 'Stretch', status: 'active', target_days_per_week: 5 })
    expect(created).not.toHaveProperty('deletedAt')
    expect((await req(`/goals/${created.id}`, { method: 'PATCH', body: { status: 'paused' } })).status).toBe('paused')
    expect(await req(`/goals/${created.id}`, { method: 'DELETE' })).toBeNull()
    expect((await goalsOf(req)).some((g) => g.id === created.id)).toBe(false)
    expect((await req(`/chart-data?goals=${created.id}`)).goals[created.id]).toEqual({ type: null, weeks: [] })
    await expect(req(`/goals/${created.id}`, { method: 'PATCH', body: { status: 'active' } })).rejects.toMatchObject({ status: 404 })
  })

  it('refuses an end year before the start year in the same shape as the real backend', async () => {
    const req = fresh()
    const error = await req('/goals/1', { method: 'PATCH', body: { end_year: 2000 } }).catch((e) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(422)
    expect(JSON.parse(error.message)[0].msg).toMatch(/end_year/)
  })

  it('an unknown route is a 404', async () => {
    await expect(fresh()('/nope')).rejects.toMatchObject({ status: 404 })
  })
})
