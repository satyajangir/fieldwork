import { useState } from 'react';
import { today } from '@fieldwork/shared/rental';
import DatePicker from './DatePicker.jsx';

export default function MaintenanceDatesField({ dates, onChange }) {
  const [newDate, setNewDate] = useState('');

  function addDate() {
    if (!newDate) return;
    if (!dates.includes(newDate)) {
      onChange([...dates, newDate].sort());
    }
    setNewDate('');
  }

  function removeDate(dateStr) {
    onChange(dates.filter((d) => d !== dateStr));
  }

  return (
    <div className="maintenance-field span-2">
      <span className="category-dropdown-label">Maintenance / Blackout dates</span>
      <div className="maintenance-add-row">
        <DatePicker
          min={today()}
          value={newDate}
          placeholder="Select blackout date"
          ariaLabel="Maintenance date"
          onChange={setNewDate}
        />
        <button type="button" className="secondary" disabled={!newDate} onClick={addDate}>
          + Block date
        </button>
      </div>
      {dates.length > 0 && (
        <div className="maintenance-chips">
          {dates.map((d) => (
            <span key={d} className="maintenance-chip">
              {d}
              <button
                type="button"
                aria-label={`Remove maintenance date ${d}`}
                onClick={() => removeDate(d)}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
