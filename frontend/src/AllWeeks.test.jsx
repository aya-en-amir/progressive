import userEvent from '@testing-library/user-event'
import { render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => vi.fn())
vi.mock('./api.js', () => ({ api }))
import AllWeeks, { weeksNewestFirst } from './AllWeeks.jsx'

const TODAY = new Date(2026, 11, 27) // week of Mon 21 Dec 2026
const g = (id, name, type, extra = {}) => ({ id, name, type, status: 'active', start_year: 2026, end_year: 2026, ...extra })
const GOALS = [
  g(1, 'Gym', 'binary_habit', { target_days_per_week: 3 }),
  g(2, 'Steps', 'quantity_habit', { unit: 'steps' }),
  g(3, 'Run a 5k', 'milestone'),
  g(4, 'Old plan', 'quantity_habit', { status: 'paused', unit: 'x' }),
  g(5, 'Done thing', 'milestone', { status: 'completed' }),
]
const days = (n) => Array.from({ length: 7 }, (_, i) => i < n)
const SERIES = {
  1: { weeks: [{ week_start: '2026-12-21', days: days(3) }, { week_start: '2026-12-14', days: days(1) }] },
  2: { weeks: [{ week_start: '2026-12-21', weekly_average: 8500 }] },
  3: { weeks: [{ week_start: '2026-12-14', status: 'blocked', description: 'x', next_steps: 'y' }] },
  4: { weeks: [{ week_start: '2026-12-21', weekly_average: 5 }] },
  5: { weeks: [] },
}
let entry
const patches = () => api.mock.calls.filter(([, o]) => o?.method === 'PATCH')
beforeEach(() => {
  entry = { week_start: '2026-12-21', general_notes: null, records: {} }
  api.mockReset().mockImplementation(async (path, opts) => {
    if (path === '/goals') return GOALS
    if (path.startsWith('/chart-data')) return { goals: SERIES }
    if (path === '/entries') return [{ week_start: '2026-12-21', general_notes: 'Busy week' }]
    if (path.startsWith('/entries/') && !opts) return entry
    if (opts?.method === 'PATCH') return { week_start: '2026-12-21', general_notes: 'unchanged', goals: {} }
    throw new Error('unexpected ' + path)
  })
})
const bodyRows = (container) => [...container.querySelectorAll('tbody tr')]

describe('weeksNewestFirst', () => {
  it('lists Mondays from newest to oldest, inclusive', () => {
    expect(weeksNewestFirst(new Date(2026, 11, 7), new Date(2026, 11, 21))).toEqual(['2026-12-21', '2026-12-14', '2026-12-07'])
  })
})

describe('AllWeeks grid', () => {
  it('has the newest week at the top, from January of the earliest start year', async () => {
    const { container } = render(<AllWeeks today={TODAY} />)
    await screen.findByText('Gym')
    const rows = bodyRows(container)
    expect(within(rows[0]).getByRole('rowheader')).toHaveTextContent(/21/)
    expect(within(rows[1]).getByRole('rowheader')).toHaveTextContent(/14/)
    // 29 Dec 2025 is the Monday of the week containing 1 Jan 2026; 26 rows per page
    expect(rows).toHaveLength(26)
  })

  it('shows only active goals as columns, grouped by type, then toggles add paused/completed', async () => {
    render(<AllWeeks today={TODAY} />)
    const user = userEvent.setup()
    await screen.findByText('Gym')
    expect(screen.getByText('Daily habits')).toBeInTheDocument()
    expect(screen.queryByText(/Old plan/)).not.toBeInTheDocument()
    await user.click(screen.getByLabelText('Show paused goals'))
    expect(screen.getByText(/Old plan/)).toBeInTheDocument()
    expect(screen.queryByText(/Done thing/)).not.toBeInTheDocument()
    await user.click(screen.getByLabelText('Show completed goals'))
    expect(screen.getByText(/Done thing/)).toBeInTheDocument()
  })

  it('shows each type of record in its cell, and general notes', async () => {
    const { container } = render(<AllWeeks today={TODAY} />)
    await screen.findByText('Gym')
    const [latest, previous] = bodyRows(container)
    expect(within(latest).getByLabelText(/^Gym, week of/)).toHaveTextContent('3/3 ✓')
    expect(within(latest).getByLabelText(/^Steps, week of/)).toHaveTextContent('8,500')
    expect(within(latest).getByLabelText(/^General notes/)).toHaveTextContent('Busy week')
    expect(within(previous).getByLabelText(/^Gym, week of/)).toHaveTextContent('1/3')
    expect(within(previous).getByLabelText(/^Gym, week of/)).not.toHaveTextContent('✓')
    const blocked = within(previous).getByLabelText(/^Run a 5k, week of/)
    expect(blocked).toHaveClass('blocked')
    expect(blocked).toHaveTextContent('✕')
    expect(within(latest).getByLabelText(/^Run a 5k, week of/)).toHaveClass('empty')
  })

  it('pages through long histories', async () => {
    const { container } = render(<AllWeeks today={TODAY} />)
    const user = userEvent.setup()
    await screen.findByText('Gym')
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument() // 52 weeks (29 Dec 2025 - 21 Dec 2026)
    expect(screen.getByRole('button', { name: /Newer/ })).toBeDisabled()
    const first = within(bodyRows(container)[0]).getByRole('rowheader').textContent
    await user.click(screen.getByRole('button', { name: /Older/ }))
    expect(screen.getByText('Page 2 of 2')).toBeInTheDocument()
    expect(within(bodyRows(container)[0]).getByRole('rowheader').textContent).not.toBe(first)
    expect(screen.getByRole('button', { name: /Older/ })).toBeDisabled()
    expect(bodyRows(container).length).toBeLessThanOrEqual(26)
  })
})

describe('editing a cell', () => {
  it('loads that week, saves one goal for that week, then reloads the grid', async () => {
    entry = { ...entry, records: { 2: { type: 'quantity_habit', weekly_average: 8500, note: null } } }
    const onSaved = vi.fn()
    render(<AllWeeks today={TODAY} onSaved={onSaved} />)
    const user = userEvent.setup()
    await screen.findByText('Gym')
    await user.click(screen.getAllByLabelText(/^Steps, week of/)[0])
    const dialog = await screen.findByRole('dialog')
    expect(api).toHaveBeenCalledWith('/entries/2026-12-21')
    const input = await within(dialog).findByLabelText('Steps weekly average')
    expect(input).toHaveValue('8500')
    await user.clear(input)
    await user.type(input, '9000')
    const before = api.mock.calls.length
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(patches()[0]).toEqual(['/entries/2026-12-21', { method: 'PATCH', body: { goals: { 2: { weekly_average: 9000, note: null } } } }])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(onSaved).toHaveBeenCalled()
    expect(api.mock.calls.length).toBeGreaterThan(before + 1) // grid data reloaded
  })

  it('an empty cell can be filled in for an old week', async () => {
    render(<AllWeeks today={TODAY} />)
    const user = userEvent.setup()
    await screen.findByText('Gym')
    await user.click(screen.getAllByLabelText(/^Run a 5k, week of/)[0]) // newest week: no record
    const dialog = await screen.findByRole('dialog')
    await user.selectOptions(await within(dialog).findByLabelText('Run a 5k status'), 'progress')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(patches()[0][1].body).toEqual({ goals: { 3: { status: 'progress', description: null, next_steps: null } } })
  })

  it('a failed save keeps the editor open with the message; cancel closes without saving', async () => {
    api.mockImplementation(async (path, opts) => {
      if (path === '/goals') return GOALS
      if (path.startsWith('/chart-data')) return { goals: SERIES }
      if (path === '/entries') return []
      if (opts?.method === 'PATCH') return { week_start: '2026-12-21', general_notes: 'unchanged', goals: { 3: { result: 'failed', message: 'status: bad' } } }
      return entry
    })
    render(<AllWeeks today={TODAY} />)
    const user = userEvent.setup()
    await screen.findByText('Gym')
    await user.click(screen.getAllByLabelText(/^Run a 5k, week of/)[0])
    const dialog = await screen.findByRole('dialog')
    await user.selectOptions(await within(dialog).findByLabelText('Run a 5k status'), 'progress')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('status: bad')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(patches()).toHaveLength(1)
  })

  it('edits a week\'s general notes', async () => {
    entry = { ...entry, general_notes: 'Busy week' }
    render(<AllWeeks today={TODAY} />)
    const user = userEvent.setup()
    await screen.findByText('Gym')
    await user.click(screen.getAllByLabelText(/^General notes, week of/)[0])
    const dialog = await screen.findByRole('dialog')
    const box = await within(dialog).findByLabelText('General notes')
    expect(box).toHaveValue('Busy week')
    await user.clear(box)
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(patches()[0][1].body).toEqual({ goals: {}, general_notes: null })
  })

  it('saving without changes just closes the editor', async () => {
    render(<AllWeeks today={TODAY} />)
    const user = userEvent.setup()
    await screen.findByText('Gym')
    await user.click(screen.getAllByLabelText(/^Steps, week of/)[0])
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByLabelText('Steps weekly average')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(patches()).toHaveLength(0)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
