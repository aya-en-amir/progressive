import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { api } from './api.js'
import {
  bandFor,
  BANDS,
  DEFAULT_RANGE,
  latestRecord,
  MILESTONE_STATUSES,
  parseISODate,
  RANGES,
  rangeStart,
  weekColumns,
  yearsLabel,
} from './chartData.js'

const dateLabel = (week) =>
  parseISODate(week).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

export default function MilestoneGrid({ today = new Date(), refreshKey = 0 }) {
  const [rangeKey, setRangeKey] = useState(DEFAULT_RANGE)
  const [showPaused, setShowPaused] = useState(false)
  const [showCompleted, setShowCompleted] = useState(false)
  const [goals, setGoals] = useState(null)
  const [series, setSeries] = useState(null)
  const [error, setError] = useState(null)
  const [hover, setHover] = useState(null) // {x, y, record, week}
  const scroller = useRef(null)

  const todayKey = today.toDateString()
  useEffect(() => {
    let cancelled = false
    setSeries(null)
    api('/goals')
      .then(async (all) => {
        const milestones = all.filter((g) => g.type === 'milestone').sort((a, b) => a.id - b.id)
        let data = {}
        if (milestones.length > 0) {
          const params = new URLSearchParams()
          milestones.forEach((g) => params.append('goals', g.id))
          const from = rangeStart(today, rangeKey)
          if (from) params.set('from', from)
          data = (await api(`/chart-data?${params}`)).goals
        }
        if (!cancelled) {
          setGoals(milestones)
          setSeries(data)
        }
      })
      .catch((e) => !cancelled && setError(e))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeKey, todayKey, refreshKey])

  const shown = useMemo(
    () =>
      (goals ?? []).filter(
        (g) =>
          g.status === 'active' ||
          (g.status === 'paused' && showPaused) ||
          (g.status === 'completed' && showCompleted),
      ),
    [goals, showPaused, showCompleted],
  )

  const weeks = useMemo(() => {
    if (!series) return []
    const all = shown.flatMap((g) => (series[g.id]?.weeks ?? []).map((w) => w.week_start))
    return weekColumns(today, rangeKey, all.length ? all.reduce((a, b) => (a < b ? a : b)) : null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, series, rangeKey, todayKey])

  const groups = BANDS.map((band, index) => ({
    index,
    name: band.name,
    goals: shown.filter((g) => bandFor(g.end_year, today.getFullYear()) === index),
  })).filter((group) => group.goals.length > 0)

  const loading = !error && (goals === null || series === null)

  // Start scrolled to the right, so the latest weeks are in view.
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth
  }, [loading, weeks, shown])

  return (
    <section aria-labelledby="milestone-heading">
      <h2 id="milestone-heading">Milestones</h2>
      <div className="controls">
        <div role="group" aria-label="Milestone time range" className="range-buttons">
          {RANGES.map((range) => (
            <button
              key={range.key}
              type="button"
              aria-pressed={range.key === rangeKey}
              className={range.key === rangeKey ? 'selected' : ''}
              onClick={() => setRangeKey(range.key)}
            >
              {range.label}
            </button>
          ))}
        </div>
        <label className="checkbox">
          <input type="checkbox" checked={showPaused} onChange={(e) => setShowPaused(e.target.checked)} />
          Show paused milestones
        </label>
        <label className="checkbox">
          <input type="checkbox" checked={showCompleted} onChange={(e) => setShowCompleted(e.target.checked)} />
          Show completed milestones
        </label>
      </div>

      {error && (
        <p role="alert" className="error">
          {error.status === 403 ? 'This account is not allowed to use this app.' : error.message}
        </p>
      )}
      {loading && <p>Loading…</p>}
      {!error && !loading && shown.length === 0 && (
        <p>
          No active milestones.
          {goals.length > 0 && ' Tick a box above to include paused or completed ones.'}
        </p>
      )}

      {!error && !loading && shown.length > 0 && (
        <div className="chart">
          <div className="grid-scroll" ref={scroller} onScroll={() => setHover(null)}>
            <table className="milestone-grid">
              <thead>
                <tr>
                  <th scope="col">Milestone</th>
                  {weeks.map((week) => (
                    <th key={week} scope="col" className="week-head">
                      <span className="visually-hidden">{dateLabel(week)}</span>
                    </th>
                  ))}
                  <th scope="col" className="next-head">Next steps</th>
                </tr>
              </thead>
              {groups.map((group) => (
                <tbody key={group.index}>
                  <tr className="band-row">
                    <th colSpan={weeks.length + 2} scope="colgroup" style={{ color: `var(--band-${group.index})` }}>
                      <span className="band-title">{group.name}</span>
                    </th>
                  </tr>
                  {group.goals.map((goal) => {
                    const records = series[goal.id]?.weeks ?? []
                    const byWeek = new Map(records.map((r) => [r.week_start, r]))
                    const latest = latestRecord(records)
                    return (
                      <tr key={goal.id}>
                        <th scope="row" className="milestone-name">
                          {goal.name} <small>({yearsLabel(goal)})</small>
                          {goal.status !== 'active' && <small> · {goal.status}</small>}
                        </th>
                        {weeks.map((week) => {
                          const record = byWeek.get(week)
                          const status = record && MILESTONE_STATUSES[record.status]
                          return (
                            <td
                              key={week}
                              className={record ? `cell ${record.status}` : 'cell empty'}
                              onMouseEnter={
                                record
                                  ? (e) => {
                                      const box = e.currentTarget.getBoundingClientRect()
                                      setHover({ x: box.left + box.width / 2, y: box.top, week, record })
                                    }
                                  : undefined
                              }
                              onMouseLeave={record ? () => setHover(null) : undefined}
                              aria-label={record ? `${dateLabel(week)}: ${status.label}` : undefined}
                            >
                              {record && status.symbol}
                            </td>
                          )
                        })}
                        <td className="next-steps">
                          {latest?.next_steps ? (
                            <>
                              {latest.next_steps} <small>(from {dateLabel(latest.week_start)})</small>
                            </>
                          ) : (
                            '–'
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              ))}
            </table>
          </div>
          {hover && (
            <div className="tooltip fixed" style={{ left: hover.x, top: hover.y }}>
              {dateLabel(hover.week)} · {MILESTONE_STATUSES[hover.record.status].label}
              {hover.record.description && <div>{hover.record.description}</div>}
            </div>
          )}
          <p className="key-line">
            {Object.values(MILESTONE_STATUSES).map((s) => `${s.symbol} ${s.label}`).join('   ')}
            {'   '}blank = no record
          </p>
        </div>
      )}
    </section>
  )
}
