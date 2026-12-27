import { useEffect, useState } from 'react'
import { api } from './api.js'

// The backend explains a rejected change as JSON text; show just the messages.
function friendly(error) {
  try {
    const items = JSON.parse(error.message)
    if (Array.isArray(items)) return items.map((i) => i.msg).join('; ')
  } catch {
    /* not JSON: use as is */
  }
  return error.message
}

function Row({ goal, year, onChange, onSkip }) {
  const [newYear, setNewYear] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function apply(changes) {
    setError(null)
    setBusy(true)
    try {
      await api(`/goals/${goal.id}`, { method: 'PATCH', body: changes })
      onChange(goal.id)
    } catch (e) {
      setError(friendly(e))
      setBusy(false)
    }
  }

  function setYear() {
    const value = Number(newYear)
    if (newYear.trim() === '' || !Number.isInteger(value) || value < year) {
      setError(`Enter a year of ${year} or later.`)
      return
    }
    apply({ end_year: value })
  }

  return (
    <li className="overdue-row">
      <div>
        <strong>{goal.name}</strong>
        <div className="overdue-was">Was due {goal.end_year}</div>
      </div>
      <div className="overdue-actions">
        <label>
          New end year
          <input
            type="number"
            aria-label={`New end year for ${goal.name}`}
            min={year}
            value={newYear}
            onChange={(e) => setNewYear(e.target.value)}
          />
        </label>
        <button type="button" disabled={busy} onClick={setYear} aria-label={`Set year for ${goal.name}`}>
          Set year
        </button>
        <button type="button" disabled={busy} onClick={() => apply({ status: 'completed' })} aria-label={`Mark ${goal.name} completed`}>
          Mark completed
        </button>
        <button type="button" disabled={busy} onClick={() => apply({ status: 'paused' })} aria-label={`Pause ${goal.name}`}>
          Pause
        </button>
        <button type="button" disabled={busy} onClick={() => onSkip(goal.id)} aria-label={`Not now for ${goal.name}`}>
          Not now
        </button>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
    </li>
  )
}

// Full-screen prompt for active goals whose end year has passed. It shows when
// the app opens and stays until each goal gets a new year, is completed or
// paused. "Not now" hides a goal for this visit only.
export default function OverduePrompt({ today = new Date(), onChanged }) {
  const year = today.getFullYear()
  const [overdue, setOverdue] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    let cancelled = false
    api('/goals')
      .then((goals) => {
        if (cancelled) return
        setOverdue(
          goals
            .filter((g) => g.status === 'active' && g.end_year < year)
            .sort((a, b) => a.end_year - b.end_year || a.id - b.id),
        )
      })
      .catch((e) => !cancelled && setError(e))
    return () => {
      cancelled = true
    }
  }, [year])

  if (error || !overdue || overdue.length === 0) return null // the dashboard shows its own load errors

  const remove = (id) => setOverdue((list) => list.filter((g) => g.id !== id))
  return (
    <div className="overdue-overlay" role="dialog" aria-modal="true" aria-labelledby="overdue-heading">
      <div className="overdue-card">
        <h2 id="overdue-heading">
          {overdue.length === 1 ? '1 goal is overdue' : `${overdue.length} goals are overdue`}
        </h2>
        <p>Set a new end year, or mark each goal completed or paused.</p>
        <ul>
          {overdue.map((goal) => (
            <Row
              key={goal.id}
              goal={goal}
              year={year}
              onChange={(id) => {
                remove(id)
                onChanged?.()
              }}
              onSkip={remove}
            />
          ))}
        </ul>
      </div>
    </div>
  )
}
