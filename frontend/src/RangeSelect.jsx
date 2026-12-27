import { RANGES } from './chartData.js'

// One bordered rectangle split into short labels (3M, 1Y, All…). Each button's
// full name ("3 months") is its accessible name and hover text.
export default function RangeSelect({ value, onChange, label = 'Time range' }) {
  return (
    <div role="group" aria-label={label} className="range-select">
      {RANGES.map((range) => (
        <button
          key={range.key}
          type="button"
          aria-pressed={range.key === value}
          aria-label={range.label}
          title={range.label}
          className={range.key === value ? 'selected' : ''}
          onClick={() => onChange(range.key)}
        >
          {range.short}
        </button>
      ))}
    </div>
  )
}
