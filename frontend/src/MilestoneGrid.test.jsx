import userEvent from '@testing-library/user-event'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => vi.fn())
vi.mock('./api.js', () => ({ api }))
import MilestoneGrid from './MilestoneGrid.jsx'

const TODAY = new Date(2026, 11, 27) // Sunday; its Monday is 21 Dec
const ms = (id, name, end_year, extra = {}) => ({
  id, name, type: 'milestone', status: 'active', start_year: 2026, end_year, ...extra,
})
const rec = (week_start, status, description = '', next_steps = '') => ({ week_start, status, description, next_steps })
const GOALS = [
  ms(1, 'Run a 5k', 2026),
  ms(2, 'Grad school', 2031),
  ms(3, 'Old plan', 2026, { status: 'paused' }),
  ms(4, 'Done thing', 2026, { status: 'completed' }),
  { id: 9, name: 'Gym', type: 'binary_habit', status: 'active', start_year: 2026, end_year: 2026 },
]
const CHART = {
  goals: {
    1: { weeks: [rec('2026-12-07', 'progress', 'Bought shoes', 'Book a race'), rec('2026-12-14', 'blocked', 'Injured knee', 'See physio'), rec('2026-12-21', 'no_progress', 'Resting', 'Easy jog')] },
    2: { weeks: [rec('2026-12-14', 'progress', 'Shortlist')] },
    3: { weeks: [rec('2026-12-21', 'progress')] },
    4: { weeks: [rec('2026-12-21', 'progress')] },
  },
}
beforeEach(() => {
  api.mockReset().mockImplementation(async (path) => (path === '/goals' ? GOALS : CHART))
})

describe('MilestoneGrid', () => {
  it('shows active milestones only, grouped by due-year band, with name and years', async () => {
    render(<MilestoneGrid today={TODAY} />)
    expect(await screen.findByText(/Run a 5k/)).toBeInTheDocument()
    expect(screen.getByText('Due this year')).toBeInTheDocument()
    expect(screen.getByText('Within 5 years')).toBeInTheDocument()
    expect(screen.getByText('(2026–2031)')).toBeInTheDocument()
    expect(screen.queryByText(/Old plan|Done thing|Gym/)).not.toBeInTheDocument()
  })

  it('has a cell per week; blocked is distinct and gaps are empty', async () => {
    const { container } = render(<MilestoneGrid today={TODAY} />)
    await screen.findByText(/Run a 5k/)
    const rows = container.querySelectorAll('tbody tr:not(.band-row)')
    const run = rows[0]
    const cells = [...run.querySelectorAll('td.cell')]
    expect(cells.length).toBeGreaterThan(12) // 3 months of Mondays
    expect(cells.at(-1)).toHaveClass('no_progress') // this week, 21 Dec
    expect(cells.at(-2)).toHaveClass('blocked')
    expect(cells.at(-2)).toHaveTextContent('✕')
    expect(cells.at(-3)).toHaveClass('progress')
    expect(cells.at(-4)).toHaveClass('empty')
    const grad = [...rows[1].querySelectorAll('td.cell')]
    expect(grad[grad.length - 2]).toHaveClass('progress')
    expect(grad.at(-1)).toHaveClass('empty')
  })

  it('hovering a cell shows a tooltip with the week, status and description', async () => {
    const { container } = render(<MilestoneGrid today={TODAY} />)
    await screen.findByText(/Run a 5k/)
    const blocked = container.querySelector('td.blocked')
    expect(blocked).toHaveAccessibleName(/Blocked/)
    expect(container.querySelector('.tooltip')).toBeNull()
    fireEvent.mouseOver(blocked)
    expect(container.querySelector('.tooltip')).toHaveTextContent(/Blocked/)
    expect(container.querySelector('.tooltip')).toHaveTextContent('Injured knee')
    fireEvent.mouseOut(blocked)
    expect(container.querySelector('.tooltip')).toBeNull()
    fireEvent.mouseOver(container.querySelector('td.empty')) // no record: nothing to show
    expect(container.querySelector('.tooltip')).toBeNull()
  })

  it('starts scrolled all the way to the right', async () => {
    // jsdom has no layout, so give every element a width and check the scroll position follows it
    const spy = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(900)
    const { container } = render(<MilestoneGrid today={TODAY} />)
    await screen.findByText(/Run a 5k/)
    expect(container.querySelector('.grid-scroll').scrollLeft).toBe(900)
    spy.mockRestore()
  })

  it('shows the latest next steps in a column on the right', async () => {
    const { container } = render(<MilestoneGrid today={TODAY} />)
    await screen.findByText(/Run a 5k/)
    const [run, grad] = container.querySelectorAll('tbody tr:not(.band-row)')
    expect(run.querySelector('td.next-steps')).toHaveTextContent('Easy jog')
    expect(run.querySelector('td.next-steps')).not.toHaveTextContent('See physio')
    expect(grad.querySelector('td.next-steps')).toHaveTextContent('–')
    expect(run.lastElementChild).toBe(run.querySelector('td.next-steps'))
  })

  it('has its own range buttons: changing the range requests records from that date', async () => {
    render(<MilestoneGrid today={TODAY} />)
    const user = userEvent.setup()
    await screen.findByText(/Run a 5k/)
    expect(api).toHaveBeenCalledWith(expect.stringContaining('from=2026-09-27'))
    await user.click(within(screen.getByRole('group', { name: 'Milestone time range' })).getByRole('button', { name: '1 year' }))
    await screen.findByText(/Run a 5k/)
    expect(api).toHaveBeenCalledWith(expect.stringContaining('from=2025-12-27'))
  })

  it('paused and completed have separate toggles', async () => {
    render(<MilestoneGrid today={TODAY} />)
    const user = userEvent.setup()
    await screen.findByText(/Run a 5k/)
    await user.click(screen.getByLabelText('Show paused milestones'))
    expect(screen.getByText(/Old plan/)).toBeInTheDocument()
    expect(screen.queryByText(/Done thing/)).not.toBeInTheDocument()
    await user.click(screen.getByLabelText('Show completed milestones'))
    expect(screen.getByText(/Done thing/)).toBeInTheDocument()
  })

  it('explains when there are no milestones, and shows errors', async () => {
    api.mockImplementation(async (path) => (path === '/goals' ? [GOALS[4]] : { goals: {} }))
    const first = render(<MilestoneGrid today={TODAY} />)
    expect(await screen.findByText(/No active milestones/)).toBeInTheDocument()
    first.unmount()
    api.mockReset().mockRejectedValue(Object.assign(new Error('Server down'), { status: 500 }))
    render(<MilestoneGrid today={TODAY} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Server down')
  })
})
