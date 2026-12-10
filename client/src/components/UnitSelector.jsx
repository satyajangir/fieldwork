import { MAX_BOOKING_UNITS } from '@fieldwork/shared/rental';

export default function UnitSelector({ value, maxUnits, onChange }) {
  return (
    <div className="units-field">
      <div className="units-label">
        <span>Units</span>
        <span className="muted">(max {maxUnits || 1} for selected dates)</span>
      </div>
      <div className="units-options" role="radiogroup" aria-label="Select units">
        {Array.from({ length: MAX_BOOKING_UNITS }, (_, i) => i + 1).map((n) => {
          const unavailable = n > maxUnits;
          const active = maxUnits > 0 && value === n;
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={unavailable}
              className={`unit-option${active ? ' is-selected' : ''}`}
              onClick={() => onChange(n)}
            >
              {n} {n === 1 ? 'unit' : 'units'}
            </button>
          );
        })}
      </div>
    </div>
  );
}
