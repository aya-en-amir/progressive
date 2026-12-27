import userEvent from '@testing-library/user-event'
import { render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => vi.fn())
vi.mock('./api.js', () => ({ api }))
import OverduePrompt from './OverduePrompt.jsx'

const TODAY = new Date(2026, 11, 27)
const g = (id, name, end_year, extra = {}) => ({ id, name, type: 'milestone', status: 'active', start_year: 2024, end_year, ...extra })
const GOALS = [
  g(1, 'Run a 5k', 2025),
  g(2, 'Grad school', 2031),
  g(3, 'Learn piano', 2024),
  g(4, 'Paused old', 2024, { status: 'paused' }),
  g(5, 'Done old', 2024, { status: 'completed' }),
  g(6, 'Due this year', 2026),
]
const patches = () => api.mock.calls.filter(([, o]) => o?.method === 'PATCH')
beforeEach(() => {
  api.mockReset().mockImplementation(async (path, opts) => (opts?.method === 'PATCH' ? {} : GOALS))
})

describe('OverduePrompt', () => {
  it('lists every overdue active goal in one prompt, with its original deadline', async () => {
    render(<OverduePrompt today={TODAY} />)
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('2 goals are overdue')).toBeInTheDocument()
    expect(within(dialog).getByText('Learn piano')).toBeInTheDocument() // earliest deadline first
    expect(within(dialog).getByText('Was due 2024')).toBeInTheDocument()
    expect(within(dialog).getByText('Was due 2025')).toBeInTheDocument()
    for (const name of ['Grad school', 'Paused old', 'Done old', 'Due this year']) {
      expect(within(dialog).queryByText(name)).not.toBeInTheDocument()
    }
  })

  it('shows nothing when no goal is overdue', async () => {
    api.mockImplementation(async () => [GOALS[1], GOALS[5]])
    const { container } = render(<OverduePrompt today={TODAY} />)
    await vi.waitFor(() => expect(api).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })

  it('setting a new year saves it and removes that row only', async () => {
    const onChanged = vi.fn()
    render(<OverduePrompt today={TODAY} onChanged={onChanged} />)
    const user = userEvent.setup()
    await screen.findByRole('dialog')
    await user.type(screen.getByLabelText('New end year for Run a 5k'), '2028')
    await user.click(screen.getByLabelText('Set year for Run a 5k'))
    expect(patches()[0]).toEqual(['/goals/1', { method: 'PATCH', body: { end_year: 2028 } }])
    expect(screen.queryByText('Run a 5k')).not.toBeInTheDocument()
    expect(screen.getByText('Learn piano')).toBeInTheDocument()
    expect(onChanged).toHaveBeenCalled()
  })

  it('a year before this year is refused without a request', async () => {
    render(<OverduePrompt today={TODAY} />)
    const user = userEvent.setup()
    await screen.findByRole('dialog')
    await user.type(screen.getByLabelText('New end year for Run a 5k'), '2025')
    await user.click(screen.getByLabelText('Set year for Run a 5k'))
    expect(screen.getByRole('alert')).toHaveTextContent('2026 or later')
    expect(patches()).toHaveLength(0)
    await user.clear(screen.getByLabelText('New end year for Run a 5k'))
    await user.click(screen.getByLabelText('Set year for Run a 5k'))
    expect(patches()).toHaveLength(0)
  })

  it('mark completed and pause send the status', async () => {
    render(<OverduePrompt today={TODAY} />)
    const user = userEvent.setup()
    await screen.findByRole('dialog')
    await user.click(screen.getByLabelText('Mark Run a 5k completed'))
    await user.click(screen.getByLabelText('Pause Learn piano'))
    expect(patches().map(([p, o]) => [p, o.body])).toEqual([
      ['/goals/1', { status: 'completed' }],
      ['/goals/3', { status: 'paused' }],
    ])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument() // none left
  })

  it('"Not now" hides the goal without saving anything', async () => {
    render(<OverduePrompt today={TODAY} />)
    const user = userEvent.setup()
    await screen.findByRole('dialog')
    await user.click(screen.getByLabelText('Not now for Run a 5k'))
    expect(screen.queryByText('Run a 5k')).not.toBeInTheDocument()
    expect(patches()).toHaveLength(0)
    expect(screen.getByText('1 goal is overdue')).toBeInTheDocument()
  })

  it('a rejected change keeps the row and shows the backend message in plain words', async () => {
    api.mockImplementation(async (path, opts) => {
      if (opts?.method === 'PATCH')
        throw Object.assign(new Error(JSON.stringify([{ msg: 'Value error, end_year must not be before start_year' }])), { status: 422 })
      return GOALS
    })
    render(<OverduePrompt today={TODAY} />)
    const user = userEvent.setup()
    await screen.findByRole('dialog')
    await user.click(screen.getByLabelText('Pause Run a 5k'))
    expect(await screen.findByRole('alert')).toHaveTextContent('end_year must not be before start_year')
    expect(screen.getByText('Run a 5k')).toBeInTheDocument()
    expect(screen.getByLabelText('Pause Run a 5k')).toBeEnabled()
  })
})
