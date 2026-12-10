import { useCallback, useEffect, useState } from 'react';
import { userRoles, roleLabels } from '@fieldwork/shared/rental';
import { api } from '../services/api.js';
import DataTable from './DataTable.jsx';
import Dropdown from './Dropdown.jsx';
import Modal from './Modal.jsx';
import Notice from './Notice.jsx';

const EMPTY_FORM = {
  name: '',
  email: '',
  password: '',
  role: 'staff',
  mustChangePassword: true,
};

export default function AdminUsers({ currentUser, onUnauthorized }) {
  const [users, setUsers] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState(1);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    api('/admin/users', { signal: controller.signal })
      .then((res) => {
        setUsers(res.items || []);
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
  }, [revision, onUnauthorized]);

  const closeModal = useCallback(() => {
    setModalOpen(false);
    setEditingUser(null);
    setForm(EMPTY_FORM);
  }, []);

  function openCreate() {
    setEditingUser(null);
    setForm(EMPTY_FORM);
    setError('');
    setModalOpen(true);
  }

  function openEdit(user) {
    setEditingUser(user);
    setForm({
      name: user.name,
      email: user.email,
      password: '',
      role: user.role,
      mustChangePassword: Boolean(user.mustChangePassword),
    });
    setError('');
    setModalOpen(true);
  }

  async function saveUser(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (editingUser) {
        const body = {
          name: form.name.trim(),
          role: form.role,
          mustChangePassword: Boolean(form.mustChangePassword),
        };
        if (form.password) body.password = form.password;
        await api(`/admin/users/${editingUser.id}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        });
      } else {
        await api('/admin/users', {
          method: 'POST',
          body: JSON.stringify({
            name: form.name.trim(),
            email: form.email.trim(),
            password: form.password,
            role: form.role,
            mustChangePassword: Boolean(form.mustChangePassword),
          }),
        });
      }
      closeModal();
      setRevision((n) => n + 1);
    } catch (err) {
      setError(err.message);
      if (err.status === 401) onUnauthorized();
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(user) {
    setBusy(true);
    setError('');
    try {
      await api(`/admin/users/${user.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !user.isActive }),
      });
      setRevision((n) => n + 1);
    } catch (err) {
      setError(err.message);
      if (err.status === 401) onUnauthorized();
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(user) {
    if (!window.confirm(`Delete staff account for ${user.email}?`)) return;
    setBusy(true);
    setError('');
    try {
      await api(`/admin/users/${user.id}`, { method: 'DELETE' });
      setRevision((n) => n + 1);
    } catch (err) {
      setError(err.message);
      if (err.status === 401) onUnauthorized();
    } finally {
      setBusy(false);
    }
  }

  const safePage = users ? Math.min(page, Math.max(1, Math.ceil(users.length / 10))) : 1;
  const tableData = users
    ? {
        items: users.slice((safePage - 1) * 10, safePage * 10),
        total: users.length,
      }
    : null;

  return (
    <div className="admin-equipment">
      <div className="admin-filter-card">
        <div className="admin-filter-row">
          <p className="muted" style={{ margin: 0 }}>
            Manage staff access. Admins can manage users and delete equipment; Managers
            manage equipment, exports, and reports; Staff handle bookings.
          </p>
          <button type="button" onClick={openCreate} disabled={busy}>
            + Add staff member
          </button>
        </div>
      </div>

      {!modalOpen && <Notice>{error}</Notice>}

      <Modal
        open={modalOpen}
        onClose={closeModal}
        busy={busy}
        className="admin-form"
        title={editingUser ? `Edit ${editingUser.email}` : 'Add staff member'}
      >
        <form onSubmit={saveUser}>
          <label>
            Full name
            <input
              required
              minLength={2}
              maxLength={120}
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            />
          </label>
          {!editingUser && (
            <label>
              Email
              <input
                required
                type="email"
                maxLength={254}
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              />
            </label>
          )}
          <label>
            Role
            <Dropdown
              value={form.role}
              disabled={busy || editingUser?.id === currentUser?.id}
              ariaLabel="Staff role"
              options={userRoles.map((r) => ({ value: r, label: roleLabels[r] || r }))}
              onChange={(role) => setForm((f) => ({ ...f, role }))}
            />
          </label>
          <label>
            {editingUser ? 'New password (leave blank to keep current)' : 'Password'}
            <input
              type="password"
              required={!editingUser}
              minLength={10}
              maxLength={72}
              autoComplete="new-password"
              value={form.password}
              onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
            />
          </label>
          <label
            style={{
              display: 'flex',
              flexDirection: 'row',
              alignItems: 'center',
              gap: '0.5rem',
            }}
          >
            <input
              type="checkbox"
              checked={Boolean(form.mustChangePassword)}
              onChange={(e) =>
                setForm((f) => ({ ...f, mustChangePassword: e.target.checked }))
              }
            />
            Require password change on next sign-in
          </label>
          <Notice>{error}</Notice>
          <div className="admin-row-actions">
            <button
              type="button"
              className="secondary"
              onClick={closeModal}
              disabled={busy}
            >
              Cancel
            </button>
            <button disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          </div>
        </form>
      </Modal>

      <DataTable
        data={tableData}
        loading={loading}
        loadingMessage="Loading staff accounts…"
        emptyMessage="No staff accounts found."
        page={safePage}
        pageSize={10}
        onPageChange={setPage}
        columns={[
          {
            label: 'Name',
            render: (u) => (
              <>
                <strong>{u.name}</strong>
                {u.id === currentUser?.id && <small className="muted"> (You)</small>}
              </>
            ),
          },
          { label: 'Email', render: (u) => u.email },
          { label: 'Role', render: (u) => roleLabels[u.role] || u.role },
          {
            label: 'Status',
            render: (u) => (u.isActive ? 'Active' : 'Inactive'),
          },
          {
            label: 'Last login',
            render: (u) =>
              u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString('en-IN') : 'Never',
          },
          {
            label: 'Actions',
            render: (u) => {
              const isSelf = u.id === currentUser?.id;
              return (
                <div className="admin-row-actions">
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy}
                    onClick={() => openEdit(u)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy || isSelf}
                    onClick={() => toggleActive(u)}
                  >
                    {u.isActive ? 'Deactivate' : 'Activate'}
                  </button>
                  <button
                    type="button"
                    className="secondary danger"
                    disabled={busy || isSelf}
                    onClick={() => handleDelete(u)}
                  >
                    Delete
                  </button>
                </div>
              );
            },
          },
        ]}
      />
    </div>
  );
}
