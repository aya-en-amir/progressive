import { describe, expect, it } from 'vitest'
import { emptyForm, formFromRecord, payloadFromForm, sameRecord } from './slip.js'

describe('payloadFromForm', () => {
  it('binary: untouched = no record; touched = the seven days', () => {
    expect(payloadFromForm('binary_habit', emptyForm('binary_habit'))).toBeNull()
    const form = { recorded: true, days: [true, false, true, false, false, false, false], note: ' ' }
    expect(payloadFromForm('binary_habit', form)).toEqual({ days: form.days, note: null })
  })
  it('quantity: blank = no record, number = record, junk = error', () => {
    expect(payloadFromForm('quantity_habit', { value: ' ', note: '' })).toBeNull()
    expect(payloadFromForm('quantity_habit', { value: '8500.5', note: 'ok' })).toEqual({ weekly_average: 8500.5, note: 'ok' })
    expect(payloadFromForm('quantity_habit', { value: '12abc', note: '' })).toEqual({ error: 'Enter a number' })
    expect(payloadFromForm('quantity_habit', { value: '0', note: '' })).toEqual({ weekly_average: 0, note: null })
  })
  it('milestone: no status = no record; empty texts become null', () => {
    expect(payloadFromForm('milestone', emptyForm('milestone'))).toBeNull()
    expect(payloadFromForm('milestone', { status: 'blocked', description: 'x', next_steps: '' })).toEqual({
      status: 'blocked', description: 'x', next_steps: null,
    })
  })
})

describe('formFromRecord', () => {
  it('round-trips a saved record to the same payload (so it is not "changed")', () => {
    const cases = [
      ['binary_habit', { days: [true, true, false, false, false, false, false], note: null }],
      ['quantity_habit', { weekly_average: 7000, note: 'hi' }],
      ['milestone', { status: 'progress', description: null, next_steps: 'go' }],
    ]
    for (const [type, record] of cases) {
      expect(sameRecord(payloadFromForm(type, formFromRecord(type, record)), record)).toBe(true)
    }
  })
  it('no record gives an empty form', () => {
    expect(formFromRecord('quantity_habit', undefined)).toEqual(emptyForm('quantity_habit'))
  })
})
