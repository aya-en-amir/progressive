import { useEffect, useMemo, useState } from 'react'
import { api } from './api.js'
import { BANDS, bandFor, parseISODate, toISODate, mondayOf, dueLabel } from './chartData.js'
import GoalFields from './GoalFields.jsx'
import { formFromRecord, payloadFromForm, sameRecord } from './slip.js'

const GROUPS = [
  { type: 'binary_habit', title: 'Daily habits' },
  { type: 'quantity_habit', title: 'Quantity goals' },
  { type: 'milestone', title: 'Milestones' },
]

export default function EntrySlip({ today = new Date(), onSaved }) {
  const [goals, setGoals] = useState(null)
  const [forms, setForms] = useState({}) // goal id -> form values
  const [baseline, setBaseline] = useState({}) // goal id -> saved record (or null)
  const [open, setOpen] = useState({}) // goal id -> true when the progress editor is showing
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
        const nextOpen = {}
        for (const goal of active) {
          const form = formFromRecord(goal.type, entry.records?.[goal.id])
          nextForms[goal.id] = form
          nextBase[goal.id] = payloadFromForm(goal.type, form)
          nextOpen[goal.id] = nextBase[goal.id] !== null // already logged this week -> start expanded
        }
        setGoals(active)
        setForms(nextForms)
        setBaseline(nextBase)
        setOpen(nextOpen)
        setNotes(entry.general_notes ?? '')
        setSavedNotes(entry.general_notes ?? '')
      })
      .catch((e) => !cancelled && setLoadError(e))
    return () => {
      cancelled = true
    }
  }, [todayISO])

  const payloads = useMemo(
    // A goal that is not expanded has no progress this week, whatever was typed before.
    () => Object.fromEntries((goals ?? []).map((g) => [g.id, open[g.id] ? payloadFromForm(g.type, forms[g.id]) : null])),
    [goals, forms, open],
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

  const toggle = (goal) => {
    const opening = !open[goal.id]
    setOpen((o) => ({ ...o, [goal.id]: opening }))
    // opening a daily habit records the week (all days empty until you tick some)
    if (opening && goal.type === 'binary_habit') update(goal, { recorded: true })
    else update(goal, {})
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
                  const band = bandFor(goal.end_year, today.getFullYear())
                  return (
                    <div
                      key={goal.id}
                      className={`slip-goal${result?.state === 'failed' ? ' failed' : ''}`}
                      data-testid={`goal-${goal.id}`}
                      data-band={band}
                      style={{ '--goal-band': `var(--band-${band})` }}
                      title={BANDS[band].name}
                    >
                      <div className="slip-goal-head">
                        <span>
                          <strong>{goal.name}</strong> <small>({dueLabel(goal)})</small>
                          {result?.state === 'saved' && <span className="saved"> ✓ Saved</span>}
                          {!result && changed(goal) && <span className="edited"> · edited</span>}
                        </span>
                        <button
                          type="button"
                          className="plus"
                          aria-expanded={!!open[goal.id]}
                          aria-label={open[goal.id] ? `Remove progress for ${goal.name}` : `Add progress for ${goal.name}`}
                          onClick={() => toggle(goal)}
                        >
                          {open[goal.id] ? '−' : '+'}
                        </button>
                      </div>
                      {open[goal.id] && (
                        <div className="slip-fields">
                          <GoalFields
                            goal={goal}
                            form={form}
                            showClear={false}
                            update={(patch) => update(goal, patch)}
                          />
                        </div>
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
