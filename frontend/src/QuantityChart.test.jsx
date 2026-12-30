import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => vi.fn())
vi.mock('./api.js', () => ({ api }))

import QuantityChart from './QuantityChart.jsx'

const TODAY = new Date(2026, 11, 27)

const GOALS = [
  { id: 1, name: 'Gym', type: 'binary_habit', status: 'active', start_year: 2026, end_year: 2026 },
  { id: 2, name: 'Steps', type: 'quantity_habit', status: 'active', unit: 'steps', start_year: 2026, end_year: 2026 },
  { id: 3, name: 'Run a 5k', type: 'milestone', status: 'active', start_year: 2027, end_year: 2027 },
  { id: 4, name: 'Meditation', type: 'quantity_habit', status: 'active', unit: 'minutes', start_year: 2028, end_year: 2030 },
  { id: 5, name: 'Water', type: 'quantity_habit', status: 'paused', unit: 'litres', start_year: 2026, end_year: 2026 },
]
const CHART = {
  goals: {
    2: { type: 'quantity_habit', weeks: [{ week_start: '2026-10-05', weekly_average: 6000 }, { week_start: '2026-10-12', weekly_average: 9000 }] },
    4: { type: 'quantity_habit', weeks: [{ week_start: '2026-10-05', weekly_average: 10 }] },
    5: { type: 'quantity_habit', weeks: [] },
  },
}

function serve({ goals = GOALS, chart = CHART } = {}) {
  api.mockImplementation(async (path) => {
    if (path === '/goals') return goals
    if (path.startsWith('/chart-data')) return chart
    throw new Error(`unexpected ${path}`)
  })
}
const chartCalls = () => api.mock.calls.map(([p]) => p).filter((p) => p.startsWith('/chart-data'))
const query = (path) => new URLSearchParams(path.split('?')[1])

beforeEach(() => {
  api.mockReset()
  serve()
})

describe('requests', () => {
  it('asks for all quantity goals (and only those), from 3 months ago by default', async () => {
    render(<QuantityChart today={TODAY} />)
    await waitFor(() => expect(chartCalls()).toHaveLength(1))
    const params = query(chartCalls()[0])
    expect(params.getAll('goals').sort()).toEqual(['2', '4', '5']) // not the habit or milestone
    expect(params.get('from')).toBe('2026-09-27')
    expect(params.get('to')).toBeNull()
  })

  it('3 months is the selected range when it opens', async () => {
    render(<QuantityChart today={TODAY} />)
    expect(await screen.findByRole('button', { name: '3 months' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '1 year' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('offers every time range', async () => {
    render(<QuantityChart today={TODAY} />)
    const group = await screen.findByRole('group', { name: 'Time range' })
    const buttons = within(group).getAllByRole('button')
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['3 months', '6 months', '1 year', '2 years', '3 years', '5 years', 'All time'])
    expect(buttons.map((b) => b.textContent)).toEqual(['3M', '6M', '1Y', '2Y', '3Y', '5Y', 'All']) // what is shown
  })

  it('choosing a range asks for that range', async () => {
    render(<QuantityChart today={TODAY} />)
    const user = userEvent.setup()
    await waitFor(() => expect(chartCalls()).toHaveLength(1))
    await user.click(screen.getByRole('button', { name: '1 year' }))
    await waitFor(() => expect(chartCalls()).toHaveLength(2))
    expect(query(chartCalls()[1]).get('from')).toBe('2025-12-27')
    expect(screen.getByRole('button', { name: '1 year' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('"All time" sends no lower limit', async () => {
    render(<QuantityChart today={TODAY} />)
    const user = userEvent.setup()
    await waitFor(() => expect(chartCalls()).toHaveLength(1))
    await user.click(screen.getByRole('button', { name: 'All time' }))
    await waitFor(() => expect(chartCalls()).toHaveLength(2))
    expect(query(chartCalls()[1]).get('from')).toBeNull()
  })

  it('does not ask for chart data when there are no quantity goals', async () => {
    serve({ goals: [GOALS[0], GOALS[2]] })
    render(<QuantityChart today={TODAY} />)
    expect(await screen.findByText(/No quantity goals yet/)).toBeInTheDocument()
    expect(chartCalls()).toHaveLength(0)
  })
})

describe('the key and the paused/completed toggle', () => {
  it('lists active quantity goals only, grouped by due-year band, with years and units', async () => {
    render(<QuantityChart today={TODAY} />)
    const key = await screen.findByLabelText('Key')
    expect(within(key).getByText('Due this year')).toBeInTheDocument()
    expect(within(key).getByText('Within 5 years')).toBeInTheDocument() // due 2030: 4 years out
    expect(within(key).getByText(/Steps/)).toBeInTheDocument()
    expect(within(key).getByText('(2026, steps)')).toBeInTheDocument()
    expect(within(key).getByText('(2030, minutes)')).toBeInTheDocument()
    expect(within(key).queryByText(/Water/)).not.toBeInTheDocument() // paused
    expect(within(key).queryByText(/Gym/)).not.toBeInTheDocument() // not a quantity goal
  })

  it('paused and completed goals have separate toggles, with no new request', async () => {
    serve({ goals: [...GOALS, { ...GOALS[1], id: 9, name: 'Old', status: 'completed' }] })
    render(<QuantityChart today={TODAY} />)
    const user = userEvent.setup()
    await screen.findByLabelText('Key')
    const requests = api.mock.calls.length
    await user.click(screen.getByLabelText('Show paused goals'))
    let key = screen.getByLabelText('Key')
    expect(within(key).getByText(/Water/)).toBeInTheDocument()
    expect(within(key).getByText(/paused/)).toBeInTheDocument()
    expect(within(key).queryByText(/Old/)).not.toBeInTheDocument()
    await user.click(screen.getByLabelText('Show completed goals'))
    key = screen.getByLabelText('Key')
    expect(within(key).getByText(/Old/)).toBeInTheDocument()
    await user.click(screen.getByLabelText('Show paused goals'))
    expect(within(screen.getByLabelText('Key')).queryByText(/Water/)).not.toBeInTheDocument()
    expect(api.mock.calls.length).toBe(requests)
  })

  it('both boxes start unticked', async () => {
    render(<QuantityChart today={TODAY} />)
    expect(await screen.findByLabelText('Show paused goals')).not.toBeChecked()
    expect(screen.getByLabelText('Show completed goals')).not.toBeChecked()
  })
})

describe('empty and error states', () => {
  it('explains when every quantity goal is paused or completed', async () => {
    serve({ goals: [{ ...GOALS[1], status: 'completed' }] })
    render(<QuantityChart today={TODAY} />)
    expect(await screen.findByText(/No active quantity goals/)).toBeInTheDocument()
    expect(screen.getByText(/Tick a box above/)).toBeInTheDocument()
  })

  it('explains when the range has no records', async () => {
    serve({ chart: { goals: { 2: { weeks: [] }, 4: { weeks: [] }, 5: { weeks: [] } } } })
    render(<QuantityChart today={TODAY} />)
    expect(await screen.findByText('No records in this time range.')).toBeInTheDocument()
  })

  it('still draws an empty graph when there is nothing to plot', async () => {
    serve({ chart: { goals: { 2: { weeks: [] }, 4: { weeks: [] }, 5: { weeks: [] } } } })
    const { unmount } = render(<QuantityChart today={TODAY} />)
    expect(await screen.findByRole('img', { name: /Empty graph/ })).toBeInTheDocument()
    unmount()
    serve({ goals: [] })
    render(<QuantityChart today={TODAY} />)
    expect(await screen.findByText(/No quantity goals yet/)).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Empty graph/ })).toBeInTheDocument()
  })

  it('shows a load error', async () => {
    api.mockRejectedValue(Object.assign(new Error('Could not reach the server. Is the backend running?'), { status: 0 }))
    render(<QuantityChart today={TODAY} />)
    expect(await screen.findByRole('alert')).toHaveTextContent(/backend running/)
  })

  it('explains a 403 without offering a retry', async () => {
    api.mockRejectedValue(Object.assign(new Error('x'), { status: 403 }))
    render(<QuantityChart today={TODAY} />)
    expect(await screen.findByRole('alert')).toHaveTextContent(/not allowed/i)
  })
})
