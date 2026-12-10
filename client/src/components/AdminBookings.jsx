import { useEffect, useState } from 'react';
import {
  attentionLabels,
  statuses,
  statusTransitions,
  money,
  today,
  MAX_BOOKING_UNITS,
} from '@fieldwork/shared/rental';
import { api } from '../services/api.js';
import Dropdown from './Dropdown.jsx';
import DataTable from './DataTable.jsx';
import Modal from './Modal.jsx';
import Notice from './Notice.jsx';
import PillGroup from './PillGroup.jsx';
import DateRangeInputs from './DateRangeInputs.jsx';
import DatePicker from './DatePicker.jsx';
import SearchInput from './SearchInput.jsx';

export default function AdminBookings({
  onUnauthorized,
  initialView = {},
  canCreate = true,
  canExport = true,
  canWrite = true,
  canBilling = true,
}) {
  const [error, setError] = useState(''),
    [data, setData] = useState(null),
    [page, setPage] = useState(1),
    [statusFilter, setStatusFilter] = useState(''),
    [equipmentId, setEquipmentId] = useState(initialView.equipmentId || ''),
    [attention, setAttention] = useState(initialView.attention || ''),
    [q, setQ] = useState(initialView.q || ''),
    [debouncedQ, setDebouncedQ] = useState(initialView.q || ''),
    [todayFilter, setTodayFilter] = useState(''),
    [sort, setSort] = useState('newest'),
    [startDate, setStartDate] = useState(initialView.from || ''),
    [endDate, setEndDate] = useState(initialView.to || ''),
    [loading, setLoading] = useState(false),
    [busy, setBusy] = useState(false),
    [mobileFiltersOpen, setMobileFiltersOpen] = useState(false),
    [revision, setRevision] = useState(0),
    [createOpen, setCreateOpen] = useState(false),
    [equipmentList, setEquipmentList] = useState([]),
    [createForm, setCreateForm] = useState({
      equipmentId: '',
      name: '',
      email: '',
      phone: '',
      company: '',
      startDate: today(),
      endDate: today(),
      units: 1,
    }),
    [notesTarget, setNotesTarget] = useState(null),
    [notesText, setNotesText] = useState(''),
    [billingTarget, setBillingTarget] = useState(null),
    [billingForm, setBillingForm] = useState({
      discountRupees: '0',
      extraFeeRupees: '0',
      billingNote: '',
    });

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQ(q.trim()), 250);
    return () => clearTimeout(timer);
  }, [q]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    const params = new URLSearchParams({ page, limit: 10 });
    if (equipmentId) params.set('equipmentId', equipmentId);
    if (attention) params.set('attention', attention);
    if (statusFilter) params.set('status', statusFilter);
    if (debouncedQ) params.set('q', debouncedQ);
    if (sort && sort !== 'newest') params.set('sort', sort);
    if (todayFilter) {
      params.set('todayFilter', todayFilter);
    } else {
      if (startDate) params.set('startDate', startDate);
      if (endDate) params.set('endDate', endDate);
    }
    api(`/admin/bookings?${params}`, { signal: controller.signal })
      .then((res) => {
        setData(res);
        setLoading(false);
      })
      .catch((e) => {
        if (e.name !== 'AbortError') {
          setError(e.message);
          setLoading(false);
          if (e.status === 401) onUnauthorized();
        }
      });
    return () => controller.abort();
  }, [
    page,
    statusFilter,
    attention,
    equipmentId,
    debouncedQ,
    todayFilter,
    sort,
    startDate,
    endDate,
    revision,
    onUnauthorized,
  ]);

  async function update(id, status) {
    setBusy(true);
    setError('');
    try {
      await api(`/admin/bookings/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setRevision((n) => n + 1);
    } catch (e) {
      setError(e.message);
      if (e.status === 401) onUnauthorized();
    } finally {
      setBusy(false);
    }
  }

  async function retryRefund(id) {
    setBusy(true);
    setError('');
    try {
      await api(`/admin/bookings/${id}/retry-refund`, { method: 'POST' });
      setRevision((n) => n + 1);
    } catch (e) {
      setError(e.message);
      if (e.status === 401) onUnauthorized();
    } finally {
      setBusy(false);
    }
  }

  async function exportCsv() {
    setError('');
    const params = new URLSearchParams();
    if (equipmentId) params.set('equipmentId', equipmentId);
    if (attention) params.set('attention', attention);
    if (statusFilter) params.set('status', statusFilter);
    if (debouncedQ) params.set('q', debouncedQ);
    if (sort && sort !== 'newest') params.set('sort', sort);
    if (todayFilter) {
      params.set('todayFilter', todayFilter);
    } else {
      if (startDate) params.set('startDate', startDate);
      if (endDate) params.set('endDate', endDate);
    }
    try {
      const response = await fetch(`/api/admin/bookings/export?${params}`);
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || 'Could not export bookings.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'bookings-export.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e.message);
    }
  }

  async function openCreateModal() {
    setError('');
    setCreateOpen(true);
    if (equipmentList.length === 0) {
      try {
        const res = await api('/equipment?page=1');
        const items = res.items || [];
        setEquipmentList(items);
        if (items[0] && !createForm.equipmentId) {
          setCreateForm((f) => ({ ...f, equipmentId: items[0]._id }));
        }
      } catch (e) {
        setError(e.message);
      }
    }
  }

  async function submitCreate(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/admin/bookings', {
        method: 'POST',
        body: JSON.stringify({
          ...createForm,
          units: Number(createForm.units) || 1,
        }),
      });
      setCreateOpen(false);
      setCreateForm((f) => ({
        ...f,
        name: '',
        email: '',
        phone: '',
        company: '',
        units: 1,
      }));
      setRevision((n) => n + 1);
    } catch (err) {
      setError(err.message);
      if (err.status === 401) onUnauthorized();
    } finally {
      setBusy(false);
    }
  }

  async function submitNotes(e) {
    e.preventDefault();
    if (!notesTarget) return;
    setBusy(true);
    setError('');
    try {
      await api(`/admin/bookings/${notesTarget._id}`, {
        method: 'PATCH',
        body: JSON.stringify({ inspectionNotes: notesText }),
      });
      setNotesTarget(null);
      setRevision((n) => n + 1);
    } catch (err) {
      setError(err.message);
      if (err.status === 401) onUnauthorized();
    } finally {
      setBusy(false);
    }
  }

  async function submitBilling(e) {
    e.preventDefault();
    if (!billingTarget) return;
    setBusy(true);
    setError('');
    try {
      await api(`/admin/bookings/${billingTarget._id}/billing`, {
        method: 'PATCH',
        body: JSON.stringify({
          discountCents: Math.max(
            0,
            Math.round(Number(billingForm.discountRupees || 0) * 100)
          ),
          extraFeeCents: Math.max(
            0,
            Math.round(Number(billingForm.extraFeeRupees || 0) * 100)
          ),
          billingNote: billingForm.billingNote,
        }),
      });
      setBillingTarget(null);
      setRevision((n) => n + 1);
    } catch (err) {
      setError(err.message);
      if (err.status === 401) onUnauthorized();
    } finally {
      setBusy(false);
    }
  }

  async function markPaid(bookingId) {
    setBusy(true);
    setError('');
    try {
      await api(`/admin/bookings/${bookingId}/mark-paid`, {
        method: 'POST',
        body: '{}',
      });
      setRevision((n) => n + 1);
    } catch (err) {
      setError(err.message);
      if (err.status === 401) onUnauthorized();
    } finally {
      setBusy(false);
    }
  }

  const activeFilterCount =
    (statusFilter ? 1 : 0) +
    (todayFilter ? 1 : 0) +
    (startDate || endDate ? 1 : 0) +
    (sort !== 'newest' ? 1 : 0);

  return (
    <>
      {equipmentId && (
        <p>
          {initialView.name} ·{' '}
          <button
            className="secondary"
            onClick={() => {
              setEquipmentId('');
              setPage(1);
            }}
          >
            Clear equipment filter
          </button>
        </p>
      )}
      {attention && (
        <p>
          {attentionLabels[attention]} ·{' '}
          <button
            className="secondary"
            onClick={() => {
              setAttention('');
              setPage(1);
            }}
          >
            Clear filter
          </button>
        </p>
      )}
      <div className="admin-mobile-toolbar">
        <div className="admin-mobile-actions">
          {canCreate && (
            <button
              type="button"
              className="admin-mobile-new-btn"
              onClick={openCreateModal}
              disabled={busy}
            >
              + New booking
            </button>
          )}
          <button
            type="button"
            className="secondary admin-mobile-filter-btn"
            aria-expanded={mobileFiltersOpen}
            onClick={() => setMobileFiltersOpen((o) => !o)}
          >
            <span>Filters</span>
            {activeFilterCount > 0 && (
              <span className="admin-filter-badge">{activeFilterCount}</span>
            )}
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
              <path
                d="M4 6l4 4 4-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
        <SearchInput
          className="admin-mobile-search"
          ariaLabel="Search bookings"
          placeholder="Search customer, equipment, or ID…"
          value={q}
          onChange={(val) => {
            setQ(val);
            setPage(1);
          }}
        />
      </div>
      <div className={`admin-bookings-filters${mobileFiltersOpen ? ' is-open' : ''}`}>
        <div className="admin-filter-strip">
          <PillGroup
            className="pills admin-tabs"
            ariaLabel="Filter by status"
            value={statusFilter}
            options={[
              { value: '', label: 'All statuses' },
              ...statuses.map((s) => ({ value: s, label: s })),
            ]}
            onChange={(s) => {
              setStatusFilter(s);
              setPage(1);
            }}
          />
          <PillGroup
            className="segmented-control"
            ariaLabel="Quick date filters"
            value={todayFilter}
            options={[
              { value: '', label: 'All dates' },
              { value: 'pickups', label: 'Pickups today' },
              { value: 'returns', label: 'Returns today' },
              { value: 'overdue', label: 'Overdue' },
            ]}
            onChange={(val) => {
              setTodayFilter(val);
              if (val) {
                setStartDate('');
                setEndDate('');
              }
              setPage(1);
            }}
          />
        </div>
        <div className="admin-filter-card">
          <div className="admin-filter-row">
            <SearchInput
              className="admin-search"
              ariaLabel="Search bookings"
              placeholder="Search customer, email, equipment, or ID…"
              value={q}
              onChange={(val) => {
                setQ(val);
                setPage(1);
              }}
            />
            <DateRangeInputs
              className="admin-date-range"
              startLabel=""
              endLabel=""
              startAriaLabel="From date"
              endAriaLabel="To date"
              startPlaceholder="From date"
              endPlaceholder="To date"
              startDate={startDate}
              endDate={endDate}
              clearClassName="secondary admin-clear-btn"
              onStartChange={(val) => {
                setTodayFilter('');
                setStartDate(val);
                setPage(1);
              }}
              onEndChange={(val) => {
                setTodayFilter('');
                setEndDate(val);
                setPage(1);
              }}
              onClear={() => {
                setStartDate('');
                setEndDate('');
                setPage(1);
              }}
            >
              <div className="sort-control">
                <Dropdown
                  value={sort}
                  ariaLabel="Sort bookings"
                  options={[
                    { value: 'newest', label: 'Newest first' },
                    { value: 'oldest', label: 'Oldest first' },
                    { value: 'start_asc', label: 'Start date: Soonest' },
                    { value: 'total_desc', label: 'Total: High → Low' },
                    { value: 'total_asc', label: 'Total: Low → High' },
                  ]}
                  onChange={(val) => {
                    setSort(val);
                    setPage(1);
                  }}
                />
              </div>
              {canExport && (
                <button
                  type="button"
                  className="secondary admin-clear-btn"
                  onClick={exportCsv}
                >
                  Export CSV
                </button>
              )}
              {canCreate && (
                <button
                  type="button"
                  className="admin-clear-btn admin-desktop-new-btn"
                  onClick={openCreateModal}
                  disabled={busy}
                >
                  + New booking
                </button>
              )}
            </DateRangeInputs>
          </div>
        </div>
      </div>
      <Notice>{error}</Notice>
      <p className="muted">
        Newest requests first. Completing or cancelling a booking releases its reserved
        units.
      </p>
      <DataTable
        data={data}
        loading={loading}
        loadingMessage="Loading bookings…"
        emptyMessage="No reservations yet. New requests will appear here."
        page={page}
        pageSize={10}
        onPageChange={setPage}
        columns={[
          { label: 'Booking ID', render: (b) => <code>{b._id}</code> },
          {
            label: 'Customer',
            render: (b) => (
              <div>
                <strong>{b.name}</strong>
                <br />
                {b.company}
              </div>
            ),
          },
          {
            label: 'Contact',
            render: (b) => (
              <div>
                {b.email}
                <br />
                {b.phone}
              </div>
            ),
          },
          {
            label: 'Equipment',
            render: (b) => (
              <>
                {b.equipmentName}
                <br />
                <small>
                  {b.units || 1} unit{(b.units || 1) === 1 ? '' : 's'}
                </small>
              </>
            ),
          },
          {
            label: 'Dates',
            render: (b) => (
              <div>
                {b.startDate}
                <br />
                {b.endDate}
              </div>
            ),
          },
          { label: 'Days', render: (b) => b.totalDays },
          {
            label: 'Total',
            render: (b) => (
              <>
                <strong>{money(b.totalCents)}</strong>
                {(b.discountCents > 0 || b.extraFeeCents > 0) && (
                  <>
                    <br />
                    <small className="muted">
                      {b.discountCents > 0 ? `-${money(b.discountCents)} ` : ''}
                      {b.extraFeeCents > 0 ? `+${money(b.extraFeeCents)}` : ''}
                    </small>
                  </>
                )}
              </>
            ),
          },
          {
            label: 'Status',
            render: (b) => {
              const next = statusTransitions[b.status] || [];
              const allowed = [b.status, ...next];
              return (
                <>
                  <Dropdown
                    className="status-dropdown"
                    value={b.status}
                    disabled={busy || !canWrite || next.length === 0}
                    ariaLabel={`Status for ${b.name}, booking ${b._id}`}
                    options={allowed.map((s) => ({ value: s, label: s }))}
                    onChange={(status) => update(b._id, status)}
                  />
                  <div style={{ marginTop: 4 }}>
                    <span
                      className="payment-badge"
                      data-payment={b.paymentStatus || 'unpaid'}
                    >
                      {b.paymentStatus || 'unpaid'}
                    </span>
                  </div>
                  {b.razorpayPaymentId && (
                    <small className="muted" style={{ display: 'block', marginTop: 2 }}>
                      {b.razorpayPaymentId}
                    </small>
                  )}
                  {b.inspectionNotes && (
                    <>
                      <br />
                      <small className="muted">{b.inspectionNotes}</small>
                    </>
                  )}
                </>
              );
            },
          },
          ...(canWrite || canBilling
            ? [
                {
                  label: 'Desk',
                  render: (b) => (
                    <div className="admin-row-actions">
                      {canWrite && (
                        <button
                          type="button"
                          className="secondary"
                          disabled={busy}
                          onClick={() => {
                            setError('');
                            setNotesTarget(b);
                            setNotesText(b.inspectionNotes || '');
                          }}
                        >
                          Notes
                        </button>
                      )}
                      {canBilling && (
                        <button
                          type="button"
                          className="secondary"
                          disabled={busy}
                          onClick={() => {
                            setError('');
                            setBillingTarget(b);
                            setBillingForm({
                              discountRupees: String((b.discountCents || 0) / 100),
                              extraFeeRupees: String((b.extraFeeCents || 0) / 100),
                              billingNote: b.billingNote || '',
                            });
                          }}
                        >
                          Billing
                        </button>
                      )}
                      {canBilling &&
                        b.status === 'Approved' &&
                        b.paymentStatus !== 'paid' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => markPaid(b._id)}
                          >
                            Mark paid
                          </button>
                        )}
                      {canBilling && b.paymentStatus === 'refund_pending' && (
                        <button
                          type="button"
                          className="secondary"
                          disabled={busy}
                          onClick={() => retryRefund(b._id)}
                        >
                          Retry refund
                        </button>
                      )}
                    </div>
                  ),
                },
              ]
            : []),
        ]}
      />

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        busy={busy}
        title="New walk-in booking"
      >
        <form className="admin-form" onSubmit={submitCreate}>
          <label>
            Equipment
            <Dropdown
              value={createForm.equipmentId}
              ariaLabel="Equipment"
              options={equipmentList.map((eq) => ({
                value: eq._id,
                label: `${eq.name} (${money(eq.dailyRateCents)}/day)`,
              }))}
              onChange={(val) => setCreateForm((f) => ({ ...f, equipmentId: val }))}
            />
          </label>
          <label>
            Customer name
            <input
              required
              minLength={2}
              value={createForm.name}
              onChange={(e) => setCreateForm((f) => ({ ...f, name: e.target.value }))}
            />
          </label>
          <label>
            Email
            <input
              required
              type="email"
              value={createForm.email}
              onChange={(e) => setCreateForm((f) => ({ ...f, email: e.target.value }))}
            />
          </label>
          <label>
            Phone
            <input
              required
              minLength={7}
              value={createForm.phone}
              onChange={(e) => setCreateForm((f) => ({ ...f, phone: e.target.value }))}
            />
          </label>
          <label>
            Company (optional)
            <input
              value={createForm.company}
              onChange={(e) => setCreateForm((f) => ({ ...f, company: e.target.value }))}
            />
          </label>
          <div className="admin-row-actions">
            <label>
              Start date
              <DatePicker
                required
                min={today()}
                value={createForm.startDate}
                ariaLabel="Start date"
                onChange={(val) => setCreateForm((f) => ({ ...f, startDate: val }))}
              />
            </label>
            <label>
              End date
              <DatePicker
                required
                min={createForm.startDate || today()}
                value={createForm.endDate}
                ariaLabel="End date"
                onChange={(val) => setCreateForm((f) => ({ ...f, endDate: val }))}
              />
            </label>
            <label>
              Units
              <input
                required
                type="number"
                min={1}
                max={MAX_BOOKING_UNITS}
                value={createForm.units}
                onChange={(e) => setCreateForm((f) => ({ ...f, units: e.target.value }))}
              />
            </label>
          </div>
          <Notice>{error}</Notice>
          <div className="admin-row-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => setCreateOpen(false)}
              disabled={busy}
            >
              Cancel
            </button>
            <button disabled={busy || !createForm.equipmentId}>
              {busy ? 'Creating…' : 'Create & confirm'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(notesTarget)}
        onClose={() => setNotesTarget(null)}
        busy={busy}
        title={notesTarget ? `Inspection notes · ${notesTarget.name}` : 'Notes'}
      >
        <form className="admin-form" onSubmit={submitNotes}>
          <label>
            Check-out / return condition notes
            <textarea
              rows={4}
              maxLength={500}
              value={notesText}
              onChange={(e) => setNotesText(e.target.value)}
            />
          </label>
          <Notice>{error}</Notice>
          <div className="admin-row-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => setNotesTarget(null)}
              disabled={busy}
            >
              Cancel
            </button>
            <button disabled={busy}>{busy ? 'Saving…' : 'Save notes'}</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(billingTarget)}
        onClose={() => setBillingTarget(null)}
        busy={busy}
        title={billingTarget ? `Billing · ${billingTarget.name}` : 'Billing'}
      >
        <form className="admin-form" onSubmit={submitBilling}>
          <label>
            Discount (INR)
            <input
              type="number"
              min={0}
              step="0.01"
              value={billingForm.discountRupees}
              onChange={(e) =>
                setBillingForm((f) => ({ ...f, discountRupees: e.target.value }))
              }
            />
          </label>
          <label>
            Late / damage fee (INR)
            <input
              type="number"
              min={0}
              step="0.01"
              value={billingForm.extraFeeRupees}
              onChange={(e) =>
                setBillingForm((f) => ({ ...f, extraFeeRupees: e.target.value }))
              }
            />
          </label>
          <label>
            Billing note
            <input
              maxLength={300}
              value={billingForm.billingNote}
              onChange={(e) =>
                setBillingForm((f) => ({ ...f, billingNote: e.target.value }))
              }
            />
          </label>
          <Notice>{error}</Notice>
          <div className="admin-row-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => setBillingTarget(null)}
              disabled={busy}
            >
              Cancel
            </button>
            <button disabled={busy}>{busy ? 'Saving…' : 'Update billing'}</button>
          </div>
        </form>
      </Modal>
    </>
  );
}
