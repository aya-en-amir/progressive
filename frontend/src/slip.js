// Entry-slip logic as plain functions (no React). A goal's form is turned into
// the record the backend wants ("payload"), or null meaning "no record".
// A goal is "changed" when its payload differs from what is saved.

export const emptyForm = (type) =>
  type === 'binary_habit'
    ? { recorded: false, days: Array(7).fill(false), note: '' }
    : type === 'quantity_habit'
      ? { value: '', note: '' }
      : { status: '', description: '', next_steps: '' }

// A saved record from GET /entries/{date} -> form values.
export function formFromRecord(type, record) {
  if (!record) return emptyForm(type)
  if (type === 'binary_habit') return { recorded: true, days: [...record.days], note: record.note ?? '' }
  if (type === 'quantity_habit') return { value: String(record.weekly_average), note: record.note ?? '' }
  return { status: record.status, description: record.description ?? '', next_steps: record.next_steps ?? '' }
}

const orNull = (text) => (text.trim() === '' ? null : text)

// Form values -> record for the backend, null for "no record", or
// { error } when the input can't be sent (a quantity that isn't a number).
export function payloadFromForm(type, form) {
  if (type === 'binary_habit') {
    return form.recorded ? { days: form.days, note: orNull(form.note) } : null
  }
  if (type === 'quantity_habit') {
    if (form.value.trim() === '') return null
    const number = Number(form.value)
    if (!Number.isFinite(number)) return { error: 'Enter a number' }
    return { weekly_average: number, note: orNull(form.note) }
  }
  if (form.status === '') return null
  return { status: form.status, description: orNull(form.description), next_steps: orNull(form.next_steps) }
}

export const sameRecord = (a, b) => JSON.stringify(a) === JSON.stringify(b)
