import { useEffect, useState } from 'react';
import { money } from '@fieldwork/shared/rental';
import { api } from '../services/api.js';
import DataTable from './DataTable.jsx';
import Dropdown from './Dropdown.jsx';
import Notice from './Notice.jsx';
import PillGroup from './PillGroup.jsx';
import SearchInput from './SearchInput.jsx';

const ACTION_LABELS = {
  'booking.created_by_staff': 'Walk-in booking',
  'booking.status_updated': 'Booking status',
  'booking.inspection_updated': 'Inspection notes',
  'booking.billing_updated': 'Billing adjusted',
  'equipment.created': 'Equipment added',
  'equipment.updated': 'Equipment updated',
  'equipment.deleted': 'Equipment deleted',
  'user.created': 'Staff created',
  'user.updated': 'Staff updated',
  'user.deleted': 'Staff deleted',
  'user.password_changed': 'Password changed',
  'review.moderated': 'Review moderated',
  'review.deleted': 'Review deleted',
  'blocked_word.added': 'Blocked word added',
  'blocked_word.deleted': 'Blocked word removed',
};

function formatScalar(field, val) {
  if (field === 'dailyRateCents') return money(val);
  const str = String(val ?? '').trim();
  if (!str) return 'empty';
  return str.length > 60 ? `${str.slice(0, 57)}…` : str;
}

function formatChange(c) {
  if (c.field === 'maintenanceDates') {
    const from = Array.isArray(c.from) ? c.from : [];
    const to = Array.isArray(c.to) ? c.to : [];
    const added = to.filter((d) => !from.includes(d));
    const removed = from.filter((d) => !to.includes(d));
    return [
      added.length ? `added ${added.join(', ')}` : '',
      removed.length ? `removed ${removed.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join('; ');
  }

  if (c.field === 'specs') {
    const from = c.from && typeof c.from === 'object' ? c.from : {};
    const to = c.to && typeof c.to === 'object' ? c.to : {};
    const keys = [...new Set([...Object.keys(from), ...Object.keys(to)])];
    const diffs = [];
    for (const k of keys) {
      if (from[k] === to[k]) continue;
      if (!(k in from)) diffs.push(`+${k}: ${to[k]}`);
      else if (!(k in to)) diffs.push(`-${k}`);
      else diffs.push(`${k}: ${from[k]} → ${to[k]}`);
    }
    return diffs.join(', ');
  }

  if (c.field === 'image') {
    return c.from ? 'replaced' : 'added';
  }

  return `${formatScalar(c.field, c.from)} → ${formatScalar(c.field, c.to)}`;
}

function AuditSummary({ log }) {
  const changes = log.details?.changes;
  if (
    log.action === 'equipment.updated' &&
    Array.isArray(changes) &&
    changes.length > 0
  ) {
    const heading = log.summary.split(':')[0];
    return (
      <div>
        <div>{heading}</div>
        <ul className="audit-details">
          {changes.map((c) => (
            <li key={c.field}>
              <strong>{c.label}:</strong> {formatChange(c)}
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return log.summary;
}

export default function AdminAuditLogs({ onUnauthorized }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [entityType, setEntityType] = useState('');
  const [actor, setActor] = useState('');
  const [debouncedActor, setDebouncedActor] = useState('');
  const [sort, setSort] = useState('newest');
  const [error, setError] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedActor(actor.trim()), 250);
    return () => clearTimeout(timer);
  }, [actor]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ page, limit: 10 });
    if (entityType) params.set('entityType', entityType);
    if (debouncedActor) params.set('actor', debouncedActor);
    if (sort && sort !== 'newest') params.set('sort', sort);
    api(`/admin/audit-logs?${params}`, { signal: controller.signal })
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
  }, [page, entityType, debouncedActor, sort, onUnauthorized]);

  return (
    <div className="admin-audit">
      <div className="admin-filter-card">
        <div className="admin-filter-row">
          <PillGroup
            className="pills admin-tabs"
            ariaLabel="Filter activity by type"
            value={entityType}
            options={[
              { value: '', label: 'All activity' },
              { value: 'booking', label: 'Bookings' },
              { value: 'equipment', label: 'Equipment' },
              { value: 'user', label: 'Staff' },
            ]}
            onChange={(val) => {
              setEntityType(val);
              setPage(1);
            }}
          />
          <SearchInput
            className="admin-search"
            ariaLabel="Filter by staff email"
            placeholder="Filter by staff email…"
            value={actor}
            onChange={(val) => {
              setActor(val);
              setPage(1);
            }}
          />
          <div className="sort-control">
            <Dropdown
              value={sort}
              ariaLabel="Sort activity log"
              options={[
                { value: 'newest', label: 'Newest first' },
                { value: 'oldest', label: 'Oldest first' },
              ]}
              onChange={(val) => {
                setSort(val);
                setPage(1);
              }}
            />
          </div>
        </div>
      </div>

      <Notice>{error}</Notice>

      <DataTable
        data={data}
        loading={loading}
        loadingMessage="Loading activity log…"
        emptyMessage="No staff activity recorded yet."
        page={page}
        pageSize={10}
        onPageChange={setPage}
        columns={[
          {
            label: 'Time',
            render: (log) =>
              log.createdAt ? new Date(log.createdAt).toLocaleString() : '—',
          },
          { label: 'Actor', render: (log) => log.actor },
          {
            label: 'Action',
            render: (log) => (
              <span className="badge">{ACTION_LABELS[log.action] || log.action}</span>
            ),
          },
          {
            label: 'Summary',
            render: (log) => <AuditSummary log={log} />,
          },
          { label: 'Record ID', render: (log) => <code>{log.entityId}</code> },
        ]}
      />
    </div>
  );
}
