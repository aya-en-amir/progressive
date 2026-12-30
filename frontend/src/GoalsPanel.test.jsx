import userEvent from '@testing-library/user-event'
import { render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => vi.fn())
vi.mock('./api.js', () => ({ api }))
import GoalsPanel from './GoalsPanel.jsx'

const TODAY = new Date(2026, 11, 28)
const g = (id, name, type, status = 'active', extra = {}) => ({ id, name, type, status, start_year: 2026, end_year: 2027, ...extra })
let goals
const writes = () => api.mock.calls.filter(([, o]) => o?.method)
beforeEach(() => {
  goals = [
    g(1, 'Gym', 'binary_habit'),
    g(2, 'Steps', 'quantity_habit', 'paused', { unit: 'steps' }),
    g(3, 'Run a 5k', 'milestone', 'completed'),
  ]
  api.mockReset().mockImplementation(async (path, opts) => {
    if (path === '/goals' && !opts) return goals
    return {}
  })
})

describe('the goal list', () => {
  it('puts paused and completed goals after active ones within each group', async () => {
    api.mockImplementation(async () => [
      g(1, 'Old', 'quantity_habit', 'completed'),
      g(2, 'Resting', 'quantity_habit', 'paused'),
      g(3, 'Live', 'quantity_habit', 'active'),
      g(4, 'Gym', 'binary_habit', 'active'),
    ])
    render(<GoalsPanel today={TODAY} />)
    await screen.findByText('Live')
    const names = screen.getAllByRole('listitem').map((li) => li.querySelector('.goal-item-name').textContent)
    expect(names).toEqual(['Gym', 'Live', 'Resting', 'Old'])
  })

  it('lists every goal grouped by type, with status and years', async () => {
    render(<GoalsPanel today={TODAY} />)
    expect(await screen.findByText('Gym')).toBeInTheDocument()
    for (const heading of ['Daily habits', 'Quantity goals', 'Milestones']) {
      expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument()
    }
    const row = screen.getByText('Steps').closest('li')
    expect(within(row).getByText('paused')).toBeInTheDocument()
    expect(within(row).getByText('(2026–2027)')).toBeInTheDocument()
  })

  it('offers the right status actions for each status', async () => {
    render(<GoalsPanel today={TODAY} />)
    await screen.findByText('Gym')
    expect(screen.getByLabelText('Pause Gym')).toBeInTheDocument()
    expect(screen.getByLabelText('Mark Gym completed')).toBeInTheDocument()
    expect(screen.getByLabelText('Resume Steps')).toBeInTheDocument()
    expect(screen.getByLabelText('Mark Steps completed')).toBeInTheDocument()
    expect(screen.getByLabelText('Reopen Run a 5k')).toBeInTheDocument()
    expect(screen.queryByLabelText('Pause Run a 5k')).not.toBeInTheDocument()
  })

  it('pause, resume and reopen send the new status, then reload', async () => {
    const onChanged = vi.fn()
    render(<GoalsPanel today={TODAY} onChanged={onChanged} />)
    const user = userEvent.setup()
    await screen.findByText('Gym')
    await user.click(screen.getByLabelText('Pause Gym'))
    await user.click(screen.getByLabelText('Resume Steps'))
    await user.click(screen.getByLabelText('Reopen Run a 5k'))
    expect(writes().map(([p, o]) => [p, o.method, o.body])).toEqual([
      ['/goals/1', 'PATCH', { status: 'paused' }],
      ['/goals/2', 'PATCH', { status: 'active' }],
      ['/goals/3', 'PATCH', { status: 'active' }],
    ])
    expect(onChanged).toHaveBeenCalledTimes(3)
    expect(api.mock.calls.filter(([p, o]) => p === '/goals' && !o).length).toBeGreaterThan(3) // list reloaded
  })

  it('delete asks first, says history stays saved, and cancel sends nothing', async () => {
    render(<GoalsPanel today={TODAY} />)
    const user = userEvent.setup()
    await screen.findByText('Gym')
    await user.click(screen.getByLabelText('Delete Gym'))
    expect(screen.getByText(/Its history stays saved/)).toBeInTheDocument()
    await user.click(screen.getByLabelText('Cancel delete Gym'))
    expect(writes()).toHaveLength(0)
    expect(screen.getByLabelText('Delete Gym')).toBeInTheDocument()
  })

  it('confirming a delete sends DELETE for that goal only', async () => {
    render(<GoalsPanel today={TODAY} />)
    const user = userEvent.setup()
    await screen.findByText('Gym')
    await user.click(screen.getByLabelText('Delete Gym'))
    await user.click(screen.getByLabelText('Confirm delete Gym'))
    expect(writes()).toEqual([['/goals/1', { method: 'DELETE' }]])
  })

  it('a refused change shows the message and keeps the row', async () => {
    api.mockImplementation(async (path, opts) => {
      if (opts?.method === 'DELETE') throw Object.assign(new Error('Goal not found'), { status: 404 })
      return goals
    })
    render(<GoalsPanel today={TODAY} />)
    const user = userEvent.setup()
    await screen.findByText('Gym')
    await user.click(screen.getByLabelText('Delete Gym'))
    await user.click(screen.getByLabelText('Confirm delete Gym'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Goal not found')
    expect(screen.getByText('Gym')).toBeInTheDocument()
  })

  it('invites you to add a first goal when there are none', async () => {
    goals = []
    render(<GoalsPanel today={TODAY} />)
    expect(await screen.findByText(/Add your first goal/)).toBeInTheDocument()
  })
})

describe('adding a goal', () => {
  async function open() {
    render(<GoalsPanel today={TODAY} />)
    const user = userEvent.setup()
    await screen.findByText('Gym')
    await user.click(screen.getByRole('button', { name: 'Add goal' }))
    return user
  }
  const submit = (user) => user.click(screen.getByRole('button', { name: 'Add goal', description: '' }))

  it('shows only the fields for the chosen type; years default to this year', async () => {
    const user = await open()
    const form = screen.getByRole('form', { name: 'New goal' })
    expect(within(form).getByLabelText('Start year')).toHaveValue(2026)
    expect(within(form).getByLabelText('Days per week')).toBeInTheDocument()
    expect(within(form).queryByLabelText('Unit')).not.toBeInTheDocument()
    await user.click(within(form).getByRole('button', { name: 'Quantity goal' }))
    expect(within(form).getByLabelText('Unit')).toBeInTheDocument()
    expect(within(form).queryByLabelText('Days per week')).not.toBeInTheDocument()
    await user.click(within(form).getByRole('button', { name: 'Milestone' }))
    expect(within(form).queryByLabelText('Target streak (weeks)')).not.toBeInTheDocument()
  })

  it('adds a daily habit with the right body, closes the form and reloads', async () => {
    const onChanged = vi.fn()
    render(<GoalsPanel today={TODAY} onChanged={onChanged} />)
    const user = userEvent.setup()
    await screen.findByText('Gym')
    await user.click(screen.getByRole('button', { name: 'Add goal' }))
    const form = screen.getByRole('form', { name: 'New goal' })
    await user.type(within(form).getByLabelText('Name'), '  Stretch  ')
    await user.type(within(form).getByLabelText('Days per week'), '5')
    await user.type(within(form).getByLabelText('Target streak (weeks)'), '8')
    await user.click(within(form).getByRole('button', { name: 'Add goal' }))
    expect(writes()[0]).toEqual(['/goals', { method: 'POST', body: { name: 'Stretch', type: 'binary_habit', start_year: 2026, end_year: 2026, target_days_per_week: 5, target_streak: 8 } }])
    expect(screen.queryByRole('form', { name: 'New goal' })).not.toBeInTheDocument()
    expect(onChanged).toHaveBeenCalled()
  })

  it('adds a quantity goal and a milestone with only their own fields', async () => {
    const user = await open()
    let form = screen.getByRole('form', { name: 'New goal' })
    await user.click(within(form).getByRole('button', { name: 'Quantity goal' }))
    await user.type(within(form).getByLabelText('Name'), 'Meditation')
    await user.type(within(form).getByLabelText('Target value'), '20')
    await user.type(within(form).getByLabelText('Unit'), 'minutes')
    await user.type(within(form).getByLabelText('Target streak (weeks)'), '4')
    await user.clear(within(form).getByLabelText('End year'))
    await user.type(within(form).getByLabelText('End year'), '2030')
    await user.click(within(form).getByRole('button', { name: 'Add goal' }))
    expect(writes()[0][1].body).toEqual({ name: 'Meditation', type: 'quantity_habit', start_year: 2026, end_year: 2030, target_value: 20, unit: 'minutes', target_streak: 4 })

    await user.click(screen.getByRole('button', { name: 'Add goal' }))
    form = screen.getByRole('form', { name: 'New goal' })
    await user.click(within(form).getByRole('button', { name: 'Milestone' }))
    await user.type(within(form).getByLabelText('Name'), 'Grad school')
    await user.click(within(form).getByRole('button', { name: 'Add goal' }))
    expect(writes()[1][1].body).toEqual({ name: 'Grad school', type: 'milestone', start_year: 2026, end_year: 2026 })
  })

  it.each([
    ['a missing name', {}, /name/i],
    ['days outside 1-7', { name: 'X', days: '9', streak: '4' }, /between 1 and 7/],
    ['a missing streak', { name: 'X', days: '3' }, /streak/i],
  ])('refuses %s without sending anything', async (_label, values, message) => {
    const user = await open()
    const form = screen.getByRole('form', { name: 'New goal' })
    if (values.name) await user.type(within(form).getByLabelText('Name'), values.name)
    if (values.days) await user.type(within(form).getByLabelText('Days per week'), values.days)
    if (values.streak) await user.type(within(form).getByLabelText('Target streak (weeks)'), values.streak)
    await user.click(within(form).getByRole('button', { name: 'Add goal' }))
    expect(within(form).getByRole('alert')).toHaveTextContent(message)
    expect(writes()).toHaveLength(0)
  })

  it('refuses an end year before the start year', async () => {
    const user = await open()
    const form = screen.getByRole('form', { name: 'New goal' })
    await user.type(within(form).getByLabelText('Name'), 'X')
    await user.type(within(form).getByLabelText('Days per week'), '3')
    await user.type(within(form).getByLabelText('Target streak (weeks)'), '4')
    await user.clear(within(form).getByLabelText('End year'))
    await user.type(within(form).getByLabelText('End year'), '2020')
    await user.click(within(form).getByRole('button', { name: 'Add goal' }))
    expect(within(form).getByRole('alert')).toHaveTextContent(/cannot be before/)
    expect(writes()).toHaveLength(0)
  })

  it('shows the backend message in plain words and keeps the form open', async () => {
    api.mockImplementation(async (path, opts) => {
      if (opts?.method === 'POST') throw Object.assign(new Error(JSON.stringify([{ msg: 'Value error, a habit needs target_streak' }])), { status: 422 })
      return goals
    })
    const user = await open()
    const form = screen.getByRole('form', { name: 'New goal' })
    await user.type(within(form).getByLabelText('Name'), 'X')
    await user.type(within(form).getByLabelText('Days per week'), '3')
    await user.type(within(form).getByLabelText('Target streak (weeks)'), '4')
    await user.click(within(form).getByRole('button', { name: 'Add goal' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('a habit needs target_streak')
    expect(screen.getByRole('form', { name: 'New goal' })).toBeInTheDocument()
  })

  it('cancel closes the form', async () => {
    const user = await open()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('form', { name: 'New goal' })).not.toBeInTheDocument()
  })
})

describe('editing a goal', () => {
  it('opens a form filled with the goal, with no type choice, and PATCHes the new values', async () => {
    goals = [g(1, 'Gym', 'binary_habit', 'active', { target_days_per_week: 3, target_streak: 8 })]
    api.mockImplementation(async (path, opts) => (path === '/goals' && !opts ? goals : {}))
    render(<GoalsPanel today={TODAY} />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Edit Gym' }))
    const form = screen.getByRole('form', { name: 'Edit Gym' })
    expect(within(form).queryByRole('group', { name: 'Goal type' })).not.toBeInTheDocument()
    expect(within(form).getByLabelText('Name')).toHaveValue('Gym')
    expect(within(form).getByLabelText('Days per week')).toHaveValue(3)
    await user.clear(within(form).getByLabelText('End year'))
    await user.type(within(form).getByLabelText('End year'), '2030')
    await user.clear(within(form).getByLabelText('Days per week'))
    await user.type(within(form).getByLabelText('Days per week'), '4')
    await user.click(within(form).getByRole('button', { name: 'Save changes' }))
    expect(writes()).toEqual([
      ['/goals/1', { method: 'PATCH', body: { name: 'Gym', start_year: 2026, end_year: 2030, target_streak: 8, target_days_per_week: 4 } }],
    ])
    expect(screen.queryByRole('form', { name: 'Edit Gym' })).not.toBeInTheDocument()
  })

  it('checks the same rules as adding, and Cancel changes nothing', async () => {
    goals = [g(2, 'Steps', 'quantity_habit', 'active', { target_value: 8000, unit: 'steps', target_streak: 4 })]
    api.mockImplementation(async (path, opts) => (path === '/goals' && !opts ? goals : {}))
    render(<GoalsPanel today={TODAY} />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Edit Steps' }))
    const form = screen.getByRole('form', { name: 'Edit Steps' })
    await user.clear(within(form).getByLabelText('Unit'))
    await user.click(within(form).getByRole('button', { name: 'Save changes' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Add a unit')
    await user.click(within(form).getByRole('button', { name: 'Cancel' }))
    expect(writes()).toHaveLength(0)
    expect(screen.getByText('Steps')).toBeInTheDocument()
  })
})
