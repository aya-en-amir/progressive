import { emptyForm } from './slip.js'

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

// The inputs for ONE goal's record, by goal type. Shared by the weekly entry
// slip and the all-weeks grid editor. `update(patch)` merges new values.
export default function GoalFields({ goal, form, update: change, showClear = true }) {
  const type = goal.type
  return (
    <>
      {type === 'binary_habit' && (
        <>
          <div className="day-boxes">
            {DAYS.map((day, i) => (
              <label key={day} className="day">
                <input
                  type="checkbox"
                  aria-label={`${goal.name} ${day}`}
                  checked={form.days[i]}
                  onChange={(e) =>
                    change({
                      recorded: true,
                      days: form.days.map((d, j) => (j === i ? e.target.checked : d)),
                    })
                  }
                />
                <span aria-hidden="true">{day}</span>
              </label>
            ))}
          </div>
          <input
            type="text"
            aria-label={`${goal.name} note`}
            placeholder="Note"
            value={form.note}
            onChange={(e) => change({ note: e.target.value })}
          />
          {showClear && <button
            type="button"
            className="clear"
            aria-label={`Clear ${goal.name}`}
            onClick={() => change(emptyForm(type))}
          >
            Clear
          </button>}
        </>
      )}
      {type === 'quantity_habit' && (
        <>
          <label className="qty">
            <input
              type="text"
              inputMode="decimal"
              aria-label={`${goal.name} weekly average`}
              value={form.value}
              onChange={(e) => change({ value: e.target.value })}
            />{' '}
            {goal.unit}
          </label>
          <input
            type="text"
            aria-label={`${goal.name} note`}
            placeholder="Note"
            value={form.note}
            onChange={(e) => change({ note: e.target.value })}
          />
        </>
      )}
      {type === 'milestone' && (
        <>
          <select
            aria-label={`${goal.name} status`}
            value={form.status}
            onChange={(e) => change({ status: e.target.value })}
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
            onChange={(e) => change({ description: e.target.value })}
          />
          <textarea
            aria-label={`${goal.name} next steps`}
            placeholder="Next steps"
            value={form.next_steps}
            onChange={(e) => change({ next_steps: e.target.value })}
          />
        </>
      )}
    </>
  )
}
