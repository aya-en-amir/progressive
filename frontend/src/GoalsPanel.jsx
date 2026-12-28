import { useEffect, useState } from 'react'
import { api } from './api.js'
import { yearsLabel } from './chartData.js'
import { friendly } from './errors.js'

const TYPES = [
  { type: 'binary_habit', label: 'Daily habit', plural: 'Daily habits' },
  { type: 'quantity_habit', label: 'Quantity goal', plural: 'Quantity goals' },
  { type: 'milestone', label: 'Milestone', plural: 'Milestones' },
]

const isInt = (text) => text.trim() !== '' && Number.isInteger(Number(text))
const isPositive = (text) => text.trim() !== '' && Number.isFinite(Number(text)) && Number(text) > 0

// The new-goal form. Shows only the fields the chosen type uses.
function AddGoalForm({ year, onAdded, onCancel }) {
  const [type, setType] = useState('binary_habit')
  const [f, setF] = useState({
    name: '', start: String(year), end: String(year), days: '', streak: '', value: '', unit: '',
  })
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const set = (patch) => setF((old) => ({ ...old, ...patch }))

  function build() {
    if (f.name.trim() === '') return 'Give the goal a name.'
    if (!isInt(f.start) || !isInt(f.end)) return 'Start and end year must be whole years.'
    if (Number(f.end) < Number(f.start)) return 'The end year cannot be before the start year.'
    const body = { name: f.name.trim(), type, start_year: Number(f.start), end_year: Number(f.end) }
    if (type !== 'milestone') {
      if (!isInt(f.streak) || Number(f.streak) < 1) return 'Target streak must be a whole number of weeks, 1 or more.'
      body.target_streak = Number(f.streak)
    }
    if (type === 'binary_habit') {
      if (!isInt(f.days) || Number(f.days) < 1 || Number(f.days) > 7) return 'Days per week must be between 1 and 7.'
      body.target_days_per_week = Number(f.days)
    }
    if (type === 'quantity_habit') {
      if (!isPositive(f.value)) return 'Target value must be a number above 0.'
      if (f.unit.trim() === '') return 'Add a unit, such as steps or minutes.'
      body.target_value = Number(f.value)
      body.unit = f.unit.trim()
    }
    return body
  }

  async function submit(e) {
    e.preventDefault()
    const body = build()
    if (typeof body === 'string') return setError(body)
    setError(null)
    setBusy(true)
    try {
      await api('/goals', { method: 'POST', body })
      onAdded()
    } catch (err) {
      setError(friendly(err))
      setBusy(false)
    }
  }

  return (
    <form className="goal-form" onSubmit={submit} aria-label="New goal" noValidate>
      <div role="group" aria-label="Goal type" className="segmented">
        {TYPES.map((t) => (
          <button
            key={t.type}
            type="button"
            aria-pressed={t.type === type}
            className={t.type === type ? 'selected' : ''}
            onClick={() => setType(t.type)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="goal-fields">
        <label className="wide">
          Name
          <input type="text" value={f.name} onChange={(e) => set({ name: e.target.value })} />
        </label>
        <label>
          Start year
          <input type="number" value={f.start} onChange={(e) => set({ start: e.target.value })} />
        </label>
        <label>
          End year
          <input type="number" value={f.end} onChange={(e) => set({ end: e.target.value })} />
        </label>
        {type === 'binary_habit' && (
          <label>
            Days per week
            <input type="number" min="1" max="7" value={f.days} onChange={(e) => set({ days: e.target.value })} />
          </label>
        )}
        {type === 'quantity_habit' && (
          <>
            <label>
              Target value
              <input type="number" step="any" value={f.value} onChange={(e) => set({ value: e.target.value })} />
            </label>
            <label>
              Unit
              <input type="text" placeholder="steps, minutes…" value={f.unit} onChange={(e) => set({ unit: e.target.value })} />
            </label>
          </>
        )}
        {type !== 'milestone' && (
          <label>
            Target streak (weeks)
            <input type="number" min="1" value={f.streak} onChange={(e) => set({ streak: e.target.value })} />
          </label>
        )}
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="goal-form-buttons">
        <button type="submit" disabled={busy}>{busy ? 'Adding…' : 'Add goal'}</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}

const STATUS_ACTIONS = {
  active: [
    { label: 'Pause', status: 'paused', aria: (n) => `Pause ${n}` },
    { label: 'Mark completed', status: 'completed', aria: (n) => `Mark ${n} completed` },
  ],
  paused: [
    { label: 'Resume', status: 'active', aria: (n) => `Resume ${n}` },
    { label: 'Mark completed', status: 'completed', aria: (n) => `Mark ${n} completed` },
  ],
  completed: [{ label: 'Reopen', status: 'active', aria: (n) => `Reopen ${n}` }],
}

function GoalRow({ goal, onChanged }) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function run(request) {
    setError(null)
    setBusy(true)
    try {
      await request()
      onChanged()
    } catch (e) {
      setError(friendly(e))
      setBusy(false)
      setConfirming(false)
    }
  }

  return (
    <li className="goal-item">
      <div className="goal-item-main">
        <span className="goal-item-name">{goal.name}</span> <small>({yearsLabel(goal)})</small>
        {goal.status !== 'active' && <span className={`status-chip ${goal.status}`}>{goal.status}</span>}
      </div>
      {confirming ? (
        <div className="goal-actions">
          <span>Delete “{goal.name}”? Its history stays saved.</span>
          <button type="button" disabled={busy} aria-label={`Confirm delete ${goal.name}`} onClick={() => run(() => api(`/goals/${goal.id}`, { method: 'DELETE' }))}>
            Delete
          </button>
          <button type="button" disabled={busy} aria-label={`Cancel delete ${goal.name}`} onClick={() => setConfirming(false)}>
            Cancel
          </button>
        </div>
      ) : (
        <div className="goal-actions">
          {STATUS_ACTIONS[goal.status].map((a) => (
            <button
              key={a.status}
              type="button"
              disabled={busy}
              aria-label={a.aria(goal.name)}
              onClick={() => run(() => api(`/goals/${goal.id}`, { method: 'PATCH', body: { status: a.status } }))}
            >
              {a.label}
            </button>
          ))}
          <button type="button" className="danger" disabled={busy} aria-label={`Delete ${goal.name}`} onClick={() => setConfirming(true)}>
            Delete
          </button>
        </div>
      )}
      {error && <p role="alert" className="error">{error}</p>}
    </li>
  )
}

export default function GoalsPanel({ today = new Date(), refreshKey = 0, onChanged }) {
  const [goals, setGoals] = useState(null)
  const [error, setError] = useState(null)
  const [adding, setAdding] = useState(false)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let cancelled = false
    api('/goals')
      .then((data) => !cancelled && setGoals(data))
      .catch((e) => !cancelled && setError(e))
    return () => {
      cancelled = true
    }
  }, [refreshKey, reload])

  const changed = () => {
    setReload((n) => n + 1)
    onChanged?.()
  }

  return (
    <section aria-labelledby="goals-heading">
      <div className="section-head">
        <h2 id="goals-heading">Goals</h2>
        {!adding && (
          <button type="button" className="add-goal" onClick={() => setAdding(true)}>
            Add goal
          </button>
        )}
      </div>

      {adding && (
        <AddGoalForm
          year={today.getFullYear()}
          onCancel={() => setAdding(false)}
          onAdded={() => {
            setAdding(false)
            changed()
          }}
        />
      )}

      {error && <p role="alert" className="error">{error.message}</p>}
      {!error && goals === null && <p>Loading…</p>}
      {goals && goals.length === 0 && !adding && <p>No goals yet. Add your first goal to start tracking.</p>}

      {goals &&
        TYPES.map(({ type, plural }) => {
          const inGroup = goals.filter((g) => g.type === type)
          if (inGroup.length === 0) return null
          return (
            <div key={type} className="goal-group">
              <h3>{plural}</h3>
              <ul className="goal-list">
                {inGroup.map((goal) => (
                  <GoalRow key={goal.id} goal={goal} onChanged={changed} />
                ))}
              </ul>
            </div>
          )
        })}
    </section>
  )
}
