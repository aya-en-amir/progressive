import userEvent from '@testing-library/user-event'
import { render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => vi.fn())
vi.mock('./api.js', () => ({ api }))
import EntrySlip from './EntrySlip.jsx'

const TODAY = new Date(2026, 11, 27) // Sunday; week of Mon 21 Dec
const g = (id, name, type, extra = {}) => ({ id, name, type, status: 'active', start_year: 2026, end_year: 2026, ...extra })
const GOALS = [
  g(1, 'Gym', 'binary_habit', { target_days_per_week: 3 }),
  g(2, 'Steps', 'quantity_habit', { unit: 'steps' }),
  g(3, 'Run a 5k', 'milestone'),
  g(4, 'Paused', 'quantity_habit', { status: 'paused', unit: 'x' }),
]
let entry
const patches = () => api.mock.calls.filter(([, o]) => o?.method === 'PATCH')
beforeEach(() => {
  entry = { week_start: '2026-12-21', general_notes: null, records: {} }
  api.mockReset().mockImplementation(async (path, opts) => {
    if (path === '/goals') return GOALS
    if (path.startsWith('/entries/') && !opts) return entry
    throw new Error('unexpected ' + path)
  })
})

describe('EntrySlip', () => {
  it('opens on the current week and lists active goals grouped by type', async () => {
    render(<EntrySlip today={TODAY} />)
    expect(await screen.findByText(/Week of/)).toHaveTextContent(/21/)
    expect(api).toHaveBeenCalledWith('/entries/2026-12-27')
    expect(screen.getByText('Daily habits')).toBeInTheDocument()
    expect(screen.getByText('Quantity goals')).toBeInTheDocument()
    expect(screen.getByText('Milestones')).toBeInTheDocument()
    expect(screen.queryByText('Paused')).not.toBeInTheDocument()
    // nothing is logged yet, so every goal starts collapsed with a + button
    expect(screen.queryByLabelText('Gym Mon')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Steps weekly average')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add progress for Gym' })).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(screen.getByRole('button', { name: 'Add progress for Gym' }))
    expect(screen.getAllByLabelText(/^Gym (Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/)).toHaveLength(7)
    expect(screen.queryByRole('button', { name: /^Clear/ })).not.toBeInTheDocument()
  })

  it('loads an existing record for the week', async () => {
    entry = {
      week_start: '2026-12-21', general_notes: 'Busy week',
      records: {
        1: { type: 'binary_habit', days: [true, true, false, false, false, false, false], note: null },
        2: { type: 'quantity_habit', weekly_average: 8500, note: 'hills' },
        3: { type: 'milestone', status: 'blocked', description: 'Knee', next_steps: 'Physio' },
      },
    }
    render(<EntrySlip today={TODAY} />)
    await screen.findByText(/Week of/)
    expect(screen.getByLabelText('Gym Tue')).toBeChecked()
    expect(screen.getByLabelText('Gym Wed')).not.toBeChecked()
    expect(screen.getByLabelText('Steps weekly average')).toHaveValue('8500')
    expect(screen.getByLabelText('Run a 5k status')).toHaveValue('blocked')
    expect(screen.getByLabelText('Run a 5k next steps')).toHaveValue('Physio')
    expect(screen.getByLabelText('General notes')).toHaveValue('Busy week')
  })

  it('sends only what changed, and marks it saved', async () => {
    api.mockImplementation(async (path, opts) => {
      if (path === '/goals') return GOALS
      if (opts?.method === 'PATCH') return { week_start: '2026-12-21', general_notes: 'unchanged', goals: { 2: { result: 'saved' } } }
      return entry
    })
    const onSaved = vi.fn()
    render(<EntrySlip today={TODAY} onSaved={onSaved} />)
    const user = userEvent.setup()
    await screen.findByText(/Week of/)
    await user.click(screen.getByRole('button', { name: 'Add progress for Steps' }))
    await user.type(screen.getByLabelText('Steps weekly average'), '9000')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(patches()[0]).toEqual(['/entries/2026-12-27', { method: 'PATCH', body: { goals: { 2: { weekly_average: 9000, note: null } } } }])
    expect(within(screen.getByTestId('goal-2')).getByText(/Saved/)).toBeInTheDocument()
    expect(onSaved).toHaveBeenCalled()
    // saved goals are no longer "changed": saving again sends nothing
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(patches()).toHaveLength(1)
    expect(screen.getByRole('status')).toHaveTextContent('Nothing to save')
  })

  it('marks each goal with its due-year color band', async () => {
    render(<EntrySlip today={TODAY} />)
    await screen.findByText(/Week of/)
    expect(screen.getByTestId('goal-1')).toHaveAttribute('data-band', '0') // due this year
    expect(screen.getByTestId('goal-1')).toHaveAttribute('title', 'Due this year')
  })

  it('a failed goal stays editable and red while the others show as saved', async () => {
    api.mockImplementation(async (path, opts) => {
      if (path === '/goals') return GOALS
      if (opts?.method === 'PATCH')
        return {
          week_start: '2026-12-21', general_notes: 'saved',
          goals: { 2: { result: 'saved' }, 3: { result: 'failed', message: 'status: bad' } },
        }
      return entry
    })
    render(<EntrySlip today={TODAY} />)
    const user = userEvent.setup()
    await screen.findByText(/Week of/)
    await user.click(screen.getByRole('button', { name: 'Add progress for Steps' }))
    await user.click(screen.getByRole('button', { name: 'Add progress for Run a 5k' }))
    await user.type(screen.getByLabelText('Steps weekly average'), '5')
    await user.selectOptions(screen.getByLabelText('Run a 5k status'), 'progress')
    await user.type(screen.getByLabelText('General notes'), 'hello')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(patches()[0][1].body).toEqual({
      general_notes: 'hello',
      goals: { 2: { weekly_average: 5, note: null }, 3: { status: 'progress', description: null, next_steps: null } },
    })
    expect(within(screen.getByTestId('goal-2')).getByText(/Saved/)).toBeInTheDocument()
    const failed = screen.getByTestId('goal-3')
    expect(failed).toHaveClass('failed')
    expect(within(failed).getByRole('alert')).toHaveTextContent('status: bad')
    expect(screen.getByLabelText('Run a 5k status')).toBeEnabled()
    // editing the failed goal clears its red state; the saved one is untouched
    await user.selectOptions(screen.getByLabelText('Run a 5k status'), 'blocked')
    expect(screen.getByTestId('goal-3')).not.toHaveClass('failed')
  })

  it('a number that is not a number is rejected before sending', async () => {
    render(<EntrySlip today={TODAY} />)
    const user = userEvent.setup()
    await screen.findByText(/Week of/)
    await user.click(screen.getByRole('button', { name: 'Add progress for Steps' }))
    await user.type(screen.getByLabelText('Steps weekly average'), '12abc')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(patches()).toHaveLength(0)
    expect(within(screen.getByTestId('goal-2')).getByRole('alert')).toHaveTextContent('Enter a number')
  })

  it('blanking an existing record sends null; ticking a day records the week', async () => {
    entry = { ...entry, records: { 2: { type: 'quantity_habit', weekly_average: 100, note: null } } }
    api.mockImplementation(async (path, opts) => {
      if (path === '/goals') return GOALS
      if (opts?.method === 'PATCH') return { week_start: '2026-12-21', general_notes: 'unchanged', goals: { 1: { result: 'saved' }, 2: { result: 'cleared' } } }
      return entry
    })
    render(<EntrySlip today={TODAY} />)
    const user = userEvent.setup()
    await screen.findByText(/Week of/)
    await user.clear(screen.getByLabelText('Steps weekly average'))
    await user.click(screen.getByRole('button', { name: 'Add progress for Gym' }))
    await user.click(screen.getByLabelText('Gym Mon'))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(patches()[0][1].body.goals).toEqual({
      1: { days: [true, false, false, false, false, false, false], note: null },
      2: null,
    })
  })

  it('collapsing a saved goal clears its record on Save; opening it again restores nothing unsaved', async () => {
    entry = { ...entry, records: { 1: { type: 'binary_habit', days: [true, true, false, false, false, false, false], note: 'x' } } }
    api.mockImplementation(async (path, opts) => {
      if (path === '/goals') return GOALS
      if (opts?.method === 'PATCH') return { week_start: '2026-12-21', general_notes: 'unchanged', goals: { 1: { result: 'cleared' } } }
      return entry
    })
    render(<EntrySlip today={TODAY} />)
    const user = userEvent.setup()
    await screen.findByText(/Week of/)
    // already logged, so it starts expanded
    expect(screen.getByLabelText('Gym Mon')).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Remove progress for Gym' }))
    expect(screen.queryByLabelText('Gym Mon')).not.toBeInTheDocument()
    expect(within(screen.getByTestId('goal-1')).getByText(/edited/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(patches()[0][1].body.goals).toEqual({ 1: null })
  })

  it('a goal opened and closed again without saving sends nothing; a typed value on a collapsed goal is not sent', async () => {
    render(<EntrySlip today={TODAY} />)
    const user = userEvent.setup()
    await screen.findByText(/Week of/)
    await user.click(screen.getByRole('button', { name: 'Add progress for Steps' }))
    await user.type(screen.getByLabelText('Steps weekly average'), '4000')
    await user.click(screen.getByRole('button', { name: 'Remove progress for Steps' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(patches()).toHaveLength(0)
    expect(screen.getByRole('status')).toHaveTextContent('Nothing to save')
  })

  it('opening a daily habit records the week even with no days ticked', async () => {
    api.mockImplementation(async (path, opts) => {
      if (path === '/goals') return GOALS
      if (opts?.method === 'PATCH') return { week_start: '2026-12-21', general_notes: 'unchanged', goals: { 1: { result: 'saved' } } }
      return entry
    })
    render(<EntrySlip today={TODAY} />)
    const user = userEvent.setup()
    await screen.findByText(/Week of/)
    await user.click(screen.getByRole('button', { name: 'Add progress for Gym' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(patches()[0][1].body.goals).toEqual({ 1: { days: [false, false, false, false, false, false, false], note: null } })
  })

  it('a server error keeps the typing and says nothing was saved', async () => {
    api.mockImplementation(async (path, opts) => {
      if (path === '/goals') return GOALS
      if (opts?.method === 'PATCH') throw Object.assign(new Error('Database error. Nothing was saved.'), { status: 500 })
      return entry
    })
    const onSaved = vi.fn()
    render(<EntrySlip today={TODAY} onSaved={onSaved} />)
    const user = userEvent.setup()
    await screen.findByText(/Week of/)
    await user.click(screen.getByRole('button', { name: 'Add progress for Steps' }))
    await user.type(screen.getByLabelText('Steps weekly average'), '7')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/Nothing was saved/)
    expect(screen.getByLabelText('Steps weekly average')).toHaveValue('7')
    expect(within(screen.getByTestId('goal-2')).queryByText(/Saved/)).not.toBeInTheDocument()
    expect(onSaved).not.toHaveBeenCalled()
  })
})
