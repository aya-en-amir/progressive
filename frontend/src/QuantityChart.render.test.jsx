// Renders the real Recharts chart (not just the controls). jsdom has no layout,
// so ResponsiveContainer is replaced with a fixed size; everything else is real.
import { cloneElement } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('recharts', async (importOriginal) => ({
  ...(await importOriginal()),
  ResponsiveContainer: ({ children }) => cloneElement(children, { width: 900, height: 360 }),
}))
const api = vi.hoisted(() => vi.fn())
vi.mock('./api.js', () => ({ api }))

import QuantityChart, { ValueTooltip } from './QuantityChart.jsx'

const TODAY = new Date(2026, 11, 27)
const goal = (id, name, unit, end_year, extra = {}) => ({
  id, name, unit, end_year, start_year: 2026, type: 'quantity_habit', status: 'active', ...extra,
})
const GOALS = [
  goal(1, 'Steps', 'steps', 2026),
  goal(2, 'Reading', 'pages', 2026), // same band as Steps -> different line style
  goal(3, 'Meditation', 'minutes', 2030),
]
// Steps has a gap at 2026-10-19.
const CHART = {
  goals: {
    1: { weeks: [['2026-10-05', 6000], ['2026-10-12', 9000], ['2026-10-26', 12000]].map(([w, v]) => ({ week_start: w, weekly_average: v })) },
    2: { weeks: [['2026-10-05', 20], ['2026-10-12', 40], ['2026-10-19', 30], ['2026-10-26', 50]].map(([w, v]) => ({ week_start: w, weekly_average: v })) },
    3: { weeks: [['2026-10-05', 5], ['2026-10-12', 15], ['2026-10-19', 35], ['2026-10-26', 25]].map(([w, v]) => ({ week_start: w, weekly_average: v })) },
  },
}

// The key appears a beat before Recharts has finished drawing, so wait for the
// drawn lines themselves before inspecting the SVG.
async function drawn(container) {
  await screen.findByLabelText('Key')
  await waitFor(() => expect(container.querySelector('.recharts-line-curve')).not.toBeNull())
  await waitFor(() => expect(container.querySelector('.recharts-line-dots')).not.toBeNull())
}

beforeEach(() => {
  api.mockReset().mockImplementation(async (path) => (path === '/goals' ? GOALS : CHART))
})

describe('the drawn chart', () => {
  it('draws one line per goal in its band color, with distinct styles within a band', async () => {
    const { container } = render(<QuantityChart today={TODAY} />)
    await drawn(container)
    const lines = [...container.querySelectorAll('.recharts-line-curve')]
    expect(lines).toHaveLength(3)
    const strokes = lines.map((l) => l.getAttribute('stroke'))
    expect(strokes).toEqual(['var(--band-0)', 'var(--band-0)', 'var(--band-2)'])
    const dashes = lines.map((l) => l.getAttribute('stroke-dasharray'))
    expect(dashes[0]).not.toBe(dashes[1]) // Steps vs Reading: same band, different style
  })

  it('has no labels on the lines themselves (the key identifies them)', async () => {
    const { container } = render(<QuantityChart today={TODAY} />)
    await drawn(container)
    expect(container.querySelector('.recharts-label-list')).toBeNull()
    // Goal names appear once, in the key, and nowhere inside the chart drawing.
    expect(screen.getAllByText(/Steps/)).toHaveLength(1)
    const chartText = [...container.querySelectorAll('.recharts-wrapper svg text')].map((t) => t.textContent)
    expect(chartText.some((text) => /Steps|Reading|Meditation/.test(text))).toBe(false)
  })

  it('puts the key inside the same white box as the chart', async () => {
    const { container } = render(<QuantityChart today={TODAY} />)
    await drawn(container)
    const key = screen.getByLabelText('Key')
    const box = container.querySelector('.chart')
    expect(box).toContainElement(key)
    expect(box).toContainElement(container.querySelector('.recharts-wrapper'))
  })

  it('has no explanatory paragraph under the chart', async () => {
    render(<QuantityChart today={TODAY} />)
    await screen.findByLabelText('Key')
    expect(screen.queryByText(/scaled from its own lowest/i)).not.toBeInTheDocument()
  })

  it('draws a dot for every recorded week and breaks the line at a gap', async () => {
    const { container } = render(<QuantityChart today={TODAY} />)
    await drawn(container)
    // Recharts draws each line's dots in their own layer, in the same order as the lines.
    const dotLayers = [...container.querySelectorAll('.recharts-line-dots')]
    expect(dotLayers.map((layer) => layer.querySelectorAll('circle.hit').length)).toEqual([3, 4, 4])
    // A break in the line = more than one "M" (move) command in its path.
    const [steps, reading] = [...container.querySelectorAll('.recharts-line-curve')].map((c) =>
      c.getAttribute('d'),
    )
    expect(steps.match(/M/g).length).toBe(2) // Steps skipped one week
    expect(reading.match(/M/g).length).toBe(1) // Reading did not
  })

  it('has no visible y-axis numbers (each goal has its own units)', async () => {
    const { container } = render(<QuantityChart today={TODAY} />)
    await drawn(container)
    expect(container.querySelector('.recharts-yAxis')).toBeNull()
  })
})

describe('hover', () => {
  const line = { id: 1, unit: 'steps' }

  it('shows the real number with its unit', () => {
    const { container } = render(<ValueTooltip line={line} value={1234567.5} x={10} y={20} />)
    expect(container).toHaveTextContent(/^1,234,567\.5 steps$/)
  })

  it('shows nothing when the point has no real value', () => {
    expect(render(<ValueTooltip line={line} value={null} x={0} y={0} />).container).toBeEmptyDOMElement()
  })

  it('hovering a point shows that goal\'s value, even when goals share a week', async () => {
    const { container } = render(<QuantityChart today={TODAY} />)
    await drawn(container)
    // All three goals have a record for 2026-10-05: each dot shows its own value and unit.
    const dot = (n) =>
      container.querySelectorAll('.recharts-line-dots')[n].querySelector('circle.hit').parentElement
    const tip = () => container.querySelector('.tooltip')
    fireEvent.mouseOver(dot(0))
    expect(tip()).toHaveTextContent('6,000 steps')
    fireEvent.mouseOut(dot(0))
    expect(tip()).toBeNull()
    fireEvent.mouseOver(dot(1))
    expect(tip()).toHaveTextContent('20 pages')
    fireEvent.mouseOver(dot(2))
    expect(tip()).toHaveTextContent('5 minutes')
  })
})
