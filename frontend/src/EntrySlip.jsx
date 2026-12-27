import { useEffect, useMemo, useState } from 'react'
import { api } from './api.js'
import { parseISODate, toISODate, mondayOf, yearsLabel } from './chartData.js'
import { emptyForm, formFromRecord, payloadFromForm, sameRecord } from './slip.js'

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const GROUPS = [
  { type: 'binary_habit', title: 'Daily habits' },
  { type: 'quantity_habit', title: 'Quantity goals' },
  { type: 'milestone', title: 'Milestones' },
]

export default function EntrySlip({ today = new Date(), onSaved }) {
  const [goals, setGoals] = useState(null)
  const [forms, setForms] = useState({}) // goal id -> form values
  const [baseline, setBaseline] = useState({}) // goal id -> saved record (or null)
  const [notes, setNotes] = useState('')
  const [savedNotes, setSavedNotes] = useState('')
  const [results, setResults] = useState({}) // goal id -> {state:'saved'|'failed', message}
  const [loadError, setLoadError] = useState(null)
  const [saveError, setSaveError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState(null)

  const todayISO = toISODate(today)
  const week = toISODate(mondayOf(today))

  useEffect(() => {
    let cancelled = false
    Promise.all([api('/goals'), api(`/entries/${todayISO}`)])
      .then(([all, entry]) => {
        if (cancelled) return
        const active = all.filter((g) => g.status === 'active').sort((a, b) => a.id - b.id)
        const nextForms = {}
        const nextBase = {}
        for (const goal of active) {
          const form = formFromRecord(goal.type, entry.records?.[goal.id])
          nextForms[goal.id] = form
          nextBase[goal.id] = payloadFromForm(goal.type, form)
        }
        setGoals(active)
        setForms(nextForms)
        setBaseline(nextBase)
        setNotes(entry.general_notes ?? '')
        setSavedNotes(entry.general_notes ?? '')
      })
      .catch((e) => !cancelled && setLoadError(e))
    return () => {
      cancelled = true
    }
  }, [todayISO])

  const payloads = useMemo(
    () => Object.fromEntries((goals ?? []).map((g) => [g.id, payloadFromForm(g.type, forms[g.id])])),
    [goals, forms],
  )
  const changed = (goal) => !sameRecord(payloads[goal.id], baseline[goal.id])
  const notesChanged = notes !== savedNotes

  const update = (goal, patch) => {
    setForms((f) => ({ ...f, [goal.id]: { ...f[goal.id], ...patch } }))
    setResults((r) => {
      const { [goal.id]: _gone, ...rest } = r
      return rest
    })
    setStatus(null)
  }

  async function save() {
    setSaveError(null)
    setStatus(null)
    const body = { goals: {} }
    const local = {}
    for (const goal of goals) {
      if (!changed(goal)) continue
      const payload = payloads[goal.id]
      if (payload?.error) local[goal.id] = { state: 'failed', message: payload.error }
      else body.goals[goal.id] = payload
    }
    if (notesChanged) body.general_notes = notes.trim() === '' ? null : notes
    if (Object.keys(body.goals).length === 0 && !('general_notes' in body)) {
      setResults(local)
      setStatus(Object.keys(local).length ? null : 'Nothing to save.')
      return
    }
    setSaving(true)
    try {
      const result = await api(`/entries/${todayISO}`, { method: 'PATCH', body })
      const nextResults = { ...local }
      const nextBase = { ...baseline }
      for (const [id, r] of Object.entries(result.goals)) {
        if (r.result === 'failed') nextResults[id] = { state: 'failed', message: r.message }
        else {
          nextResults[id] = { state: 'saved' }
          nextBase[id] = body.goals[id]
        }
      }
      setBaseline(nextBase)
      setResults(nextResults)
      if (result.general_notes !== 'unchanged') setSavedNotes(body.general_notes ?? '')
      if (!Object.values(nextResults).some((r) => r.state === 'failed')) setStatus('Saved.')
      onSaved?.()
    } catch (e) {
      setSaveError(e) // nothing was saved; typing stays in place
    } finally {
      setSaving(false)
    }
  }

  const heading = parseISODate(week).toLocaleDateString(undefined, {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  })

  return (
    <aside className="slip" aria-labelledby="slip-heading">
      <h2 id="slip-heading">This week</h2>
      <p className="week-label">Week of {heading}</p>

      {loadError && (
        <p role="alert" className="error">{loadError.message}</p>
      )}
      {!loadError && goals === null && <p>Loading…</p>}
      {goals && goals.length === 0 && <p>No active goals yet.</p>}

      {goals && goals.length > 0 && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          {GROUPS.map(({ type, title }) => {
            const inGroup = goals.filter((g) => g.type === type)
            if (inGroup.length === 0) return null
            return (
              <fieldset key={type}>
                <legend>{title}</legend>
                {inGroup.map((goal) => {
                  const form = forms[goal.id]
                  const result = results[goal.id]
                  return (
                    <div
                      key={goal.id}
                      className={`slip-goal${result?.state === 'failed' ? ' failed' : ''}`}
                      data-testid={`goal-${goal.id}`}
                    >
                      <div className="slip-goal-head">
                        <strong>{goal.name}</strong> <small>({yearsLabel(goal)})</small>
                        {result?.state === 'saved' && <span className="saved"> ✓ Saved</span>}
                        {!result && changed(goal) && <span className="edited"> · edited</span>}
                      </div>
                      {type === 'binary_habit' && (
                        <>
                          <div className="day-boxes">
                            {DAYS.map((day, i) => (
                              <label key={day}>
                                <input
                                  type="checkbox"
                                  aria-label={`${goal.name} ${day}`}
                                  checked={form.days[i]}
                                  onChange={(e) =>
                                    update(goal, {
                                      recorded: true,
                                      days: form.days.map((d, j) => (j === i ? e.target.checked : d)),
                                    })
                                  }
                                />
                                {day}
                              </label>
                            ))}
                          </div>
                          <input
                            type="text"
                            aria-label={`${goal.name} note`}
                            placeholder="Note"
                            value={form.note}
                            onChange={(e) => update(goal, { note: e.target.value })}
                          />
                          <button
                            type="button"
                            className="clear"
                            aria-label={`Clear ${goal.name}`}
                            onClick={() => update(goal, emptyForm(type))}
                          >
                            Clear
                          </button>
                        </>
                      )}
                      {type === 'quantity_habit' && (
                        <>
                          <label>
                            <input
                              type="text"
                              inputMode="decimal"
                              aria-label={`${goal.name} weekly average`}
                              value={form.value}
                              onChange={(e) => update(goal, { value: e.target.value })}
                            />{' '}
                            {goal.unit}
                          </label>
                          <input
                            type="text"
                            aria-label={`${goal.name} note`}
                            placeholder="Note"
                            value={form.note}
                            onChange={(e) => update(goal, { note: e.target.value })}
                          />
                        </>
                      )}
                      {type === 'milestone' && (
                        <>
                          <select
                            aria-label={`${goal.name} status`}
                            value={form.status}
                            onChange={(e) => update(goal, { status: e.target.value })}
                          >
                            <option value="">No record</option>
                            <option value="progress">Progress</option>
                            <option value="no_progress">No progress</option>
                            <option value="blocked">Blocked</option>
                          </select>
                          <textarea
                            aria-label={`${goal.name} description`}
                            placeholder="What happened"
                            value={form.description}
                            onChange={(e) => update(goal, { description: e.target.value })}
                          />
                          <textarea
                            aria-label={`${goal.name} next steps`}
                            placeholder="Next steps"
                            value={form.next_steps}
                            onChange={(e) => update(goal, { next_steps: e.target.value })}
                          />
                        </>
                      )}
                      {result?.state === 'failed' && (
                        <p role="alert" className="error">{result.message}</p>
                      )}
                    </div>
                  )
                })}
              </fieldset>
            )
          })}

          <label className="general-notes">
            General notes
            <textarea value={notes} onChange={(e) => { setNotes(e.target.value); setStatus(null) }} />
          </label>

          {saveError && (
            <p role="alert" className="error">
              {saveError.message} Nothing was saved.
            </p>
          )}
          {status && <p role="status">{status}</p>}
          <button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        </form>
      )}
    </aside>
  )
}
