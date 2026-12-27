import { useEffect, useMemo, useState } from 'react'
import { api } from './api.js'
import {
  daysDone,
  hitsTarget,
  MILESTONE_STATUSES,
  mondayOf,
  parseISODate,
  toISODate,
  yearsLabel,
} from './chartData.js'
import GoalFields from './GoalFields.jsx'
import { emptyForm, formFromRecord, payloadFromForm, sameRecord } from './slip.js'

const PAGE_SIZE = 26 // weeks per page
const GROUPS = [
  { type: 'binary_habit', title: 'Daily habits' },
  { type: 'quantity_habit', title: 'Quantity goals' },
  { type: 'milestone', title: 'Milestones' },
]

const dateLabel = (week) =>
  parseISODate(week).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

// Every Monday from `first` to `last`, newest first.
export function weeksNewestFirst(first, last) {
  const weeks = []
  for (const day = new Date(last); day >= first; day.setDate(day.getDate() - 7)) {
    weeks.push(toISODate(day))
  }
  return weeks
}

function CellDisplay({ goal, record }) {
  if (!record) return null
  if (goal.type === 'binary_habit') {
    const done = daysDone(record)
    return (
      <>
        {done}/{goal.target_days_per_week}
        {hitsTarget(record, goal.target_days_per_week) && ' ✓'}
      </>
    )
  }
  if (goal.type === 'quantity_habit') return record.weekly_average.toLocaleString()
  return MILESTONE_STATUSES[record.status].symbol
}

// Editor for one cell: a goal's record for a week, or that week's general notes.
function CellEditor({ week, goal, onClose, onSaved }) {
  const [form, setForm] = useState(null)
  const [baseline, setBaseline] = useState(null)
  const [notes, setNotes] = useState('')
  const [savedNotes, setSavedNotes] = useState('')
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let cancelled = false
    api(`/entries/${week}`)
      .then((entry) => {
        if (cancelled) return
        if (goal) {
          const f = formFromRecord(goal.type, entry.records?.[goal.id])
          setForm(f)
          setBaseline(payloadFromForm(goal.type, f))
        } else {
          setNotes(entry.general_notes ?? '')
          setSavedNotes(entry.general_notes ?? '')
          setForm({})
        }
      })
      .catch((e) => !cancelled && setError(e))
    return () => {
      cancelled = true
    }
  }, [week, goal])

  async function save() {
    setError(null)
    let body
    if (goal) {
      const payload = payloadFromForm(goal.type, form)
      if (payload?.error) return setError(new Error(payload.error))
      if (sameRecord(payload, baseline)) return onClose()
      body = { goals: { [goal.id]: payload } }
    } else {
      if (notes === savedNotes) return onClose()
      body = { goals: {}, general_notes: notes.trim() === '' ? null : notes }
    }
    setSaving(true)
    try {
      const result = await api(`/entries/${week}`, { method: 'PATCH', body })
      const failed = goal && result.goals?.[goal.id]?.result === 'failed'
      if (failed) return setError(new Error(result.goals[goal.id].message))
      onSaved()
      onClose()
    } catch (e) {
      setError(e)
    } finally {
      setSaving(false)
    }
  }

  const title = goal ? `${goal.name} · week of ${dateLabel(week)}` : `General notes · week of ${dateLabel(week)}`
  return (
    <div className="editor" role="dialog" aria-label={title}>
      <h3>{title}</h3>
      {form === null && !error && <p>Loading…</p>}
      {form !== null && goal && (
        <GoalFields goal={goal} form={form} update={(patch) => setForm((f) => ({ ...f, ...patch }))} />
      )}
      {form !== null && !goal && (
        <textarea aria-label="General notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
      )}
      {error && <p role="alert" className="error">{error.message}</p>}
      <div className="editor-buttons">
        <button type="button" onClick={save} disabled={saving || form === null}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button type="button" onClick={onClose}>Cancel</button>
      </div>
    </div>
  )
}

export default function AllWeeks({ today = new Date(), refreshKey = 0, onSaved }) {
  const [goals, setGoals] = useState(null)
  const [series, setSeries] = useState({})
  const [noteWeeks, setNoteWeeks] = useState({}) // week -> general notes
  const [showPaused, setShowPaused] = useState(false)
  const [showCompleted, setShowCompleted] = useState(false)
  const [page, setPage] = useState(0)
  const [editing, setEditing] = useState(null) // {week, goal|null}
  const [reload, setReload] = useState(0)
  const [error, setError] = useState(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const all = await api('/goals')
      let data = {}
      if (all.length > 0) {
        const params = new URLSearchParams()
        all.forEach((g) => params.append('goals', g.id))
        data = (await api(`/chart-data?${params}`)).goals
      }
      const entries = await api('/entries')
      if (cancelled) return
      setGoals(all)
      setSeries(data)
      setNoteWeeks(Object.fromEntries(entries.map((e) => [e.week_start, e.general_notes])))
    })().catch((e) => !cancelled && setError(e))
    return () => {
      cancelled = true
    }
  }, [refreshKey, reload])

  const shown = useMemo(() => {
    const visible = (goals ?? []).filter(
      (g) =>
        g.status === 'active' ||
        (g.status === 'paused' && showPaused) ||
        (g.status === 'completed' && showCompleted),
    )
    return GROUPS.flatMap(({ type }) => visible.filter((g) => g.type === type).sort((a, b) => a.id - b.id))
  }, [goals, showPaused, showCompleted])

  const records = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(series).map(([id, s]) => [id, new Map(s.weeks.map((w) => [w.week_start, w]))]),
      ),
    [series],
  )

  // From the earliest record, or January of the earliest goal start year, to this week.
  const weeks = useMemo(() => {
    if (!goals) return []
    const candidates = []
    for (const s of Object.values(series)) for (const w of s.weeks) candidates.push(w.week_start)
    for (const e of Object.keys(noteWeeks)) candidates.push(e)
    for (const g of goals) candidates.push(toISODate(mondayOf(new Date(g.start_year, 0, 1))))
    if (candidates.length === 0) return []
    const first = parseISODate(candidates.reduce((a, b) => (a < b ? a : b)))
    return weeksNewestFirst(first, mondayOf(today))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goals, series, noteWeeks, today.toDateString()])

  const pageCount = Math.max(1, Math.ceil(weeks.length / PAGE_SIZE))
  const current = Math.min(page, pageCount - 1)
  const pageWeeks = weeks.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE)

  const loading = !error && goals === null
  return (
    <section aria-labelledby="allweeks-heading">
      <h2 id="allweeks-heading">All weeks</h2>
      <div className="controls">
        <label className="checkbox">
          <input type="checkbox" checked={showPaused} onChange={(e) => setShowPaused(e.target.checked)} />
          Show paused goals
        </label>
        <label className="checkbox">
          <input type="checkbox" checked={showCompleted} onChange={(e) => setShowCompleted(e.target.checked)} />
          Show completed goals
        </label>
        <span className="pager">
          <button type="button" disabled={current === 0} onClick={() => setPage(current - 1)}>
            ← Newer
          </button>
          <span>
            Page {current + 1} of {pageCount}
          </span>
          <button type="button" disabled={current >= pageCount - 1} onClick={() => setPage(current + 1)}>
            Older →
          </button>
        </span>
      </div>

      {error && <p role="alert" className="error">{error.message}</p>}
      {loading && <p>Loading…</p>}
      {goals && shown.length === 0 && <p>No active goals. Tick a box above to include paused or completed ones.</p>}

      {goals && shown.length > 0 && (
        <div className="chart">
          <div className="weeks-scroll">
            <table className="weeks-grid">
              <thead>
                <tr>
                  <th rowSpan={2} scope="col" className="week-col">Week of</th>
                  {GROUPS.map(({ type, title }) => {
                    const n = shown.filter((g) => g.type === type).length
                    return n ? <th key={type} colSpan={n} scope="colgroup">{title}</th> : null
                  })}
                  <th rowSpan={2} scope="col">General notes</th>
                </tr>
                <tr>
                  {shown.map((goal) => (
                    <th key={goal.id} scope="col" className="goal-head">
                      {goal.name}
                      <small>
                        {' '}
                        ({yearsLabel(goal)}
                        {goal.unit ? `, ${goal.unit}` : ''})
                      </small>
                      {goal.status !== 'active' && <small> · {goal.status}</small>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pageWeeks.map((week) => (
                  <tr key={week}>
                    <th scope="row" className="week-col">{dateLabel(week)}</th>
                    {shown.map((goal) => {
                      const record = records[goal.id]?.get(week)
                      return (
                        <td key={goal.id}>
                          <button
                            type="button"
                            className={
                              record
                                ? `week-cell${goal.type === 'milestone' ? ` ${record.status}` : ''}`
                                : 'week-cell empty'
                            }
                            aria-label={`${goal.name}, week of ${dateLabel(week)}`}
                            onClick={() => setEditing({ week, goal })}
                          >
                            <CellDisplay goal={goal} record={record} />
                          </button>
                        </td>
                      )
                    })}
                    <td>
                      <button
                        type="button"
                        className={noteWeeks[week] ? 'week-cell notes' : 'week-cell empty'}
                        aria-label={`General notes, week of ${dateLabel(week)}`}
                        onClick={() => setEditing({ week, goal: null })}
                      >
                        {noteWeeks[week] ?? ''}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {editing && (
        <CellEditor
          key={`${editing.week}-${editing.goal?.id ?? 'notes'}`}
          week={editing.week}
          goal={editing.goal}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setReload((n) => n + 1)
            onSaved?.()
          }}
        />
      )}
    </section>
  )
}
