import userEvent from '@testing-library/user-event'
import { render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => vi.fn())
vi.mock('./api.js', () => ({ api }))
import BinaryHabitView from './BinaryHabitView.jsx'

const TODAY = new Date(2026, 11, 27)
const bin = (id, name, days, extra = {}) => ({
  id, name, type: 'binary_habit', status: 'active', start_year: 2026, end_year: 2026,
  target_days_per_week: days, target_streak: 8, ...extra,
})
const wk = (week_start, n) => ({ week_start, days: Array.from({ length: 7 }, (_, i) => i < n) })
const GOALS = [
  bin(1, 'Gym', 3),
  bin(2, 'Reading', 5),
  bin(3, 'Paused one', 3, { status: 'paused' }),
  { id: 4, name: 'Steps', type: 'quantity_habit', status: 'active', unit: 'steps', start_year: 2026, end_year: 2026 },
]
const CHART = {
  goals: {
    1: { weeks: [wk('2026-12-07', 3), wk('2026-12-14', 3), wk('2026-12-21', 2)] },
    2: { weeks: [wk('2026-12-14', 5), wk('2026-12-21', 6)] },
  },
}

beforeEach(() => {
  api.mockReset().mockImplementation(async (path) => (path === '/goals' ? GOALS : CHART))
})

describe('BinaryHabitView', () => {
  it('paused and completed goals have separate toggles, off by default', async () => {
    api.mockImplementation(async (path) =>
      path === '/goals'
        ? [...GOALS, bin(5, 'Finished', 3, { status: 'completed' })]
        : { goals: { ...CHART.goals, 3: { weeks: [wk('2026-12-21', 1)] }, 5: { weeks: [wk('2026-12-21', 1)] } } },
    )
    render(<BinaryHabitView today={TODAY} />)
    const user = userEvent.setup()
    await screen.findByText(/^Week of/)
    expect(screen.getByLabelText('Show paused goals')).not.toBeChecked()
    expect(screen.getByLabelText('Show completed goals')).not.toBeChecked()
    await user.click(screen.getByLabelText('Show paused goals'))
    expect(screen.getByText(/Paused one/)).toBeInTheDocument()
    expect(screen.queryByText(/Finished/)).not.toBeInTheDocument()
    await user.click(screen.getByLabelText('Show completed goals'))
    expect(screen.getByText(/Finished/)).toBeInTheDocument()
    await user.click(screen.getByLabelText('Show paused goals'))
    expect(screen.queryByText(/Paused one/)).not.toBeInTheDocument()
    expect(api).toHaveBeenCalledTimes(2) // goals + records, no new requests
  })

  it('shows active binary goals only, for the latest recorded week', async () => {
    render(<BinaryHabitView today={TODAY} />)
    // the date format follows the browser's locale, so check its parts
    const label = await screen.findByText(/^Week of/)
    expect(label).toHaveTextContent(/21/)
    expect(label).toHaveTextContent(/2026/)
    expect(screen.getByText(/Gym/)).toBeInTheDocument()
    expect(screen.queryByText(/Paused one/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Steps/)).not.toBeInTheDocument()
    expect(api).toHaveBeenCalledWith('/chart-data?goals=1&goals=2&goals=3')
  })

  it('has one slot per target day, filled by days done, with a done/target summary', async () => {
    const { container } = render(<BinaryHabitView today={TODAY} />)
    await screen.findByText(/Week of/)
    const [gym] = container.querySelectorAll('.habit-row')
    expect(gym.querySelectorAll('.slot')).toHaveLength(3)
    expect(gym.querySelectorAll('.slot.filled')).toHaveLength(2)
    expect(within(gym).getByLabelText('2 of 3 days done')).toBeInTheDocument()
    expect(within(gym).getByText('2/3')).toBeInTheDocument()
    expect(within(gym).queryByLabelText('target reached')).not.toBeInTheDocument()
  })

  it('shows the real count when the target is exceeded, with a check mark and streak', async () => {
    const { container } = render(<BinaryHabitView today={TODAY} />)
    await screen.findByText(/Week of/)
    const reading = container.querySelectorAll('.habit-row')[1]
    expect(reading.querySelectorAll('.slot.filled')).toHaveLength(5) // slots capped at the target
    expect(within(reading).getByText(/6\/5/)).toBeInTheDocument()
    expect(within(reading).getByLabelText('target reached')).toBeInTheDocument()
    expect(within(reading).getByText('Streak: 2 of 8 weeks')).toBeInTheDocument()
  })

  it('the streak is 0 when the shown week missed the target', async () => {
    render(<BinaryHabitView today={TODAY} />)
    await screen.findByText(/Week of/)
    expect(screen.getByText('Streak: 0 of 8 weeks')).toBeInTheDocument() // Gym: 2 of 3 this week
  })

  it('shows a no-record state for a goal without a record that week', async () => {
    api.mockImplementation(async (path) =>
      path === '/goals' ? GOALS : { goals: { 1: CHART.goals[1], 2: { weeks: [wk('2026-12-14', 5)] } } },
    )
    const { container } = render(<BinaryHabitView today={TODAY} />)
    await screen.findByText(/Week of/)
    const reading = container.querySelectorAll('.habit-row')[1]
    expect(within(reading).getByLabelText('no record for this week')).toBeInTheDocument()
    expect(within(reading).getByText('–')).toBeInTheDocument()
  })

  it('says so when there are no active binary goals, and shows errors', async () => {
    api.mockImplementation(async () => [GOALS[3]])
    const first = render(<BinaryHabitView today={TODAY} />)
    expect(await screen.findByText('No active daily habits.')).toBeInTheDocument()
    first.unmount()
    api.mockRejectedValue(Object.assign(new Error('Server down'), { status: 500 }))
    render(<BinaryHabitView today={TODAY} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Server down')
  })
})
