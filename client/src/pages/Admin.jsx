import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { hasPermission, roleLabels } from '@fieldwork/shared/rental';
import '../styles/admin.css';
import { api } from '../services/api.js';
import AdminLogin from '../components/AdminLogin.jsx';
import AdminBookings from '../components/AdminBookings.jsx';
import AdminEquipment from '../components/AdminEquipment.jsx';
import AdminAuditLogs from '../components/AdminAuditLogs.jsx';
import AdminReviews from '../components/AdminReviews.jsx';
import AdminServiceZones from '../components/AdminServiceZones.jsx';
import AdminUsers from '../components/AdminUsers.jsx';
import Modal from '../components/Modal.jsx';
import Notice from '../components/Notice.jsx';
import Reports from '../components/Reports.jsx';
import FieldDesk from '../components/FieldDesk.jsx';

const TABS = [
  {
    id: 'reports',
    label: 'Reports',
    heading: 'Rental reports',
    permission: 'reports:read',
  },
  {
    id: 'bookings',
    label: 'Bookings',
    heading: 'Rental bookings',
    permission: 'bookings:read',
  },
  {
    id: 'equipment',
    label: 'Equipment',
    heading: 'Equipment catalog',
    permission: 'equipment:read',
  },
  {
    id: 'zones',
    label: 'Supply zones',
    heading: 'Jaipur supply zones',
    permission: 'equipment:read',
  },
  {
    id: 'field',
    label: 'Field operations',
    heading: 'Deliveries and collections',
    permission: 'bookings:write',
  },
  {
    id: 'tasks',
    label: 'My Tasks',
    heading: 'My assigned tasks',
    permission: 'tasks:assigned',
  },
  {
    id: 'activity',
    label: 'Activity log',
    heading: 'Activity log',
    permission: 'audit:read',
  },
  {
    id: 'reviews',
    label: 'Reviews',
    heading: 'Customer reviews',
    permission: 'reviews:read',
  },
  {
    id: 'users',
    label: 'Staff',
    heading: 'Staff & permissions',
    permission: 'users:manage',
  },
];

export default function Admin() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [user, setUser] = useState(null);
  const [bookingView, setBookingView] = useState({});
  const { pathname } = useLocation();
  const [fieldQuery, setFieldQuery] = useState('');
  const defaultTab = user?.role === 'staff' ? 'tasks' : 'reports';
  const tab =
    searchParams.get('tab') || (pathname === '/admin/bookings' ? 'bookings' : defaultTab);
  const setTab = useCallback(
    (next) => {
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev);
          if (!next) params.delete('tab');
          else params.set('tab', next);
          return params;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );
  const [error, setError] = useState('');
  const [pwOpen, setPwOpen] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState('');
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '' });
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);
  const mobileMenuRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return;
    function onPointerDown(e) {
      const insideDesktop = menuRef.current && menuRef.current.contains(e.target);
      const insideMobile =
        mobileMenuRef.current && mobileMenuRef.current.contains(e.target);
      if (!insideDesktop && !insideMobile) {
        setMenuOpen(false);
      }
    }
    function onKeyDown(e) {
      if (e.key === 'Escape') setMenuOpen(false);
    }
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const handleUnauthorized = useCallback(() => setUser(false), []);

  useEffect(() => {
    api('/admin/session')
      .then((res) => setUser(res.user || false))
      .catch((e) => {
        setUser(false);
        if (e.status !== 401) setError(e.message);
      });
  }, []);

  const allowedTabs = useMemo(() => {
    if (!user) return [];
    return TABS.filter((t) => hasPermission(user.role, t.permission));
  }, [user]);

  useEffect(() => {
    if (allowedTabs.length > 0 && !allowedTabs.some((t) => t.id === tab)) {
      setTab(allowedTabs[0].id);
    }
  }, [allowedTabs, tab, setTab]);

  async function logout() {
    setError('');
    try {
      await api('/admin/logout', { method: 'POST', body: '{}' });
      setUser(false);
    } catch (e) {
      setError(e.message);
    }
  }

  async function changePassword(e) {
    e.preventDefault();
    setPwBusy(true);
    setPwError('');
    try {
      const res = await api('/admin/change-password', {
        method: 'POST',
        body: JSON.stringify(pwForm),
      });
      setUser(res.user || user);
      setPwForm({ currentPassword: '', newPassword: '' });
      setPwOpen(false);
    } catch (err) {
      setPwError(err.message);
      if (err.status === 401) handleUnauthorized();
    } finally {
      setPwBusy(false);
    }
  }

  if (user === null) {
    return (
      <div className="admin-auth-wrap">
        <div className="admin-auth-brand">
          <span className="brand-mark">F</span>FIELDWORK
          <span className="brand-sub">OPERATIONS DESK</span>
        </div>
        <section>
          <p>Checking your session…</p>
        </section>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="admin-auth-wrap">
        <div className="admin-auth-brand">
          <span className="brand-mark">F</span>FIELDWORK
          <span className="brand-sub">OPERATIONS DESK</span>
        </div>
        <AdminLogin
          onSuccess={(loggedInUser) => setUser(loggedInUser)}
          initialError={error}
        />
      </div>
    );
  }

  const currentTab = allowedTabs.find((t) => t.id === tab) || allowedTabs[0];

  function renderAccountMenu(ref) {
    return (
      <div className="account-menu" ref={ref}>
        <button
          type="button"
          className="secondary account-trigger"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((o) => !o)}
        >
          <span className="account-avatar" aria-hidden="true">
            {(user.name || user.email || '?').trim().charAt(0).toUpperCase()}
          </span>
          <span className="account-label">
            {user.name} · {roleLabels[user.role] || user.role}
          </span>
          <svg
            className={`account-chevron${menuOpen ? ' open' : ''}`}
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M4 6l4 4 4-4"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        {menuOpen && (
          <div className="account-dropdown" role="menu">
            <div className="account-dropdown-head">
              <strong>{user.name}</strong>
              <small className="muted">{user.email}</small>
            </div>
            <button
              type="button"
              role="menuitem"
              className="account-menu-item"
              onClick={() => {
                setMenuOpen(false);
                setPwError('');
                setPwOpen(true);
              }}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 20 20"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M7.3 8.6a3.5 3.5 0 1 0 0 2.8h1.4l.7-.9.8.9h.7l.7-.9.8.9h.9a3.2 3.2 0 0 0 5.8.1h-2.6l-.8-1.5.8-1.5h2.6a3.2 3.2 0 0 0-5.8.1z M4 8.6l1.2.7v1.4l-1.2.7-1.2-.7V9.3z"
                  fillRule="evenodd"
                  fill="#efb944"
                  stroke="#203a32"
                  strokeWidth=".7"
                  strokeLinejoin="round"
                />
              </svg>
              Change password
            </button>
            <button
              type="button"
              role="menuitem"
              className="account-menu-item danger"
              onClick={() => {
                setMenuOpen(false);
                logout();
              }}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 20 20"
                fill="none"
                aria-hidden="true"
              >
                <g transform="rotate(-17 4 9)">
                  <rect
                    x="4"
                    y="7.4"
                    width="15"
                    height="3.2"
                    rx=".3"
                    fill="#efb944"
                    stroke="#203a32"
                    strokeWidth=".8"
                  />
                  <path
                    d="M6 10.2l1.8-2.4h1.6l-1.8 2.4zm4.4 0 1.8-2.4h1.6L12 10.2zm4.4 0 1.8-2.4h1.6l-1.8 2.4z"
                    fill="#203a32"
                  />
                </g>
                <path d="M1.8 17V9a2.2 2.2 0 0 1 4.4 0v8H7v1.2H1V17z" fill="#203a32" />
                <circle cx="4" cy="9" r=".9" fill="#d8e5df" />
                <path
                  d="M11.5 14.5h5.5m0 0-2-2m2 2-2 2"
                  stroke="#9e2a2b"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              Sign out
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <div className="admin-sidebar-top">
          <Link className="admin-sidebar-brand" to="/admin">
            <span className="admin-sidebar-mark">F</span>
            <span className="admin-sidebar-title">
              <strong>FIELDWORK</strong>
              <span>Operations Desk</span>
            </span>
          </Link>
          <nav className="admin-sidebar-nav" role="tablist" aria-label="Admin sections">
            {allowedTabs.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                className="admin-sidebar-link"
                aria-selected={currentTab?.id === t.id}
                onClick={() => {
                  setFieldQuery('');
                  setBookingView({});
                  setTab(t.id);
                }}
              >
                {t.label}
              </button>
            ))}
          </nav>
        </div>
        <div className="admin-sidebar-footer">{renderAccountMenu(menuRef)}</div>
      </aside>

      <div className="admin-workspace">
        <div className="admin-workspace-header">
          <div>
            <p className="eyebrow">OPERATIONS DESK</p>
            <h1>{currentTab?.heading || 'Operations'}</h1>
          </div>
          <div className="admin-mobile-account">{renderAccountMenu(mobileMenuRef)}</div>
        </div>

        {user.mustChangePassword && (
          <Notice>
            Your account requires a password update. Click <strong>Password</strong> above
            to set a new password.
          </Notice>
        )}

        <Modal
          open={pwOpen}
          onClose={() => setPwOpen(false)}
          busy={pwBusy}
          className="admin-form"
          title="Change password"
        >
          <form onSubmit={changePassword}>
            <label>
              Current password
              <input
                required
                type="password"
                autoComplete="current-password"
                maxLength={72}
                value={pwForm.currentPassword}
                onChange={(e) =>
                  setPwForm((f) => ({ ...f, currentPassword: e.target.value }))
                }
              />
            </label>
            <label>
              New password (min 10 characters)
              <input
                required
                type="password"
                autoComplete="new-password"
                minLength={10}
                maxLength={72}
                value={pwForm.newPassword}
                onChange={(e) =>
                  setPwForm((f) => ({ ...f, newPassword: e.target.value }))
                }
              />
            </label>
            <Notice>{pwError}</Notice>
            <div className="admin-row-actions">
              <button
                type="button"
                className="secondary"
                onClick={() => setPwOpen(false)}
                disabled={pwBusy}
              >
                Cancel
              </button>
              <button disabled={pwBusy}>
                {pwBusy ? 'Updating…' : 'Update password'}
              </button>
            </div>
          </form>
        </Modal>

        <div className="admin-content">
          {['field', 'tasks'].includes(currentTab?.id) ? (
            <FieldDesk user={user} initialQuery={fieldQuery} />
          ) : currentTab?.id === 'reports' ? (
            <Reports
              onUnauthorized={handleUnauthorized}
              onOpenBookings={(filter) => {
                setBookingView(filter);
                setTab('bookings');
              }}
            />
          ) : currentTab?.id === 'equipment' ? (
            <AdminEquipment
              onUnauthorized={handleUnauthorized}
              canWrite={hasPermission(user.role, 'equipment:write')}
              canDelete={hasPermission(user.role, 'equipment:delete')}
            />
          ) : currentTab?.id === 'zones' ? (
            <AdminServiceZones
              onUnauthorized={handleUnauthorized}
              canWrite={hasPermission(user.role, 'equipment:write')}
            />
          ) : currentTab?.id === 'activity' ? (
            <AdminAuditLogs onUnauthorized={handleUnauthorized} />
          ) : currentTab?.id === 'reviews' ? (
            <AdminReviews
              onUnauthorized={handleUnauthorized}
              canWrite={hasPermission(user.role, 'reviews:write')}
            />
          ) : currentTab?.id === 'users' ? (
            <AdminUsers currentUser={user} onUnauthorized={handleUnauthorized} />
          ) : (
            <AdminBookings
              key={JSON.stringify(bookingView)}
              initialView={bookingView}
              onUnauthorized={handleUnauthorized}
              canCreate={hasPermission(user.role, 'bookings:create')}
              canExport={hasPermission(user.role, 'bookings:export')}
              canWrite={hasPermission(user.role, 'bookings:write')}
              canBilling={hasPermission(user.role, 'bookings:billing')}
            />
          )}
        </div>
      </div>
    </div>
  );
}
