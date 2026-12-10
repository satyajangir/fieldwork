import { useEffect, useRef, useState } from 'react';
import { today, businessTime } from '@fieldwork/shared/rental';

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function monthKey(dateStr) {
  return dateStr.slice(0, 7);
}

function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

export default function DatePicker({
  value = '',
  onChange,
  min,
  max,
  required = false,
  name,
  placeholder = 'Select date',
  ariaLabel,
  withTime = false,
  disablePastTime = false,
  className = '',
}) {
  const todayStr = today();
  const datePart = value ? value.slice(0, 10) : '';
  const timePart = withTime ? value.slice(11, 16) || '09:00' : '';

  const [open, setOpen] = useState(false);
  const [viewMonth, setViewMonth] = useState(() =>
    monthKey(datePart || (min && min > todayStr ? min : todayStr))
  );
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  function handleOpenToggle() {
    if (!open) {
      setViewMonth(monthKey(datePart || (min && min > todayStr ? min : todayStr)));
    }
    setOpen((o) => !o);
  }

  function minTimeForDay(day) {
    let floor =
      min && min.length > 10 && day === min.slice(0, 10) ? min.slice(11, 16) : '';
    if (disablePastTime && day === todayStr) {
      const nowTime = businessTime();
      if (!floor || nowTime > floor) floor = nowTime;
    }
    return floor;
  }

  function pickDay(day) {
    if (withTime) {
      const floor = minTimeForDay(day);
      const nextTime = floor && timePart < floor ? floor : timePart;
      onChange(`${day}T${nextTime}`);
    } else {
      onChange(day);
      setOpen(false);
    }
  }

  function handleTimeChange(nextTime) {
    const targetDay = datePart || (min && min > todayStr ? min.slice(0, 10) : todayStr);
    const floor = minTimeForDay(targetDay);
    const clamped = floor && nextTime < floor ? floor : nextTime;
    onChange(`${targetDay}T${clamped}`);
  }

  const [year, month] = viewMonth.split('-').map(Number);
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const minMonth = min ? monthKey(min.slice(0, 10)) : null;
  const maxMonth = max ? monthKey(max.slice(0, 10)) : null;

  const displayLabel = datePart
    ? withTime
      ? `${datePart} ${timePart}`
      : datePart
    : placeholder;

  return (
    <div className={className ? `date-picker ${className}` : 'date-picker'} ref={ref}>
      {name && (
        <input
          type="text"
          name={name}
          value={value}
          required={required}
          tabIndex={-1}
          aria-hidden="true"
          onChange={() => {}}
          className="date-picker-hidden"
        />
      )}
      <button
        type="button"
        className={`date-picker-trigger${!datePart ? ' is-placeholder' : ''}`}
        aria-label={ariaLabel || placeholder}
        aria-expanded={open}
        onClick={handleOpenToggle}
      >
        <span>{displayLabel}</span>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect
            x="2"
            y="3"
            width="12"
            height="11"
            rx="1.5"
            stroke="currentColor"
            strokeWidth="1.4"
          />
          <path
            d="M5 1.5v2.5M11 1.5v2.5M2 6.5h12"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </svg>
      </button>

      {open && (
        <div
          className="calendar-box date-picker-popover"
          role="dialog"
          aria-label={ariaLabel || 'Choose date'}
        >
          <div className="calendar-head">
            <button
              type="button"
              className="secondary calendar-nav"
              disabled={Boolean(minMonth && viewMonth <= minMonth)}
              aria-label="Previous month"
              onClick={() => setViewMonth((m) => shiftMonth(m, -1))}
            >
              ‹
            </button>
            <strong>
              {MONTHS[month - 1]} {year}
            </strong>
            <button
              type="button"
              className="secondary calendar-nav"
              disabled={Boolean(maxMonth && viewMonth >= maxMonth)}
              aria-label="Next month"
              onClick={() => setViewMonth((m) => shiftMonth(m, 1))}
            >
              ›
            </button>
          </div>

          <div className="calendar-grid calendar-weekdays">
            {WEEKDAYS.map((w) => (
              <span key={w}>{w}</span>
            ))}
          </div>

          <div className="calendar-grid">
            {Array.from({ length: firstWeekday }, (_, i) => (
              <span key={`empty-${i}`} />
            ))}
            {Array.from({ length: daysInMonth }, (_, i) => {
              const dayNum = i + 1;
              const day = `${viewMonth}-${String(dayNum).padStart(2, '0')}`;
              const disabled =
                (min && day < min.slice(0, 10)) || (max && day > max.slice(0, 10));
              const isSelected = day === datePart;
              const isToday = day === todayStr;
              return (
                <button
                  key={day}
                  type="button"
                  disabled={Boolean(disabled)}
                  className={`calendar-day${isSelected ? ' is-selected' : ''}${isToday && !isSelected ? ' is-today' : ''}`}
                  onClick={() => pickDay(day)}
                >
                  {dayNum}
                </button>
              );
            })}
          </div>

          {withTime && (
            <div className="date-picker-time">
              <span>Time</span>
              <input
                type="time"
                min={minTimeForDay(datePart || todayStr) || undefined}
                value={timePart}
                onChange={(e) => handleTimeChange(e.target.value || '09:00')}
              />
            </div>
          )}

          <div className="date-picker-footer">
            <button
              type="button"
              className="secondary"
              onClick={() => {
                onChange('');
                setOpen(false);
              }}
            >
              Clear
            </button>
            <button
              type="button"
              className="secondary"
              disabled={Boolean(
                (min && todayStr < min.slice(0, 10)) ||
                (max && todayStr > max.slice(0, 10))
              )}
              onClick={() => pickDay(todayStr)}
            >
              Today
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
