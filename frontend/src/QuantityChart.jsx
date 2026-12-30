import { useEffect, useMemo, useState } from 'react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from 'recharts'
import { api } from './api.js'
import RangeSelect from './RangeSelect.jsx'
import {
  buildChart,
  DEFAULT_RANGE,
  groupByBand,
  RANGES,
  rangeStart,
  parseISODate,
  toISODate,
} from './chartData.js'

const bandColor = (band) => `var(--band-${band})`

// Hovering one point (one goal, one week) shows that week's REAL value and
// unit, not the 0-1 scaled one the line is drawn at. It is positioned at the
// point itself, so it is clear which line it belongs to.
export function ValueTooltip({ line, value, x, y }) {
  if (!line || value === null || value === undefined) return null
  return (
    <div className="tooltip" style={{ left: x, top: y }}>
      {value.toLocaleString()} {line.unit}
    </div>
  )
}

// One point on a line. The visible dot is small; an invisible larger circle
// around it makes it easy to hover. Each dot knows its own goal and week.
function HoverDot({ cx, cy, index, payload, line, onHover }) {
  const value = payload?.[line.rawKey]
  if (cx == null || cy == null || value === null || value === undefined) return null
  return (
    <g onMouseEnter={() => onHover({ line, value, x: cx, y: cy })} onMouseLeave={() => onHover(null)}>
      <circle className="hit" cx={cx} cy={cy} r={9} fill="transparent" />
      <circle cx={cx} cy={cy} r={2.5} fill={bandColor(line.band)} pointerEvents="none" />
    </g>
  )
}

// A short sample of a line's color and style, for the key.
function Swatch({ line }) {
  return (
    <svg width="34" height="10" aria-hidden="true">
      <line
        x1="1"
        y1="5"
        x2="33"
        y2="5"
        stroke={bandColor(line.band)}
        strokeWidth="2.5"
        strokeDasharray={line.lineStyle}
      />
    </svg>
  )
}

export default function QuantityChart({ today = new Date(), refreshKey = 0 }) {
  const [rangeKey, setRangeKey] = useState(DEFAULT_RANGE)
  const [showPaused, setShowPaused] = useState(false)
  const [showCompleted, setShowCompleted] = useState(false)
  const [hover, setHover] = useState(null) // {line, value, x, y}
  const [goals, setGoals] = useState(null)
  const [series, setSeries] = useState(null)
  const [error, setError] = useState(null)

  // Goals load once.
  useEffect(() => {
    let cancelled = false
    api('/goals')
      .then((data) => !cancelled && setGoals(data))
      .catch((e) => !cancelled && setError(e))
    return () => {
      cancelled = true
    }
  }, [refreshKey])

  // Records load for ALL quantity goals (so toggling paused/completed needs no
  // new request) whenever the time range changes.
  const quantityIds = useMemo(
    () => (goals ?? []).filter((g) => g.type === 'quantity_habit').map((g) => g.id),
    [goals],
  )
  const todayKey = today.toDateString()
  useEffect(() => {
    if (quantityIds.length === 0) {
      setSeries({})
      return
    }
    let cancelled = false
    setSeries(null)
    const params = new URLSearchParams()
    quantityIds.forEach((id) => params.append('goals', id))
    const from = rangeStart(today, rangeKey)
    if (from) params.set('from', from)
    api(`/chart-data?${params}`)
      .then((data) => !cancelled && setSeries(data.goals))
      .catch((e) => !cancelled && setError(e))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quantityIds, rangeKey, todayKey, refreshKey])

  const chart = useMemo(
    () =>
      goals && series
        ? buildChart({ goals, series, today, rangeKey, showPaused, showCompleted })
        : { lines: [], rows: [] },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [goals, series, rangeKey, showPaused, showCompleted, todayKey],
  )

  // One axis label per month (the first week of each), not one per week.
  const monthTicks = chart.rows
    .filter((row, i) => i === 0 || new Date(row.t).getMonth() !== new Date(chart.rows[i - 1].t).getMonth())
    .map((row) => row.t)

  const quantityGoals = (goals ?? []).filter((g) => g.type === 'quantity_habit')
  const hiddenCount = quantityGoals.filter((g) => g.status !== 'active').length
  const loading = !error && (goals === null || series === null)

  // With nothing to draw, still show an empty graph for the chosen range
  // (a year back for "All"), so the space does not collapse to a sentence.
  const blank = !error && !loading && chart.rows.length === 0
  const startDate = parseISODate(rangeStart(today, rangeKey) ?? toISODate(new Date(today.getFullYear() - 1, today.getMonth(), today.getDate())))
  const blankStart = startDate.getTime()
  const blankEnd = today.getTime()
  const blankTicks = [] // the first of each month inside the range
  for (let d = new Date(startDate.getFullYear(), startDate.getMonth() + 1, 1); d.getTime() <= blankEnd; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
    blankTicks.push(d.getTime())
  }

  return (
    <section aria-labelledby="quantity-heading">
      <h2 id="quantity-heading">Progress</h2>

      <div className="controls">
        <RangeSelect value={rangeKey} onChange={setRangeKey} />
        <label className="checkbox">
          <input
            type="checkbox"
            checked={showPaused}
            onChange={(e) => setShowPaused(e.target.checked)}
          />
          Show paused goals
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={showCompleted}
            onChange={(e) => setShowCompleted(e.target.checked)}
          />
          Show completed goals
        </label>
      </div>

      {error && (
        <p role="alert" className="error">
          {error.status === 403
            ? 'This account is not allowed to use this app. Sign out and use the owner account.'
            : error.message}
        </p>
      )}
      {loading && <p>Loading…</p>}

      {!error && !loading && quantityGoals.length === 0 && (
        <p>No quantity goals yet (goals measured in numbers, like steps per day).</p>
      )}
      {!error && !loading && quantityGoals.length > 0 && chart.lines.length === 0 && (
        <p>
          No active quantity goals.
          {hiddenCount > 0 && ' Tick a box above to include paused or completed ones.'}
        </p>
      )}
      {!error && !loading && chart.lines.length > 0 && chart.rows.length === 0 && (
        <p>No records in this time range.</p>
      )}

      {blank && (
        <div className="chart">
          <div className="plot empty-plot" role="img" aria-label="Empty graph: nothing to show yet">
            <ResponsiveContainer width="100%" height={360}>
              <LineChart data={[]} margin={{ top: 10, right: 20, bottom: 5, left: 10 }}>
                <CartesianGrid stroke="var(--border)" strokeDasharray="2 4" vertical={false} />
                <XAxis
                  dataKey="t"
                  type="number"
                  scale="time"
                  domain={[blankStart, blankEnd]}
                  ticks={blankTicks}
                  tickFormatter={(ms) => new Date(ms).toLocaleDateString(undefined, { month: 'short', year: '2-digit' })}
                  stroke="var(--muted)"
                />
                <YAxis hide domain={[-0.05, 1.05]} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {!error && (chart.rows.length > 0 || chart.lines.length > 0) && (
        <div className="chart">
          {chart.rows.length > 0 && (
            <div
              className="plot"
              role="img"
              aria-label="Weekly values for each quantity goal, each scaled to its own range"
            >
              <ResponsiveContainer width="100%" height={360}>
                <LineChart data={chart.rows} margin={{ top: 10, right: 20, bottom: 5, left: 10 }}>
                  <CartesianGrid stroke="var(--border)" strokeDasharray="2 4" vertical={false} />
                  <XAxis
                    dataKey="t"
                    type="number"
                    scale="time"
                    domain={['dataMin', 'dataMax']}
                    ticks={monthTicks}
                    tickFormatter={(ms) =>
                      new Date(ms).toLocaleDateString(undefined, { month: 'short', year: '2-digit' })
                    }
                    stroke="var(--muted)"
                  />
                  {/* Blank on purpose: each line has its own units, so a shared
                      numeric axis would be meaningless. Hover shows real values. */}
                  <YAxis hide domain={[-0.05, 1.05]} />
                  {chart.lines.map((line) => (
                    <Line
                      key={line.id}
                      dataKey={line.dataKey}
                      name={line.name}
                      stroke={bandColor(line.band)}
                      strokeWidth={1.6}
                      strokeDasharray={line.lineStyle}
                      dot={(props) => (
                        <HoverDot key={props.index} {...props} line={line} onHover={setHover} />
                      )}
                      activeDot={false}
                      connectNulls={false} // a missing week breaks the line
                      isAnimationActive={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
              {hover && <ValueTooltip {...hover} />}
            </div>
          )}

          {chart.lines.length > 0 && (
            <div className="key" aria-label="Key">
              {groupByBand(chart.lines).map((group) => (
                <div key={group.band} className="key-group">
                  <h3>{group.name}</h3>
                  <ul>
                    {group.lines.map((line) => (
                      <li key={line.id}>
                        <Swatch line={line} />
                        <span>
                          {line.name} <small>({line.years}, {line.unit})</small>
                          {line.status !== 'active' && <small> · {line.status}</small>}
                          {line.pointCount === 0 && <small> · no records in this range</small>}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
