import { useMemo, useState } from 'react';
import {
  bookedDates,
  rentalDays,
  today,
  MAX_BOOKING_UNITS,
} from '@fieldwork/shared/rental';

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

export default function DateRangeCalendar({
  startDate,
  endDate,
  quantity = 1,
  bookedDays = [],
  bookedCounts = {},
  maintenanceDates = [],
  onChange,
}) {
  const minDate = today();
  const maxDate = useMemo(() => bookedDates(minDate, 366).at(-1), [minDate]);
  const [viewMonth, setViewMonth] = useState(() =>
    monthKey(startDate && startDate >= minDate ? startDate : minDate)
  );
  const [hint, setHint] = useState('');

  const bookedSet = useMemo(() => new Set(bookedDays), [bookedDays]);
  const maintenanceSet = useMemo(() => new Set(maintenanceDates), [maintenanceDates]);

  const [year, month] = viewMonth.split('-').map(Number);
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const minMonth = monthKey(minDate);
  const maxMonth = monthKey(maxDate);

  function selectDay(day) {
    setHint('');
    if (!startDate || (startDate && endDate) || day < startDate) {
      onChange({ startDate: day, endDate: '' });
      return;
    }
    try {
      const span = rentalDays(startDate, day);
      const days = bookedDates(startDate, span);
      if (days.some((d) => bookedSet.has(d))) {
        setHint('Range cannot include out-of-stock dates. Starting new selection.');
        onChange({ startDate: day, endDate: '' });
        return;
      }
      onChange({ startDate, endDate: day });
    } catch (err) {
      setHint(err.message);
      onChange({ startDate: day, endDate: '' });
    }
  }

  return (
    <div className="calendar-box" role="group" aria-label="Select rental dates">
      <div className="calendar-head">
        <button
          type="button"
          className="secondary calendar-nav"
          disabled={viewMonth <= minMonth}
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
          disabled={viewMonth >= maxMonth}
          aria-label="Next month"
          onClick={() => setViewMonth((m) => shiftMonth(m, 1))}
        >
          ›
        </button>
      </div>
      <div className="calendar-grid calendar-weekdays" aria-hidden="true">
        {WEEKDAYS.map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>
      <div className="calendar-grid">
        {Array.from({ length: firstWeekday }, (_, i) => (
          <span key={`empty-${i}`} className="calendar-empty" />
        ))}
        {Array.from({ length: daysInMonth }, (_, i) => {
          const dayNum = i + 1;
          const day = `${viewMonth}-${String(dayNum).padStart(2, '0')}`;
          const outOfWindow = day < minDate || day > maxDate;
          const used = bookedCounts[day] || 0;
          const remaining = Math.max(0, quantity - used);
          const isMaint = maintenanceSet.has(day);
          const blocked = outOfWindow || remaining === 0 || bookedSet.has(day) || isMaint;
          const isStart = day === startDate;
          const isEnd = day === endDate;
          const inRange = Boolean(
            startDate && endDate && day > startDate && day < endDate
          );
          const partial = !blocked && used > 0 && remaining < MAX_BOOKING_UNITS;
          const cls = [
            'calendar-day',
            blocked ? 'is-blocked' : '',
            partial ? 'is-partial' : '',
            isStart || isEnd ? 'is-selected' : '',
            inRange ? 'is-in-range' : '',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <button
              key={day}
              type="button"
              className={cls}
              disabled={blocked}
              title={
                outOfWindow
                  ? 'Outside booking window'
                  : isMaint
                    ? 'Under maintenance'
                    : blocked
                      ? 'Out of stock'
                      : `${remaining} of ${quantity} available`
              }
              aria-label={`${day}${isMaint ? ', under maintenance' : blocked ? ', out of stock' : `, ${remaining} available`}`}
              aria-pressed={isStart || isEnd}
              onClick={() => selectDay(day)}
            >
              {dayNum}
            </button>
          );
        })}
      </div>
      <div className="calendar-legend">
        <span>
          <i className="dot available" /> Available
        </span>
        <span>
          <i className="dot partial" /> Limited stock
        </span>
        <span>
          <i className="dot blocked" /> Out of stock
        </span>
      </div>
      {hint && <p className="calendar-hint">{hint}</p>}
    </div>
  );
}
