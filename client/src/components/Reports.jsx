import { lazy, Suspense, useEffect, useState } from 'react';
import {
  attentionLabels,
  money,
  rentalDays,
  statuses,
  today,
} from '@fieldwork/shared/rental';
import { api } from '../services/api.js';
import Pager from './Pager.jsx';
import Dropdown from './Dropdown.jsx';
import DateRangeInputs from './DateRangeInputs.jsx';
import '../styles/reports.css';

import { reportSeries } from '../utils/reportSeries.js';
const ReportTimeChart = lazy(() => import('./ReportTimeChart.jsx'));

function recentRange(days) {
  const to = today();
  const start = new Date(to);
  start.setUTCDate(start.getUTCDate() - days + 1);
  return { from: start.toISOString().slice(0, 10), to };
}

const statusColors = {
  Pending: '#d09b35',
  Approved: '#6676b5',
  Confirmed: '#267358',
  Completed: '#779bae',
  Cancelled: '#ab6064',
};

function StatusChart({ rows, total }) {
  const [active, setActive] = useState(null);
  const slices = statuses.map((status) => {
    const row = rows.find((r) => r._id === status);
    return { status, count: row?.count ?? 0, value: row?.value ?? 0 };
  });
  const focused = slices.find((s) => s.status === active);
  let offset = 0;
  return (
    <article className="report-card">
      <h2>Booking status</h2>
      <div className="report-distribution">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle cx="60" cy="60" r="49" fill="none" stroke="#edf2eb" strokeWidth="12" />
          {slices.map(({ status, count }) => {
            const share = total ? (100 * count) / total : 0;
            const start = offset;
            offset += share;
            const dimmed = active && active !== status;
            return (
              share > 0 && (
                <circle
                  key={status}
                  className="report-slice"
                  cx="60"
                  cy="60"
                  r="49"
                  pathLength="100"
                  fill="none"
                  stroke={statusColors[status]}
                  strokeWidth={active === status ? '15' : '12'}
                  strokeDasharray={`${share} ${100 - share}`}
                  strokeDashoffset={-start}
                  transform="rotate(-90 60 60)"
                  opacity={dimmed ? 0.3 : 1}
                  onPointerEnter={() => setActive(status)}
                  onPointerLeave={() => setActive(null)}
                />
              )
            );
          })}
          <text
            x="60"
            y="57"
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize="22"
            fontWeight="700"
            fill="#193f32"
          >
            {focused ? focused.count : total}
          </text>
          <text x="60" y="76" textAnchor="middle" fontSize="9.5" fill="#51675c">
            {focused ? focused.status : 'requests'}
          </text>
        </svg>
        <ul>
          {slices.map(({ status, count, value }) => (
            <li
              key={status}
              className={active === status ? 'is-active' : undefined}
              onPointerEnter={() => setActive(status)}
              onPointerLeave={() => setActive(null)}
            >
              <i style={{ background: statusColors[status] }} />
              <span>{status}</span>
              <small>{money(value)}</small>
              <strong>{count}</strong>
            </li>
          ))}
        </ul>
      </div>
    </article>
  );
}

function exportReportCsv(data, period) {
  const esc = (v) => `"${String(v ?? '').replaceAll('"', '""')}"`;
  const lines = [
    ['Section', 'Item', 'Metric 1', 'Metric 2', 'Metric 3'],
    ['Payments', 'Collected', money(data.payments.collected), '', ''],
    ['Payments', 'Refunded', money(data.payments.refunded), '', ''],
    ['Payments', 'Net collected', money(data.payments.net), '', ''],
    ['Payments', 'Awaiting payment', money(data.payments.awaiting), '', ''],
    ...(data.categories || []).map((c) => [
      'Category',
      c._id,
      `${c.units} units`,
      `${c.count} requests`,
      money(c.value),
    ]),
    ...(data.utilization || []).map((u) => [
      'Utilization',
      u.name,
      `${u.scheduled} scheduled`,
      `${u.capacity} capacity`,
      u.capacity ? `${Math.round((100 * u.scheduled) / u.capacity)}%` : 'No capacity',
    ]),
    ...(data.schedule || []).map((s) => [
      'Schedule',
      s.equipmentName,
      `${s.startDate} to ${s.endDate}`,
      `${s.units ?? 1} units`,
      s.status,
    ]),
  ];
  const csv = lines.map((row) => row.map(esc).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `rental-report-${period.from}-to-${period.to}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function CategoryBreakdown({ rows }) {
  const peak = Math.max(1, ...(rows || []).map((r) => r.value || r.count));
  return (
    <article className="report-card">
      <h2>Requests by category</h2>
      <p>Booking volume and total value across equipment categories</p>
      {rows?.length ? (
        rows.map((cat) => (
          <div className="report-row" key={cat._id}>
            <div>
              <span>
                {cat._id} <small className="report-muted">({cat.units} units)</small>
              </span>
              <b>{money(cat.value)}</b>
            </div>
            <div className="report-track">
              <i
                style={{
                  width: (100 * (cat.value || cat.count)) / peak + '%',
                }}
              />
            </div>
          </div>
        ))
      ) : (
        <p>No category requests in this period.</p>
      )}
    </article>
  );
}

function Schedule({ initial, period, onOpenBookings, onUnauthorized }) {
  const [{ page, attempt }, setRequest] = useState({ page: 1, attempt: 0 });
  const [data, setData] = useState(initial);
  const [error, setError] = useState('');
  useEffect(() => {
    setError('');
    if (page === 1) {
      setData(initial);
      return;
    }
    const controller = new AbortController();
    api(
      '/admin/reports/schedule?' + new URLSearchParams({ ...period, page, limit: 10 }),
      {
        signal: controller.signal,
      }
    )
      .then((result) => {
        if (!controller.signal.aborted) setData(result);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (err.status === 401) onUnauthorized();
        else setError(err.message);
      });
    return () => controller.abort();
  }, [initial, page, attempt, period, onUnauthorized]);
  return (
    <article className="report-card">
      <h2>Rentals scheduled in this period</h2>
      <p>Pending, approved and confirmed rentals overlapping the selected dates.</p>
      {error && (
        <p role="alert">
          {error}{' '}
          <button
            className="secondary"
            onClick={() => setRequest({ page, attempt: attempt + 1 })}
          >
            Retry
          </button>
        </p>
      )}
      {data.schedule.length > 0 && (
        <p role="status">
          Showing {(data.schedulePage - 1) * data.scheduleSize + 1}–
          {(data.schedulePage - 1) * data.scheduleSize + data.schedule.length} of{' '}
          {data.scheduleTotal}
        </p>
      )}
      {data.schedule.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {['Equipment', 'Start', 'End', 'Units', 'Status'].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.schedule.map((b) => (
                <tr key={b._id}>
                  <td data-label="Equipment">
                    <button
                      className="secondary"
                      aria-label={'Open booking for ' + b.equipmentName}
                      onClick={() => onOpenBookings({ q: b._id })}
                    >
                      {b.equipmentName}
                    </button>
                  </td>
                  <td data-label="Start">{b.startDate}</td>
                  <td data-label="End">{b.endDate}</td>
                  <td data-label="Units">{b.units ?? 1}</td>
                  <td data-label="Status">
                    <span className="report-status" data-status={b.status}>
                      {b.status === 'Approved' ? 'Approved · awaiting payment' : b.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>No active rentals scheduled for these dates.</p>
      )}
      <Pager
        page={data.schedulePage}
        size={data.scheduleSize}
        total={data.scheduleTotal}
        onChange={(next) => setRequest({ page: next, attempt: attempt + 1 })}
      />
    </article>
  );
}

const UTILIZATION_PAGE_SIZE = 6;
const utilizationSortOptions = [
  { value: 'high', label: 'Highest utilization first' },
  { value: 'low', label: 'Lowest utilization first' },
];

function Utilization({ rows, period, onOpenBookings }) {
  const [sort, setSort] = useState('high');
  const [page, setPage] = useState(1);
  useEffect(() => {
    setPage(1);
  }, [rows]);
  const sorted = [...rows].sort((a, b) => {
    if (!a.capacity || !b.capacity)
      return (
        Number(Boolean(b.capacity)) - Number(Boolean(a.capacity)) ||
        a.name.localeCompare(b.name)
      );
    const difference = a.scheduled / a.capacity - b.scheduled / b.capacity;
    return (sort === 'low' ? difference : -difference) || a.name.localeCompare(b.name);
  });
  const totalPages = Math.max(1, Math.ceil(sorted.length / UTILIZATION_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visible = sorted.slice(
    (safePage - 1) * UTILIZATION_PAGE_SIZE,
    safePage * UTILIZATION_PAGE_SIZE
  );
  return (
    <article className="report-card">
      <div className="report-card-head">
        <h2>Scheduled equipment utilization</h2>
        <Dropdown
          ariaLabel="Sort equipment utilization"
          value={sort}
          options={utilizationSortOptions}
          onChange={(nextSort) => {
            setSort(nextSort);
            setPage(1);
          }}
        />
      </div>
      <p>
        Confirmed and completed unit-days against current fleet capacity, adjusted for
        maintenance and open inspection holds.
      </p>
      {visible.map((row) => {
        const percent = row.capacity
          ? Math.round((100 * row.scheduled) / row.capacity)
          : null;
        return (
          <button
            className="util-row"
            key={row.id}
            onClick={() =>
              onOpenBookings({ equipmentId: row.id, name: row.name, ...period })
            }
          >
            <strong>{row.name}</strong>
            <span>
              {row.scheduled} of {row.capacity} serviceable unit-days
            </span>
            <b>{percent === null ? 'No capacity' : percent + '%'}</b>
            <span aria-hidden="true" className="report-track">
              <i style={{ width: Math.min(percent ?? 0, 100) + '%' }} />
            </span>
          </button>
        );
      })}
      {!rows.length && <p>No equipment in the catalog.</p>}
      <Pager
        page={safePage}
        size={UTILIZATION_PAGE_SIZE}
        total={sorted.length}
        onChange={setPage}
      />
    </article>
  );
}

function requestMetrics(statuses) {
  return [
    statuses.reduce((sum, row) => sum + row.count, 0),
    statuses
      .filter((row) => ['Completed', 'Confirmed'].includes(row._id))
      .reduce((sum, row) => sum + row.value, 0),
    statuses.find((row) => row._id === 'Pending')?.value ?? 0,
  ];
}

export default function Reports({ onUnauthorized, onOpenBookings }) {
  const [period, setPeriod] = useState(() => recentRange(30));
  const [draft, setDraft] = useState(period);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [todayWork, setTodayWork] = useState(null);
  const [validation, setValidation] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError('');
    api('/admin/reports?' + new URLSearchParams({ ...period, limit: 10 }), {
      signal: controller.signal,
    })
      .then((result) => {
        if (!controller.signal.aborted) {
          setData(result);
          setTodayWork({ day: result.attentionDay, counts: result.attention });
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (err.status === 401) onUnauthorized();
        else setError(err.message);
      });
    return () => controller.abort();
  }, [period, onUnauthorized]);
  function apply(next) {
    try {
      rentalDays(next.from, next.to);
    } catch {
      setValidation('Choose a range of 1 to 90 days.');
      return;
    }
    setValidation('');
    setDraft(next);
    setData(null);
    setPeriod({ ...next });
  }
  const metrics = requestMetrics(data?.statuses || []);
  const previous = requestMetrics(data?.previous || []);
  const count = metrics[0];
  const length = rentalDays(period.from, period.to);
  const series = data
    ? reportSeries(period.from, period.to, data.days, data.paymentDays || [])
    : [];
  return (
    <div className="reports">
      {todayWork && (
        <article className="report-card">
          <h2>Needs attention today</h2>
          <p>{todayWork.day} IST · All rentals, across all booking dates.</p>
          <div className="attention-actions">
            {Object.entries(attentionLabels).map(([key, label]) => (
              <button
                key={key}
                className="secondary"
                onClick={() => onOpenBookings({ attention: key })}
              >
                {label} <strong>{todayWork.counts[key]}</strong>
              </button>
            ))}
          </div>
        </article>
      )}
      <h2>Reporting period · IST</h2>
      <form
        className="report-controls"
        onSubmit={(e) => {
          e.preventDefault();
          apply(draft);
        }}
      >
        <div className="report-presets">
          {[7, 30, 90].map((n) => {
            const interval = recentRange(n);
            return (
              <button
                key={n}
                type="button"
                aria-pressed={interval.from === period.from && interval.to === period.to}
                onClick={() => apply(interval)}
              >
                {n} days
              </button>
            );
          })}
        </div>
        <DateRangeInputs
          startLabel="From"
          endLabel="To"
          required
          startDate={draft.from}
          endDate={draft.to}
          onStartChange={(val) => setDraft({ ...draft, from: val })}
          onEndChange={(val) => setDraft({ ...draft, to: val })}
        />
        <button>Apply</button>
        {data && (
          <button
            type="button"
            className="secondary"
            onClick={() => exportReportCsv(data, period)}
          >
            Export CSV
          </button>
        )}
      </form>
      {validation && <p role="alert">{validation}</p>}
      {error ? (
        <p role="alert">{error}</p>
      ) : !data ? (
        <p role="status">Loading report…</p>
      ) : (
        <>
          <h2>Requests created in this period</h2>
          <div className="report-metrics">
            {[
              'Requests received',
              'Confirmed or completed rental value',
              'Pending booking value',
            ].map((label, i) => {
              const diff = metrics[i] - previous[i];
              const format = i ? money : String;
              return (
                <div key={label}>
                  <span>{label}</span>
                  <strong>{format(metrics[i])}</strong>
                  <small>
                    {diff === 0
                      ? 'No change'
                      : format(Math.abs(diff)) + (diff > 0 ? ' more' : ' less')}{' '}
                    vs previous {length} {length === 1 ? 'day' : 'days'}
                  </small>
                </div>
              );
            })}
          </div>
          <article className="report-card">
            <h2>Payments</h2>
            <p>
              Collections and refunds use their transaction dates. Awaiting payment shows
              the remaining balance on approved or confirmed requests created in this
              period.
            </p>
            <dl className="report-payments">
              {Object.entries({
                collected: 'Collected',
                refunded: 'Refunded',
                net: 'Net collected',
                awaiting: 'Awaiting payment',
              }).map(([key, label]) => (
                <div key={key}>
                  <dt>{label}</dt>
                  <dd>{money(data.payments[key])}</dd>
                </div>
              ))}
            </dl>
          </article>
          <Suspense fallback={<p role="status">Loading payments chart…</p>}>
            <ReportTimeChart payments rows={series} weekly={length === 90} />
          </Suspense>
          <div className="report-grid">
            <Suspense fallback={<p role="status">Loading requests chart…</p>}>
              <ReportTimeChart rows={series} weekly={length === 90} />
            </Suspense>
            <StatusChart rows={data.statuses} total={count} />
          </div>
          <div className="report-grid-even">
            <CategoryBreakdown rows={data.categories} />
            <article className="report-card">
              <h2>Most requested equipment</h2>
              <p>Top five by units requested, including cancellations</p>
              {data.equipment.length ? (
                data.equipment.map((item) => (
                  <div className="report-row" key={item._id}>
                    <div>
                      {item.name}
                      <b>{item.units}</b>
                    </div>
                    <div className="report-track">
                      <i
                        style={{
                          width: (100 * item.units) / data.equipment[0].units + '%',
                        }}
                      />
                    </div>
                  </div>
                ))
              ) : (
                <p>No requests in this period.</p>
              )}
            </article>
          </div>
          <Utilization
            rows={data.utilization}
            period={period}
            onOpenBookings={onOpenBookings}
          />
          <Schedule
            initial={data}
            period={period}
            onOpenBookings={onOpenBookings}
            onUnauthorized={onUnauthorized}
          />
        </>
      )}
    </div>
  );
}
