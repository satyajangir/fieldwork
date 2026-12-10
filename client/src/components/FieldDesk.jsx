import { useEffect, useMemo, useState } from 'react';
import {
  money,
  rentalDays,
  today,
  businessTime,
  BUSINESS_TIMEZONE,
} from '@fieldwork/shared/rental';
import { api } from '../services/api.js';
import DatePicker from './DatePicker.jsx';
import Dropdown from './Dropdown.jsx';
import Notice from './Notice.jsx';
import Pager from './Pager.jsx';
import PillGroup from './PillGroup.jsx';
import SearchInput from './SearchInput.jsx';
import StaffRouteMap from './StaffRouteMap.jsx';

function navigationUrl(b, task) {
  if (b.lat != null && b.lng != null) {
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${b.lat},${b.lng}`)}`;
  }
  const address = task?.address || b.address;
  if (!address) return '';
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`;
}

function defaultDueAt(b, kind, task) {
  if (task?.dueAt) {
    const date = new Date(task.dueAt);
    return today(date) + 'T' + businessTime(date);
  }
  const todayStr = today();
  const actualDate = kind === 'delivery' ? b.startDate : b.endDate;
  if (!actualDate) return '';
  const dateStr = actualDate > todayStr ? actualDate : todayStr;
  let timeStr = kind === 'delivery' ? '09:00' : '17:00';
  if (dateStr === todayStr) {
    const now = new Date();
    const nowTime = businessTime(now);
    if (timeStr < nowTime) timeStr = nowTime;
  }
  return `${dateStr}T${timeStr}`;
}

function getBookingFlags(b, todayStr) {
  const deliveryOverdue =
    b.status === 'Confirmed' && !b.delivery?.completedAt && b.startDate < todayStr;
  const pickupOverdue =
    b.status === 'Confirmed' && !b.pickup?.completedAt && b.endDate < todayStr;
  const overdue = deliveryOverdue || pickupOverdue;
  const dueToday =
    b.status === 'Confirmed' &&
    ((!b.delivery?.completedAt &&
      (b.startDate === todayStr ||
        (b.delivery?.dueAt && today(new Date(b.delivery.dueAt))) === todayStr)) ||
      (!b.pickup?.completedAt &&
        (b.endDate === todayStr ||
          (b.pickup?.dueAt && today(new Date(b.pickup.dueAt))) === todayStr)));
  const unassigned =
    b.status === 'Confirmed' &&
    ((!b.delivery?.completedAt && !b.delivery?.assignee) ||
      (!b.pickup?.completedAt && !b.pickup?.assignee));
  const hold = (b.damagedUnits || 0) > 0;
  const pendingRequest = b.serviceRequest?.state === 'Pending';
  return { overdue, dueToday, unassigned, hold, pendingRequest };
}

export default function FieldDesk({ user, initialQuery = '' }) {
  const staff = user.role === 'staff';
  const todayStr = today();
  const [quote, setQuote] = useState(null);
  const [customers, setCustomers] = useState([]),
    [selectedCustomer, setSelectedCustomer] = useState(''),
    [assignees, setAssignees] = useState({}),
    [queueFilter, setQueueFilter] = useState(staff ? 'active' : 'all'),
    [showMap, setShowMap] = useState(false),
    [q, setQ] = useState(initialQuery),
    [page, setPage] = useState(1),
    [history, setHistory] = useState(null);
  useEffect(() => {
    setPage(1);
  }, [queueFilter, q]);
  const [data, setData] = useState(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function load() {
    setData(await api('/admin/field'));
  }
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (user.role === 'admin')
      api('/admin/field/customers')
        .then((r) => setCustomers(r.items))
        .catch((e) => setError(e.message));
  }, [user.role]);
  async function act(b, path, body) {
    setBusy(true);
    setError('');
    try {
      setQuote(null);
      const result = await api('/admin/field/' + b._id + '/' + path, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (body.preview)
        setQuote({
          id: b._id,
          date: b.serviceRequest.date,
          amount: result.additionalCharge,
        });
      else await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const staffStats = useMemo(() => {
    const list = data?.items || [];
    if (!staff) return null;
    let active = 0;
    let dueToday = 0;
    let overdue = 0;
    let completed = 0;
    for (const b of list) {
      const hasOpenLeg = ['delivery', 'pickup'].some(
        (kind) => b[kind] && !b[kind].completedAt
      );
      if (hasOpenLeg && b.status === 'Confirmed') {
        active++;
        const flags = getBookingFlags(b, todayStr);
        if (flags.overdue) overdue++;
        else if (flags.dueToday) dueToday++;
      } else {
        completed++;
      }
    }
    return { active, dueToday, overdue, completed };
  }, [data, staff, todayStr]);

  const filteredItems = useMemo(() => {
    const list = data?.items || [];
    const query = q.trim().toLowerCase();
    return list
      .filter((b) => {
        const flags = getBookingFlags(b, todayStr);
        const hasOpenLeg = ['delivery', 'pickup'].some(
          (kind) => b[kind] && !b[kind].completedAt
        );
        if (queueFilter === 'active' && (!hasOpenLeg || b.status !== 'Confirmed'))
          return false;
        if (queueFilter === 'completed' && hasOpenLeg && b.status === 'Confirmed')
          return false;
        if (queueFilter === 'unassigned' && !flags.unassigned) return false;
        if (queueFilter === 'today' && !flags.dueToday) return false;
        if (queueFilter === 'overdue' && !flags.overdue) return false;
        if (queueFilter === 'holds' && !flags.hold) return false;
        if (queueFilter === 'requests' && !flags.pendingRequest) return false;
        if (query) {
          const hay = [
            b._id,
            b.equipmentName,
            b.name,
            b.phone,
            b.delivery?.address,
            b.pickup?.address,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!hay.includes(query)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const fa = getBookingFlags(a, todayStr);
        const fb = getBookingFlags(b, todayStr);
        if (fa.overdue !== fb.overdue) return fa.overdue ? -1 : 1;
        if (fa.hold !== fb.hold) return fa.hold ? -1 : 1;
        return a.startDate.localeCompare(b.startDate);
      });
  }, [data, queueFilter, q, todayStr]);

  return (
    <div>
      <Notice>{error}</Notice>
      {user.role === 'admin' && (
        <details className="admin-filter-card">
          <summary>Customer rental history</summary>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!selectedCustomer) return setError('Choose a customer.');
              try {
                setHistory(
                  (await api('/admin/field/customers/' + selectedCustomer)).items
                );
              } catch (err) {
                setError(err.message);
              }
            }}
          >
            <label>
              Customer
              <Dropdown
                className="admin-modal-dropdown"
                value={selectedCustomer}
                ariaLabel="Customer"
                options={[
                  { value: '', label: 'Choose customer' },
                  ...customers.map((c) => ({
                    value: c._id,
                    label: `${c.name} · ${c.email}`,
                  })),
                ]}
                onChange={(val) => {
                  setSelectedCustomer(val);
                  setHistory(null);
                }}
              />
            </label>
            <button>View history</button>
          </form>
          {history?.length === 0 && <p>No bookings yet.</p>}
          {history?.map((b) => (
            <p key={b._id}>
              {b.equipmentName} · {b.startDate} – {b.endDate} · {b.status} ·{' '}
              {money(b.totalCents)}
            </p>
          ))}
        </details>
      )}
      {!data ? (
        <p>Loading assignments…</p>
      ) : (
        <>
          {staff && staffStats && data.items.length > 0 && (
            <div className="admin-filter-card staff-shift-bar">
              <div className="staff-shift-counts">
                <span>
                  <strong>{staffStats.active}</strong> active
                </span>
                <span>
                  <strong>{staffStats.dueToday}</strong> due today
                </span>
                <span>
                  <strong>{staffStats.overdue}</strong> overdue
                </span>
                <span>
                  <strong>{staffStats.completed}</strong> completed
                </span>
              </div>
              {import.meta.env.VITE_GOOGLE_MAPS_API_KEY &&
                filteredItems.some((b) => b.lat != null && b.lng != null) && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setShowMap((s) => !s)}
                  >
                    {showMap ? 'Hide route map' : 'Show route map'}
                  </button>
                )}
            </div>
          )}
          {staff && showMap && (
            <StaffRouteMap
              stops={filteredItems
                .filter((b) => b.lat != null && b.lng != null)
                .map((b) => ({
                  lat: b.lat,
                  lng: b.lng,
                  title: b.equipmentName,
                  kind: b.delivery && !b.delivery.completedAt ? 'Delivery' : 'Collection',
                  address: b.delivery?.address || b.pickup?.address || b.address || '',
                }))}
            />
          )}
          {data.items.length > 0 && (
            <div className="admin-filter-card">
              <div className="admin-filter-row">
                <PillGroup
                  className="pills admin-tabs"
                  ariaLabel="Filter field queue"
                  value={queueFilter}
                  options={
                    staff
                      ? [
                          { value: 'active', label: 'Active' },
                          { value: 'today', label: 'Due today' },
                          { value: 'overdue', label: 'Overdue' },
                          { value: 'completed', label: 'Completed' },
                        ]
                      : [
                          { value: 'all', label: 'All' },
                          { value: 'unassigned', label: 'Needs assignment' },
                          { value: 'today', label: 'Due today' },
                          { value: 'overdue', label: 'Overdue' },
                          { value: 'holds', label: 'Inspection holds' },
                          { value: 'requests', label: 'Customer requests' },
                        ]
                  }
                  onChange={setQueueFilter}
                />
                <SearchInput
                  className="admin-search"
                  ariaLabel="Search field tasks"
                  placeholder="Search equipment, customer, or address…"
                  value={q}
                  onChange={setQ}
                />
              </div>
            </div>
          )}

          {!filteredItems.length && (
            <p>
              {data.items.length
                ? 'No field tasks match the current filter.'
                : staff
                  ? 'You have no active assignments.'
                  : 'Confirmed rentals and equipment awaiting inspection appear here.'}
            </p>
          )}
          {filteredItems
            .slice(
              (Math.min(page, Math.max(1, Math.ceil(filteredItems.length / 10))) - 1) *
                10,
              Math.min(page, Math.max(1, Math.ceil(filteredItems.length / 10))) * 10
            )
            .map((b) => {
              const flags = getBookingFlags(b, todayStr);
              const defaultContact = b.phone ? `${b.name} · ${b.phone}` : b.name;
              return (
                <article key={b._id} className="admin-filter-card">
                  <div className="field-card-head">
                    <h2>{b.equipmentName}</h2>
                    <div className="field-badges">
                      {flags.overdue && (
                        <span className="field-badge danger">Overdue</span>
                      )}
                      {flags.hold && (
                        <span className="field-badge warn">Inspection hold</span>
                      )}
                      {flags.dueToday && !flags.overdue && (
                        <span className="field-badge">Due today</span>
                      )}
                      {!staff && flags.pendingRequest && (
                        <span className="field-badge">Request pending</span>
                      )}
                    </div>
                  </div>
                  <p>
                    {b.name}
                    {b.phone ? (
                      <>
                        {' · '}
                        <a href={`tel:${b.phone}`}>{b.phone}</a>
                      </>
                    ) : null}{' '}
                    · {b.units ?? 1} units · {b.startDate} – {b.endDate}
                  </p>
                  {(b.delivery?.address || b.pickup?.address || b.address) && (
                    <p className="field-task-meta">
                      <span className="muted">
                        Address: {b.delivery?.address || b.pickup?.address || b.address}
                      </span>
                      {navigationUrl(b) && (
                        <a
                          className="secondary btn-link field-nav-link"
                          href={navigationUrl(b)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Navigate
                        </a>
                      )}
                    </p>
                  )}
                  {b.equipmentSafety && (
                    <p className="muted" style={{ margin: '4px 0 8px' }}>
                      Safety check: {b.equipmentSafety}
                    </p>
                  )}
                  {(staff || b.status === 'Confirmed') &&
                    ['delivery', 'pickup'].map((kind) => {
                      const task = b[kind];
                      if (staff && !task) return null;
                      const dueKey = `${b._id}:${kind}:dueAt`;
                      const dueVal = assignees[dueKey] ?? defaultDueAt(b, kind, task);
                      const scheduledDay = task?.dueAt
                        ? today(new Date(task.dueAt))
                        : null;
                      const isFutureTask = Boolean(
                        scheduledDay && todayStr < scheduledDay
                      );
                      const actualTaskDay = kind === 'delivery' ? b.startDate : b.endDate;
                      const minScheduleDay =
                        actualTaskDay > todayStr ? actualTaskDay : todayStr;
                      return (
                        <details key={kind} open={staff || undefined}>
                          <summary>
                            {kind === 'delivery' ? 'Delivery' : 'Collection'} ·{' '}
                            {task?.completedAt
                              ? 'Completed'
                              : task?.assignee
                                ? 'Assigned'
                                : 'Awaiting assignment'}
                          </summary>
                          {task?.assignee && (
                            <p className="field-task-meta">
                              <span>
                                {task.address} · {task.contact} ·{' '}
                                {new Date(task.dueAt).toLocaleString('en-IN', {
                                  timeZone: BUSINESS_TIMEZONE,
                                  timeZoneName: 'short',
                                })}
                                {!staff &&
                                  ' · ' +
                                    (data.workers.find((w) => w._id === task.assignee)
                                      ?.name || 'Staff')}
                              </span>
                              {navigationUrl(b, task) && (
                                <a
                                  className="secondary btn-link field-nav-link"
                                  href={navigationUrl(b, task)}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  Navigate
                                </a>
                              )}
                            </p>
                          )}
                          {task?.notes && (
                            <p className="muted" style={{ margin: '4px 0' }}>
                              Handover note: {task.notes}
                            </p>
                          )}
                          {!task?.completedAt &&
                            (staff ? (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  const f = new FormData(e.currentTarget);
                                  act(b, 'finish', {
                                    kind,
                                    units: Number(f.get('units')),
                                    damaged: Number(f.get('damaged') || 0),
                                    notes: f.get('notes') || '',
                                  });
                                }}
                              >
                                <label>
                                  Units {kind === 'delivery' ? 'delivered' : 'collected'}
                                  <input
                                    name="units"
                                    type="number"
                                    required
                                    min="1"
                                    max={b.units ?? 1}
                                    defaultValue={b.units ?? 1}
                                  />
                                </label>
                                {kind === 'delivery' && (
                                  <label>
                                    Handover note{' '}
                                    <span className="muted">(optional)</span>
                                    <input
                                      name="notes"
                                      maxLength="500"
                                      placeholder="e.g. Left with site supervisor"
                                    />
                                  </label>
                                )}
                                {kind === 'pickup' && (
                                  <>
                                    <label>
                                      Damaged units
                                      <input
                                        name="damaged"
                                        type="number"
                                        defaultValue="0"
                                        min="0"
                                        max={b.units ?? 1}
                                      />
                                    </label>
                                    <label>
                                      Return condition
                                      <input name="notes" maxLength="500" required />
                                    </label>
                                  </>
                                )}
                                {isFutureTask && (
                                  <small className="muted">
                                    Scheduled for {scheduledDay} — can be completed on or
                                    after that date.
                                  </small>
                                )}
                                <button disabled={busy || isFutureTask}>
                                  Confirm {kind}
                                </button>
                              </form>
                            ) : b.paymentStatus !== 'paid' ? (
                              <p className="muted" style={{ margin: '6px 0' }}>
                                Payment must be completed before assigning staff.
                              </p>
                            ) : (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  const f = Object.fromEntries(
                                    new FormData(e.currentTarget)
                                  );
                                  const taskKey = `${b._id}:${kind}`;
                                  const assignee =
                                    assignees[taskKey] ?? task?.assignee ?? '';
                                  if (!assignee)
                                    return setError('Choose a staff member.');
                                  if (!dueVal)
                                    return setError('Choose a scheduled date and time.');
                                  if (dueVal.slice(0, 10) < minScheduleDay) {
                                    return setError(
                                      `Schedule ${kind === 'delivery' ? 'delivery' : 'collection'} on or after ${minScheduleDay}.`
                                    );
                                  }
                                  if (
                                    new Date(dueVal + ':00+05:30').getTime() <
                                    Date.now() - 60_000
                                  ) {
                                    return setError(
                                      'Scheduled time cannot be before the current time.'
                                    );
                                  }
                                  act(b, 'assign', {
                                    ...f,
                                    assignee,
                                    kind,
                                    dueAt: new Date(dueVal + ':00+05:30').toISOString(),
                                  });
                                }}
                              >
                                <label>
                                  Assigned staff
                                  <Dropdown
                                    className="admin-modal-dropdown"
                                    value={
                                      assignees[`${b._id}:${kind}`] ??
                                      task?.assignee ??
                                      ''
                                    }
                                    ariaLabel="Assigned staff"
                                    options={[
                                      { value: '', label: 'Choose staff' },
                                      ...data.workers.map((w) => ({
                                        value: w._id,
                                        label: `${w.name} (${w.activeTasks || 0} active)`,
                                      })),
                                    ]}
                                    onChange={(val) =>
                                      setAssignees((prev) => ({
                                        ...prev,
                                        [`${b._id}:${kind}`]: val,
                                      }))
                                    }
                                  />
                                </label>
                                <label>
                                  Site address
                                  <input
                                    required
                                    name="address"
                                    defaultValue={
                                      task?.address ||
                                      b.delivery?.address ||
                                      b.address ||
                                      ''
                                    }
                                  />
                                </label>
                                <label>
                                  Site contact
                                  <input
                                    required
                                    name="contact"
                                    defaultValue={task?.contact || defaultContact}
                                  />
                                </label>
                                <label>
                                  Scheduled time
                                  <DatePicker
                                    withTime
                                    disablePastTime
                                    required
                                    name="dueAt"
                                    min={minScheduleDay}
                                    max={kind === 'delivery' ? b.endDate : undefined}
                                    value={dueVal}
                                    placeholder="Select date & time"
                                    ariaLabel="Scheduled time"
                                    onChange={(val) =>
                                      setAssignees((prev) => ({
                                        ...prev,
                                        [dueKey]: val,
                                      }))
                                    }
                                  />
                                </label>
                                <button disabled={busy}>Save assignment</button>
                              </form>
                            ))}
                        </details>
                      );
                    })}
                  {!staff && b.serviceRequest?.state && (
                    <div className="field-request">
                      <p className="field-request-summary">
                        {b.serviceRequest.kind} requested for {b.serviceRequest.date} ·{' '}
                        {b.serviceRequest.state}
                        {b.serviceRequest.reason ? ` · "${b.serviceRequest.reason}"` : ''}
                        {b.serviceRequest.state === 'Pending' &&
                          b.status === 'Confirmed' &&
                          b.serviceRequest.kind === 'extension' &&
                          ' · Additional hire ' +
                            money(
                              (rentalDays(b.startDate, b.serviceRequest.date) -
                                rentalDays(b.startDate, b.endDate)) *
                                b.dailyRateCents *
                                (b.units ?? 1)
                            )}
                      </p>
                      {b.serviceRequest.state === 'Pending' &&
                        b.status === 'Confirmed' && (
                          <div className="field-request-actions">
                            {b.serviceRequest.kind === 'extension' && (
                              <button
                                disabled={busy}
                                onClick={() =>
                                  act(b, 'review', { approve: true, preview: true })
                                }
                              >
                                Check availability
                              </button>
                            )}
                            {quote?.id === b._id &&
                              quote.date === b.serviceRequest.date && (
                                <span className="field-request-quote">
                                  Available · additional charge {money(quote.amount)}
                                </span>
                              )}
                            <button
                              disabled={
                                busy ||
                                (b.serviceRequest.kind === 'extension' &&
                                  !(
                                    quote?.id === b._id &&
                                    quote.date === b.serviceRequest.date
                                  ))
                              }
                              onClick={() => act(b, 'review', { approve: true })}
                            >
                              Approve
                            </button>
                            <button
                              className="secondary"
                              disabled={busy}
                              onClick={() => act(b, 'review', { approve: false })}
                            >
                              Decline
                            </button>
                          </div>
                        )}
                    </div>
                  )}
                  {!staff && b.damagedUnits > 0 && (
                    <>
                      <p>
                        {b.damagedUnits} held for inspection · {b.inspectionNotes}
                      </p>
                      <button disabled={busy} onClick={() => act(b, 'release', {})}>
                        Mark inspected and ready for hire
                      </button>
                    </>
                  )}
                </article>
              );
            })}
          <Pager
            page={Math.min(page, Math.max(1, Math.ceil(filteredItems.length / 10)))}
            size={10}
            total={filteredItems.length}
            onChange={setPage}
          />
        </>
      )}
    </div>
  );
}
