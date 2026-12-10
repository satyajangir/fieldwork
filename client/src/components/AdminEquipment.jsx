import { useCallback, useEffect, useState } from 'react';
import { categories, money } from '@fieldwork/shared/rental';
import { api } from '../services/api.js';
import { equipmentImage } from '../utils/equipmentImage.js';
import Dropdown from './Dropdown.jsx';
import DataTable from './DataTable.jsx';
import Notice from './Notice.jsx';
import SearchInput from './SearchInput.jsx';
import StockStepper from './StockStepper.jsx';
import EquipmentFormModal from './EquipmentFormModal.jsx';

export default function AdminEquipment({
  onUnauthorized,
  canWrite = true,
  canDelete = true,
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState('name_asc');
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [editingItem, setEditingItem] = useState(null);
  const [showForm, setShowForm] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQ(q.trim()), 250);
    return () => clearTimeout(timer);
  }, [q]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    const params = new URLSearchParams({ page, limit: 10 });
    if (debouncedQ) params.set('q', debouncedQ);
    if (category) params.set('category', category);
    if (sort && sort !== 'name_asc') params.set('sort', sort);
    api(`/equipment?${params}`, { signal: controller.signal })
      .then((res) => {
        setData(res);
        setLoading(false);
      })
      .catch((e) => {
        if (e.name !== 'AbortError') {
          setError(e.message);
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [page, debouncedQ, category, sort, revision]);

  const closeForm = useCallback(() => {
    setShowForm(false);
    setEditingItem(null);
  }, []);

  function openCreate() {
    setEditingItem(null);
    setError('');
    setShowForm(true);
  }

  function openEdit(item) {
    setEditingItem(item);
    setError('');
    setShowForm(true);
  }

  async function adjustStock(item, delta) {
    const current = item.quantity ?? 1;
    const next = Math.max(1, current + delta);
    if (next === current || busy) return;
    setBusy(true);
    setError('');
    try {
      await api(`/admin/equipment/${item._id}`, {
        method: 'PATCH',
        body: JSON.stringify({ quantity: next }),
      });
      setRevision((n) => n + 1);
    } catch (e) {
      setError(e.message);
      if (e.status === 401) onUnauthorized();
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(item) {
    if (!window.confirm(`Delete "${item.name}"? This cannot be undone.`)) return;
    setBusy(true);
    setError('');
    try {
      await api(`/admin/equipment/${item._id}`, { method: 'DELETE' });
      if (editingItem?._id === item._id) closeForm();
      setRevision((n) => n + 1);
    } catch (e) {
      setError(e.message);
      if (e.status === 401) onUnauthorized();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-equipment">
      <div className="admin-filter-card">
        <div className="admin-filter-row">
          <SearchInput
            className="admin-search"
            ariaLabel="Search equipment"
            placeholder="Search name or description…"
            value={q}
            onChange={(val) => {
              setQ(val);
              setPage(1);
            }}
          />
          <div className="admin-date-range">
            <div className="admin-category-filter">
              <Dropdown
                value={category}
                ariaLabel="Filter by category"
                options={['', ...categories].map((c) => ({
                  value: c,
                  label: c || 'All categories',
                }))}
                onChange={(c) => {
                  setCategory(c);
                  setPage(1);
                }}
              />
            </div>
            <div className="sort-control">
              <Dropdown
                value={sort}
                ariaLabel="Sort equipment"
                options={[
                  { value: 'name_asc', label: 'Name: A–Z' },
                  { value: 'rate_asc', label: 'Daily rate: Low → High' },
                  { value: 'rate_desc', label: 'Daily rate: High → Low' },
                  { value: 'stock_asc', label: 'Stock: Low → High' },
                  { value: 'stock_desc', label: 'Stock: High → Low' },
                ]}
                onChange={(val) => {
                  setSort(val);
                  setPage(1);
                }}
              />
            </div>
            {(q || category) && (
              <button
                type="button"
                className="secondary admin-clear-btn"
                onClick={() => {
                  setQ('');
                  setCategory('');
                  setPage(1);
                }}
              >
                Clear filters
              </button>
            )}
            {canWrite && (
              <button
                type="button"
                className="admin-clear-btn"
                onClick={openCreate}
                disabled={busy}
              >
                + Add equipment
              </button>
            )}
          </div>
        </div>
      </div>

      {!showForm && <Notice>{error}</Notice>}

      <EquipmentFormModal
        open={showForm}
        editingItem={editingItem}
        onClose={closeForm}
        onSaved={() => setRevision((n) => n + 1)}
        onUnauthorized={onUnauthorized}
      />

      <DataTable
        data={data}
        loading={loading}
        loadingMessage="Loading equipment…"
        emptyMessage="No equipment items found."
        page={page}
        pageSize={10}
        onPageChange={setPage}
        columns={[
          {
            label: 'Image',
            render: (item) => {
              const img = equipmentImage(item);
              return img ? (
                <img className="admin-thumb" src={img} alt={item.name} />
              ) : (
                <span className="muted">—</span>
              );
            },
          },
          {
            label: 'Name',
            render: (item) => {
              const maintCount = (item.maintenanceDates || []).length;
              return (
                <>
                  <strong>{item.name}</strong>
                  <br />
                  <code>{item.slug}</code>
                  {maintCount > 0 && (
                    <>
                      <br />
                      <small className="maint-note">
                        {maintCount} maintenance date{maintCount === 1 ? '' : 's'}
                      </small>
                    </>
                  )}
                </>
              );
            },
          },
          { label: 'Category', render: (item) => item.category },
          { label: 'Daily rate', render: (item) => money(item.dailyRateCents) },
          {
            label: 'Stock & Today',
            render: (item) => (
              <StockStepper item={item} busy={busy || !canWrite} onAdjust={adjustStock} />
            ),
          },
          ...(canWrite || canDelete
            ? [
                {
                  label: 'Actions',
                  render: (item) => (
                    <div className="admin-row-actions">
                      {canWrite && (
                        <button
                          type="button"
                          className="secondary"
                          disabled={busy}
                          onClick={() => openEdit(item)}
                        >
                          Edit
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          className="secondary danger"
                          disabled={busy}
                          onClick={() => handleDelete(item)}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  ),
                },
              ]
            : []),
        ]}
      />
    </div>
  );
}
