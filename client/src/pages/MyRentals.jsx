import { canPayOnline } from '@fieldwork/shared/rental';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  bookedDates,
  MAX_BOOKING_UNITS,
  MAX_CUSTOMER_REQUEST_EDITS,
  money,
  rentalDays,
  today,
} from '@fieldwork/shared/rental';
import { api } from '../services/api.js';
import { equipmentImage } from '../utils/equipmentImage.js';
import AddressAutocomplete from '../components/AddressAutocomplete.jsx';
import DatePicker from '../components/DatePicker.jsx';
import Dropdown from '../components/Dropdown.jsx';
import Modal from '../components/Modal.jsx';
import Notice from '../components/Notice.jsx';
import Pager from '../components/Pager.jsx';
import PillGroup from '../components/PillGroup.jsx';

const PAGE_SIZE = 6;

const FILTER_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'Approved', label: 'Approved (Pay now)' },
  { value: 'Confirmed', label: 'Active' },
  { value: 'Pending', label: 'Pending' },
  { value: 'past', label: 'Past' },
];

const CANCEL_REASONS = [
  'Changed dates',
  'Project delayed',
  'Booked by mistake',
  'Found alternative',
  'Other',
];

function PasswordInput({
  name,
  value,
  onChange,
  minLength,
  maxLength = 72,
  autoComplete,
  required = true,
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="password-field">
      <input
        name={name}
        type={visible ? 'text' : 'password'}
        required={required}
        minLength={minLength}
        maxLength={maxLength}
        autoComplete={autoComplete}
        value={value}
        onChange={onChange}
      />
      <button
        type="button"
        className="secondary password-toggle"
        aria-label={visible ? 'Hide password' : 'Show password'}
        onClick={() => setVisible((v) => !v)}
      >
        {visible ? 'Hide' : 'Show'}
      </button>
    </div>
  );
}

function orderOutcomeText(b) {
  if (b.paymentStatus === 'refunded') {
    return 'Cancelled & Refunded — full payment has been refunded to your original payment method.';
  }
  if (b.paymentStatus === 'refund_pending') {
    return 'Cancelled — refund is currently being processed.';
  }
  if (b.status === 'Cancelled') {
    return 'Order Cancelled.';
  }
  if (b.status === 'Completed' && b.paymentStatus === 'paid') {
    return 'Completed & Paid — equipment returned.';
  }
  if (b.status === 'Confirmed' && b.paymentStatus === 'paid') {
    return 'Confirmed & Paid — equipment reserved.';
  }
  if (b.status === 'Approved' && b.paymentStatus !== 'paid') {
    return 'Approved — complete payment within 24 hours to confirm your booking.';
  }
  if (b.status === 'Pending') {
    return 'Pending admin approval — payment unlocks after approval.';
  }
  if (b.paymentStatus === 'paid') {
    return 'Payment Received.';
  }
  return `Order ${b.status} (${b.paymentStatus || 'unpaid'}).`;
}

export default function MyRentals() {
  const [items, setItems] = useState(null);
  const [user, setUser] = useState(null);
  const [mode, setMode] = useState('login');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [requestKinds, setRequestKinds] = useState({});
  const [requestDates, setRequestDates] = useState({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  const [editOpen, setEditOpen] = useState(false);
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState('');
  const [profileForm, setProfileForm] = useState({
    name: '',
    phone: '',
    company: '',
    address: '',
  });

  const [pwOpen, setPwOpen] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState('');
  const [pwForm, setPwForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });

  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState(CANCEL_REASONS[0]);
  const [cancelNote, setCancelNote] = useState('');
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState('');
  const [detailTargetId, setDetailTargetId] = useState(null);
  const [reviewTarget, setReviewTarget] = useState(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [editRequestTarget, setEditRequestTarget] = useState(null);
  const [editRequestForm, setEditRequestForm] = useState({
    startDate: '',
    endDate: '',
    units: 1,
  });
  const [editRequestBusy, setEditRequestBusy] = useState(false);
  const [editRequestError, setEditRequestError] = useState('');

  useEffect(() => {
    if (!menuOpen) return;
    function onPointerDown(e) {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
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

  async function load() {
    try {
      const [rentalsData, sessionData] = await Promise.all([
        api('/customer/rentals'),
        api('/customer/session'),
      ]);
      setItems(rentalsData.items);
      setUser(sessionData.user || null);
    } catch (e) {
      if (e.status === 401) {
        setItems(null);
        setUser(null);
      } else {
        throw e;
      }
    }
  }

  useEffect(() => {
    load().catch((e) => setMessage(e.message));
  }, []);

  async function submit(path, body, successNotice = '') {
    setBusy(true);
    setMessage('');
    try {
      await api('/customer/' + path, { method: 'POST', body: JSON.stringify(body) });
      if (path === 'register') {
        setMode('login');
        setMessage('Account created. Sign in to book equipment.');
      } else if (successNotice) {
        setMessage(successNotice);
      }
      await load();
    } catch (e) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }

  function openEditDetails() {
    if (!user) return;
    setMenuOpen(false);
    setEditError('');
    setMessage('');
    setProfileForm({
      name: user.name || '',
      phone: user.phone || '',
      company: user.company || '',
      address: user.address || '',
    });
    setEditOpen(true);
  }

  async function saveProfile(e) {
    e.preventDefault();
    setEditBusy(true);
    setEditError('');
    try {
      const res = await api('/customer/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          name: profileForm.name.trim(),
          phone: profileForm.phone.trim(),
          company: profileForm.company.trim(),
          address: profileForm.address.trim(),
        }),
      });
      if (res?.user) setUser(res.user);
      setEditOpen(false);
      setMessage('Account details updated.');
    } catch (err) {
      setEditError(err.message);
      if (err.status === 401) {
        setItems(null);
        setUser(null);
        setEditOpen(false);
      }
    } finally {
      setEditBusy(false);
    }
  }

  async function changePassword(e) {
    e.preventDefault();
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      setPwError('New passwords do not match.');
      return;
    }
    setPwBusy(true);
    setPwError('');
    try {
      await api('/customer/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: pwForm.currentPassword,
          newPassword: pwForm.newPassword,
        }),
      });
      setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setPwOpen(false);
      setMessage('Password updated.');
    } catch (err) {
      setPwError(err.message);
      if (err.status === 401) {
        setItems(null);
        setUser(null);
        setPwOpen(false);
      }
    } finally {
      setPwBusy(false);
    }
  }

  function openEditRequestModal(booking) {
    setEditRequestTarget(booking);
    setEditRequestForm({
      startDate: booking.startDate,
      endDate: booking.endDate,
      units: booking.units ?? 1,
    });
    setEditRequestError('');
  }

  async function submitEditRequest(e) {
    e.preventDefault();
    if (!editRequestTarget) return;
    setEditRequestBusy(true);
    setEditRequestError('');
    try {
      const updated = await api(`/customer/${editRequestTarget._id}/request`, {
        method: 'PATCH',
        body: JSON.stringify({
          startDate: editRequestForm.startDate,
          endDate: editRequestForm.endDate,
          units: Number(editRequestForm.units),
        }),
      });
      setEditRequestTarget(null);
      setMessage(
        updated.unchanged
          ? 'No changes were made to your request.'
          : `Request updated (${MAX_CUSTOMER_REQUEST_EDITS - (updated.editCount || 0)} edit${MAX_CUSTOMER_REQUEST_EDITS - (updated.editCount || 0) === 1 ? '' : 's'} remaining).`
      );
      await load();
    } catch (err) {
      setEditRequestError(err.message);
    } finally {
      setEditRequestBusy(false);
    }
  }

  function openCancelModal(booking, isDirect) {
    setCancelTarget({ booking, isDirect });
    setCancelReason(CANCEL_REASONS[0]);
    setCancelNote('');
    setCancelError('');
  }

  async function confirmCancel(e) {
    e.preventDefault();
    if (!cancelTarget) return;
    const reason =
      cancelReason === 'Other' && cancelNote.trim()
        ? cancelNote.trim()
        : cancelNote.trim()
          ? `${cancelReason}: ${cancelNote.trim()}`
          : cancelReason;
    setCancelBusy(true);
    setCancelError('');
    try {
      if (cancelTarget.isDirect) {
        await api(`/customer/${cancelTarget.booking._id}/cancel`, {
          method: 'POST',
          body: JSON.stringify({ reason }),
        });
        setMessage('Booking cancelled.');
      } else {
        await api(`/customer/${cancelTarget.booking._id}/requests`, {
          method: 'POST',
          body: JSON.stringify({ kind: 'cancellation', reason }),
        });
        setMessage('Cancellation request sent to operations.');
      }
      setCancelTarget(null);
      await load();
    } catch (err) {
      setCancelError(err.message);
      if (err.status === 401) {
        setItems(null);
        setUser(null);
        setCancelTarget(null);
      }
    } finally {
      setCancelBusy(false);
    }
  }

  function openReviewModal(b) {
    setReviewTarget(b);
    setReviewRating(b.review?.rating || 5);
    setReviewComment(b.review?.comment || '');
    setReviewError('');
  }

  async function submitReview(e) {
    e.preventDefault();
    if (!reviewTarget) return;
    setReviewBusy(true);
    setReviewError('');
    try {
      const isEdit = Boolean(reviewTarget.review);
      await api(`/customer/${reviewTarget._id}/review`, {
        method: isEdit ? 'PUT' : 'POST',
        body: JSON.stringify({ rating: reviewRating, comment: reviewComment }),
      });
      setMessage(isEdit ? 'Review updated.' : 'Review published.');
      setReviewTarget(null);
      await load();
    } catch (err) {
      setReviewError(err.message);
    } finally {
      setReviewBusy(false);
    }
  }

  async function payBooking(b) {
    setBusy(true);
    setMessage('');
    try {
      const order = await api('/payments/create-order', {
        method: 'POST',
        body: JSON.stringify({ bookingId: b._id }),
      });
      if (!window.Razorpay) {
        throw new Error(
          'Razorpay checkout failed to load. Please refresh and try again.'
        );
      }
      await new Promise((resolve, reject) => {
        let settled = false;
        const rzp = new window.Razorpay({
          key: order.keyId,
          amount: order.amount,
          currency: order.currency,
          name: 'Fieldwork',
          description: b.equipmentName || 'Equipment rental',
          order_id: order.orderId,
          prefill: {
            name: user?.name || '',
            email: user?.email || '',
            contact: user?.phone || '',
          },
          handler: async (response) => {
            try {
              await api('/payments/verify', {
                method: 'POST',
                body: JSON.stringify({
                  bookingId: b._id,
                  razorpay_order_id: response.razorpay_order_id,
                  razorpay_payment_id: response.razorpay_payment_id,
                  razorpay_signature: response.razorpay_signature,
                }),
              });
              settled = true;
              resolve();
            } catch (err) {
              settled = true;
              reject(err);
            }
          },
          modal: {
            ondismiss: () => {
              if (!settled) reject(new Error('Payment was cancelled.'));
            },
          },
        });
        rzp.on('payment.failed', (res) => {
          if (!settled) {
            settled = true;
            reject(new Error(res.error?.description || 'Payment failed.'));
          }
        });
        rzp.open();
      });
      setMessage('Payment verified and booking confirmed.');
      await load();
    } catch (err) {
      setMessage(err.message);
    } finally {
      setBusy(false);
    }
  }

  const filteredItems = useMemo(() => {
    if (!items) return [];
    if (statusFilter === 'all') return items;
    if (statusFilter === 'past') {
      return items.filter((b) => b.status === 'Completed' || b.status === 'Cancelled');
    }
    return items.filter((b) => b.status === statusFilter);
  }, [items, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedItems = filteredItems.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );

  const profileIncomplete = Boolean(user && (!user.phone || !user.address));

  return (
    <section>
      {items !== null && user ? (
        <div className="section-heading">
          <div>
            <p className="eyebrow">CUSTOMER ACCOUNT</p>
            <h1>My rentals</h1>
          </div>
          <div className="account-menu" ref={menuRef}>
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
              <span className="account-label">{user.name || user.email}</span>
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
                  onClick={openEditDetails}
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 20 20"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M13.8 3.2a2 2 0 0 1 2.8 2.8l-8.8 8.8-3.6.8.8-3.6 8.8-8.8Z"
                      fill="#efb944"
                      stroke="#203a32"
                      strokeWidth="1.2"
                      strokeLinejoin="round"
                    />
                  </svg>
                  Edit details
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="account-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    setMessage('');
                    setPwError('');
                    setPwForm({
                      currentPassword: '',
                      newPassword: '',
                      confirmPassword: '',
                    });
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
                    submit('logout', {});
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
                      d="M8 4H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3M13 14l4-4-4-4M17 10H8"
                      stroke="currentColor"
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
        </div>
      ) : (
        <h1>My rentals</h1>
      )}

      <Notice onDismiss={() => setMessage('')}>{message}</Notice>

      {items === null ? (
        <form
          className="login"
          key={mode}
          onSubmit={(e) => {
            e.preventDefault();
            const form = Object.fromEntries(new FormData(e.currentTarget));
            if (mode === 'register') {
              if (form.password !== form.confirmPassword) {
                setMessage('Passwords do not match.');
                return;
              }
              delete form.confirmPassword;
            }
            submit(mode, form);
          }}
        >
          <h2>{mode === 'login' ? 'Customer sign in' : 'Create customer account'}</h2>
          {mode === 'register' && (
            <label>
              Name
              <input name="name" required />
            </label>
          )}
          <label>
            Email
            <input name="email" type="email" required autoComplete="email" />
          </label>
          <label>
            Password
            <PasswordInput
              name="password"
              minLength={mode === 'register' ? 10 : 1}
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
            />
          </label>
          {mode === 'register' && (
            <label>
              Confirm password
              <PasswordInput
                name="confirmPassword"
                minLength={10}
                autoComplete="new-password"
              />
            </label>
          )}
          <button disabled={busy}>
            {mode === 'login' ? 'Sign in' : 'Create account'}
          </button>{' '}
          <button
            className="secondary"
            type="button"
            onClick={() => {
              setMode(mode === 'login' ? 'register' : 'login');
              setMessage('');
            }}
          >
            {mode === 'login' ? 'Create an account' : 'Back to sign in'}
          </button>
        </form>
      ) : (
        <>
          {profileIncomplete && (
            <div className="admin-filter-card profile-prompt">
              <div>
                <strong>Complete your profile</strong>
                <p className="muted" style={{ margin: '4px 0 0' }}>
                  Add your phone number and delivery address for faster checkout.
                </p>
              </div>
              <button type="button" className="secondary" onClick={openEditDetails}>
                Complete details
              </button>
            </div>
          )}

          {items.length > 0 && (
            <div className="rentals-toolbar">
              <PillGroup
                options={FILTER_OPTIONS}
                value={statusFilter}
                ariaLabel="Filter rentals by status"
                onChange={(next) => {
                  setStatusFilter(next);
                  setPage(1);
                }}
              />
              <Link className="btn-link primary-btn-link" to="/">
                Browse equipment
              </Link>
            </div>
          )}

          {!items.length && (
            <div className="admin-filter-card rentals-empty">
              <p style={{ margin: '0 0 12px' }}>
                Your bookings will appear here when you reserve equipment while signed in.
              </p>
              <Link className="btn-link" to="/">
                Browse equipment
              </Link>
            </div>
          )}

          {items.length > 0 && !filteredItems.length && (
            <p className="muted">No rentals match this filter.</p>
          )}

          {pagedItems.map((b) => {
            const deliveryAddress = b.delivery?.address || b.address;
            const imgSrc = b.equipmentImage
              ? equipmentImage({ slug: b.equipmentSlug, image: b.equipmentImage })
              : '';
            const todayStr = today();
            const canSelfCancel =
              b.status === 'Pending' ||
              (b.status === 'Confirmed' &&
                !b.delivery?.completedAt &&
                !b.delivery?.dueAt &&
                b.startDate > todayStr);
            const canRequestCancel =
              b.status === 'Confirmed' &&
              !b.delivery?.completedAt &&
              !canSelfCancel &&
              b.serviceRequest?.state !== 'Pending';
            const canWithdraw =
              b.status === 'Confirmed' && b.serviceRequest?.state === 'Pending';

            return (
              <article
                className="admin-filter-card rental-card rental-card-v1"
                key={b._id}
              >
                <div className="rental-thumb">
                  {imgSrc ? (
                    <img src={imgSrc} alt={b.equipmentName || ''} />
                  ) : (
                    <span className="rental-thumb-fallback" aria-hidden="true">
                      {(b.equipmentName || '?').charAt(0).toUpperCase()}
                    </span>
                  )}
                </div>

                <div className="rental-info">
                  <h2>
                    {b.equipment ? (
                      <Link to={`/equipment/${b.equipment}`}>{b.equipmentName}</Link>
                    ) : (
                      b.equipmentName
                    )}
                  </h2>
                  <p className="rental-meta">
                    {b.startDate} – {b.endDate} · {b.units ?? 1}{' '}
                    {(b.units ?? 1) === 1 ? 'unit' : 'units'}
                  </p>
                  {b.serviceRequest?.state && (
                    <p className="rental-meta rental-subnote">
                      Request: {b.serviceRequest.kind} ·{' '}
                      <span
                        className="rental-status"
                        data-status={b.serviceRequest.state}
                      >
                        {b.serviceRequest.state}
                      </span>
                    </p>
                  )}
                </div>

                <div className="rental-address-col">
                  <span className="rental-col-label">Delivery Address</span>
                  <p className="rental-address-text">{deliveryAddress || '—'}</p>
                </div>

                <div className="rental-right-col">
                  <div className="rental-price-status">
                    <strong className="rental-price">{money(b.totalCents)}</strong>
                    <span className="rental-status" data-status={b.status}>
                      {b.status}
                    </span>
                    <span
                      className="payment-badge"
                      data-payment={b.paymentStatus || 'unpaid'}
                    >
                      {b.paymentStatus || 'unpaid'}
                    </span>
                  </div>

                  <div className="rental-actions">
                    {canPayOnline(b) && (
                      <button type="button" disabled={busy} onClick={() => payBooking(b)}>
                        {b.status === 'Confirmed'
                          ? 'Pay extension balance'
                          : 'Pay now (24h window)'}{' '}
                        · {money(b.totalCents - (b.paidAmountCents || 0))}
                      </button>
                    )}
                    {b.status === 'Pending' && b.paymentStatus !== 'paid' && (
                      <>
                        <button
                          type="button"
                          className="secondary"
                          disabled={
                            busy || (b.editCount || 0) >= MAX_CUSTOMER_REQUEST_EDITS
                          }
                          onClick={() => openEditRequestModal(b)}
                        >
                          {(b.editCount || 0) >= MAX_CUSTOMER_REQUEST_EDITS
                            ? `Edit limit (${MAX_CUSTOMER_REQUEST_EDITS}/${MAX_CUSTOMER_REQUEST_EDITS})`
                            : `Edit request (${MAX_CUSTOMER_REQUEST_EDITS - (b.editCount || 0)} left)`}
                        </button>
                        <small className="muted">
                          Awaiting admin approval before payment
                        </small>
                      </>
                    )}
                    {canSelfCancel && (
                      <button
                        type="button"
                        className="secondary"
                        disabled={busy}
                        onClick={() => openCancelModal(b, true)}
                      >
                        Cancel booking
                      </button>
                    )}
                    {canRequestCancel && (
                      <button
                        type="button"
                        className="secondary"
                        disabled={busy}
                        onClick={() => openCancelModal(b, false)}
                      >
                        Request cancellation
                      </button>
                    )}
                    {canWithdraw && (
                      <button
                        type="button"
                        className="secondary"
                        disabled={busy}
                        onClick={() =>
                          submit(
                            `${b._id}/requests/withdraw`,
                            {},
                            'Pending request withdrawn.'
                          )
                        }
                      >
                        Withdraw request
                      </button>
                    )}
                    {b.status === 'Completed' && (
                      <button
                        type="button"
                        className="secondary"
                        disabled={busy}
                        onClick={() => openReviewModal(b)}
                      >
                        {b.review ? 'Edit review' : 'Leave a review'}
                      </button>
                    )}
                    {(b.status === 'Completed' || b.status === 'Cancelled') &&
                      b.equipment && (
                        <Link
                          className="secondary btn-link"
                          to={`/equipment/${b.equipment}`}
                        >
                          Rebook
                        </Link>
                      )}
                    <button type="button" onClick={() => setDetailTargetId(b._id)}>
                      View details
                    </button>
                  </div>
                </div>
              </article>
            );
          })}

          <Pager
            page={currentPage}
            total={filteredItems.length}
            size={PAGE_SIZE}
            onChange={setPage}
          />
        </>
      )}

      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        busy={editBusy}
        className="admin-form"
        title="Edit details"
      >
        <form onSubmit={saveProfile}>
          <label>
            Full name
            <input
              required
              minLength={2}
              maxLength={100}
              value={profileForm.name}
              onChange={(e) => setProfileForm((f) => ({ ...f, name: e.target.value }))}
            />
          </label>
          <label>
            Phone number
            <input
              required
              type="tel"
              pattern="[+0-9() .\-]{7,25}"
              maxLength={25}
              value={profileForm.phone}
              onChange={(e) => setProfileForm((f) => ({ ...f, phone: e.target.value }))}
            />
          </label>
          <label>
            Company <span className="muted">(optional)</span>
            <input
              maxLength={150}
              value={profileForm.company}
              onChange={(e) => setProfileForm((f) => ({ ...f, company: e.target.value }))}
            />
          </label>
          <label>
            Delivery address
            <AddressAutocomplete
              required
              value={profileForm.address}
              onChange={(address) => setProfileForm((f) => ({ ...f, address }))}
            />
          </label>
          <Notice>{editError}</Notice>
          <div className="admin-row-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => setEditOpen(false)}
              disabled={editBusy}
            >
              Cancel
            </button>
            <button disabled={editBusy}>{editBusy ? 'Saving…' : 'Save'}</button>
          </div>
        </form>
      </Modal>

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
            <PasswordInput
              autoComplete="current-password"
              minLength={1}
              value={pwForm.currentPassword}
              onChange={(e) =>
                setPwForm((f) => ({ ...f, currentPassword: e.target.value }))
              }
            />
          </label>
          <label>
            New password (at least 10 characters)
            <PasswordInput
              autoComplete="new-password"
              minLength={10}
              value={pwForm.newPassword}
              onChange={(e) => setPwForm((f) => ({ ...f, newPassword: e.target.value }))}
            />
          </label>
          <label>
            Confirm new password
            <PasswordInput
              autoComplete="new-password"
              minLength={10}
              value={pwForm.confirmPassword}
              onChange={(e) =>
                setPwForm((f) => ({ ...f, confirmPassword: e.target.value }))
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
            <button disabled={pwBusy}>{pwBusy ? 'Updating…' : 'Update password'}</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(editRequestTarget)}
        onClose={() => setEditRequestTarget(null)}
        busy={editRequestBusy}
        className="admin-form"
        title={`Edit request · ${editRequestTarget?.equipmentName || ''}`}
      >
        <form onSubmit={submitEditRequest}>
          <p className="muted" style={{ marginTop: 0 }}>
            You can update units and dates while your request is pending approval (
            {MAX_CUSTOMER_REQUEST_EDITS - (editRequestTarget?.editCount || 0)} of{' '}
            {MAX_CUSTOMER_REQUEST_EDITS} edits remaining).
          </p>
          <div className="admin-form-grid">
            <label>
              Start date
              <DatePicker
                value={editRequestForm.startDate}
                min={today()}
                max={bookedDates(today(), 366).at(-1)}
                ariaLabel="Start date"
                onChange={(val) =>
                  setEditRequestForm((f) => ({
                    ...f,
                    startDate: val,
                    endDate: f.endDate && f.endDate < val ? val : f.endDate,
                  }))
                }
              />
            </label>
            <label>
              End date
              <DatePicker
                value={editRequestForm.endDate}
                min={editRequestForm.startDate || today()}
                max={bookedDates(today(), 366).at(-1)}
                ariaLabel="End date"
                onChange={(val) => setEditRequestForm((f) => ({ ...f, endDate: val }))}
              />
            </label>
          </div>
          <label>
            Units (1–
            {Math.min(
              MAX_BOOKING_UNITS,
              editRequestTarget?.equipmentQuantity || MAX_BOOKING_UNITS
            )}
            )
            <input
              type="number"
              required
              min={1}
              max={Math.min(
                MAX_BOOKING_UNITS,
                editRequestTarget?.equipmentQuantity || MAX_BOOKING_UNITS
              )}
              value={editRequestForm.units}
              onChange={(e) =>
                setEditRequestForm((f) => ({ ...f, units: e.target.value }))
              }
            />
          </label>
          {(() => {
            try {
              const days = rentalDays(editRequestForm.startDate, editRequestForm.endDate);
              const est =
                days *
                (editRequestTarget?.dailyRateCents || 0) *
                Math.max(1, Number(editRequestForm.units || 1));
              return (
                <p className="muted" style={{ margin: '4px 0 0' }}>
                  Updated estimate: <strong>{money(est)}</strong> ({days} day
                  {days === 1 ? '' : 's'})
                </p>
              );
            } catch {
              return null;
            }
          })()}
          <Notice>{editRequestError}</Notice>
          <div className="admin-row-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => setEditRequestTarget(null)}
              disabled={editRequestBusy}
            >
              Cancel
            </button>
            <button disabled={editRequestBusy}>
              {editRequestBusy ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        busy={cancelBusy}
        className="admin-form"
        title={cancelTarget?.isDirect ? 'Cancel booking' : 'Request booking cancellation'}
      >
        <form onSubmit={confirmCancel}>
          <p className="muted" style={{ marginTop: 0 }}>
            {cancelTarget?.isDirect
              ? `This will immediately cancel ${cancelTarget?.booking?.equipmentName} (${cancelTarget?.booking?.startDate} – ${cancelTarget?.booking?.endDate}).`
              : `Delivery is already scheduled or starts today. Submitting this sends a cancellation request for ${cancelTarget?.booking?.equipmentName} to operations.`}
          </p>
          <label>
            Reason
            <Dropdown
              className="admin-modal-dropdown"
              value={cancelReason}
              ariaLabel="Cancellation reason"
              options={CANCEL_REASONS.map((r) => ({ value: r, label: r }))}
              onChange={setCancelReason}
            />
          </label>
          <label>
            Additional details <span className="muted">(optional)</span>
            <input
              maxLength={200}
              placeholder="Add any context for operations…"
              value={cancelNote}
              onChange={(e) => setCancelNote(e.target.value)}
            />
          </label>
          <Notice>{cancelError}</Notice>
          <div className="admin-row-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => setCancelTarget(null)}
              disabled={cancelBusy}
            >
              Keep booking
            </button>
            <button disabled={cancelBusy}>
              {cancelBusy
                ? 'Submitting…'
                : cancelTarget?.isDirect
                  ? 'Confirm cancellation'
                  : 'Send request'}
            </button>
          </div>
        </form>
      </Modal>

      {(() => {
        const b =
          detailTargetId && items
            ? items.find((item) => item._id === detailTargetId)
            : null;
        if (!b) return null;
        const deliveryAddress = b.delivery?.address || b.address;
        const imgSrc = b.equipmentImage
          ? equipmentImage({ slug: b.equipmentSlug, image: b.equipmentImage })
          : '';
        const hasBillingAdjustments =
          (b.discountCents ?? 0) > 0 || (b.extraFeeCents ?? 0) > 0 || b.billingNote;
        const reqKind = requestKinds[b._id] || 'extension';
        const selectedDate = requestDates[b._id] || '';
        let extensionPreview = null;
        if (reqKind === 'extension' && selectedDate && selectedDate > b.endDate) {
          try {
            const extraDays = rentalDays(b.endDate, selectedDate) - 1;
            if (extraDays > 0 && b.dailyRateCents) {
              extensionPreview = {
                extraDays,
                cost: extraDays * (b.units ?? 1) * b.dailyRateCents,
              };
            }
          } catch {
            extensionPreview = null;
          }
        }
        const todayStr = today();
        const nextAfterEnd = bookedDates(b.endDate, 2)[1];
        const minDate =
          reqKind === 'extension'
            ? nextAfterEnd > todayStr
              ? nextAfterEnd
              : todayStr
            : b.startDate > todayStr
              ? b.startDate
              : todayStr;
        const maxDate = reqKind === 'collection' ? b.endDate : undefined;

        const showReceipt =
          b.razorpayPaymentId ||
          b.razorpayRefundId ||
          b.paymentStatus === 'paid' ||
          b.paymentStatus === 'refunded' ||
          b.paymentStatus === 'refund_pending';

        const receiptBlock = showReceipt ? (
          <div className="printable-receipt">
            <div className="receipt-head">
              <div>
                <strong className="receipt-brand">FIELDWORK</strong>
                <div className="muted">Equipment Rental Receipt</div>
              </div>
              <div className="receipt-meta-right">
                <div>
                  <strong>Order ID:</strong> <code>{b._id}</code>
                </div>
                {b.paidAt && (
                  <div>
                    <strong>Date:</strong> {new Date(b.paidAt).toLocaleDateString()}
                  </div>
                )}
              </div>
            </div>

            <div className="receipt-outcome" data-payment={b.paymentStatus || 'unpaid'}>
              <strong>Order status:</strong> {orderOutcomeText(b)}
              {b.status === 'Cancelled' && b.cancellationReason
                ? ` (${b.cancellationReason})`
                : ''}
            </div>

            <div className="receipt-customer">
              <div>
                <strong>Customer:</strong> {user?.name || '—'}
                {user?.email ? ` (${user.email})` : ''}
              </div>
              {deliveryAddress && (
                <div>
                  <strong>Delivery address:</strong> {deliveryAddress}
                </div>
              )}
            </div>

            <table className="receipt-table">
              <thead>
                <tr>
                  <th>Equipment</th>
                  <th>Dates</th>
                  <th>Units</th>
                  <th>Rate / day</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{b.equipmentName || 'Equipment'}</td>
                  <td>
                    {b.startDate} – {b.endDate} ({rentalDays(b.startDate, b.endDate)}d)
                  </td>
                  <td>{b.units ?? 1}</td>
                  <td>{b.dailyRateCents ? money(b.dailyRateCents) : '—'}</td>
                  <td>{money(b.totalCents)}</td>
                </tr>
                {(b.discountCents ?? 0) > 0 && (
                  <tr>
                    <td colSpan={4}>Discount</td>
                    <td>−{money(b.discountCents)}</td>
                  </tr>
                )}
                {(b.extraFeeCents ?? 0) > 0 && (
                  <tr>
                    <td colSpan={4}>
                      Extra fee{b.billingNote ? ` (${b.billingNote})` : ''}
                    </td>
                    <td>+{money(b.extraFeeCents)}</td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr>
                  <th colSpan={4}>
                    {b.paymentStatus === 'refunded' ? 'Total Refunded' : 'Total Paid'}
                  </th>
                  <th>{money(b.totalCents)}</th>
                </tr>
              </tfoot>
            </table>

            <div className="receipt-ids">
              {b.razorpayPaymentId && (
                <p className="rental-meta">
                  <strong>Payment ID:</strong> <code>{b.razorpayPaymentId}</code>
                  {b.paidAt ? ` · Paid ${new Date(b.paidAt).toLocaleString()}` : ''}
                </p>
              )}
              {b.razorpayRefundId && (
                <p className="rental-meta">
                  <strong>Refund ID:</strong> <code>{b.razorpayRefundId}</code>
                  {b.refundedAt
                    ? ` · Refunded ${new Date(b.refundedAt).toLocaleString()}`
                    : ''}
                </p>
              )}
            </div>
          </div>
        ) : null;

        return (
          <Modal
            open
            onClose={() => setDetailTargetId(null)}
            className="admin-form rental-detail-modal"
            title={b.equipmentName || 'Rental details'}
          >
            <div className="rental-detail-head">
              <div className="rental-thumb">
                {imgSrc ? (
                  <img src={imgSrc} alt={b.equipmentName || ''} />
                ) : (
                  <span className="rental-thumb-fallback" aria-hidden="true">
                    {(b.equipmentName || '?').charAt(0).toUpperCase()}
                  </span>
                )}
              </div>
              <div>
                <div className="rental-detail-status-row">
                  <strong className="rental-price">{money(b.totalCents)}</strong>
                  <span className="rental-status" data-status={b.status}>
                    {b.status}
                  </span>
                  <span
                    className="payment-badge"
                    data-payment={b.paymentStatus || 'unpaid'}
                  >
                    {b.paymentStatus || 'unpaid'}
                  </span>
                </div>
                <p className="rental-meta">
                  {b.startDate} – {b.endDate} · {b.units ?? 1}{' '}
                  {(b.units ?? 1) === 1 ? 'unit' : 'units'}
                </p>
                {b.equipment && (
                  <Link
                    to={`/equipment/${b.equipment}`}
                    onClick={() => setDetailTargetId(null)}
                  >
                    View equipment page
                  </Link>
                )}
              </div>
            </div>

            {deliveryAddress && (
              <p className="rental-meta">
                <strong>Delivery address:</strong> {deliveryAddress}
              </p>
            )}

            {hasBillingAdjustments && (
              <p className="muted rental-meta">
                {(b.discountCents ?? 0) > 0 && `Discount: -${money(b.discountCents)} `}
                {(b.extraFeeCents ?? 0) > 0 && `Extra fee: +${money(b.extraFeeCents)} `}
                {b.billingNote ? `(${b.billingNote})` : ''}
              </p>
            )}

            {(b.delivery?.completedAt ||
              b.pickup?.completedAt ||
              b.delivery?.dueAt ||
              b.pickup?.dueAt) && (
              <p className="rental-meta">
                {b.pickup?.completedAt
                  ? 'Collected'
                  : b.delivery?.completedAt
                    ? 'Delivered'
                    : ''}
                {!b.delivery?.completedAt &&
                  b.delivery?.dueAt &&
                  `Delivery scheduled ${new Date(b.delivery.dueAt).toLocaleString()}`}
                {b.delivery?.completedAt &&
                  !b.pickup?.completedAt &&
                  b.pickup?.dueAt &&
                  ` · Collection scheduled ${new Date(b.pickup.dueAt).toLocaleString()}`}
              </p>
            )}

            {b.serviceRequest?.state && (
              <p className="rental-meta">
                Request: {b.serviceRequest.kind}
                {b.serviceRequest.kind !== 'cancellation' && b.serviceRequest.date
                  ? ` for ${b.serviceRequest.date}`
                  : ''}{' '}
                ·{' '}
                <span className="rental-status" data-status={b.serviceRequest.state}>
                  {b.serviceRequest.state}
                </span>
                {b.serviceRequest.reason ? ` · "${b.serviceRequest.reason}"` : ''}
              </p>
            )}

            {b.status === 'Cancelled' && b.cancellationReason && (
              <p className="muted rental-meta">Reason: {b.cancellationReason}</p>
            )}

            {showReceipt && (
              <div className="rental-receipt">
                {receiptBlock}
                {createPortal(
                  <div className="print-only-sheet">{receiptBlock}</div>,
                  document.body
                )}
                <button
                  type="button"
                  className="secondary"
                  style={{ marginTop: 10 }}
                  onClick={() => window.print()}
                >
                  Print receipt
                </button>
              </div>
            )}

            {b.status === 'Confirmed' && b.serviceRequest?.state !== 'Pending' && (
              <form
                className="rental-detail-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = Object.fromEntries(new FormData(e.currentTarget));
                  submit(
                    b._id + '/requests',
                    { ...form, kind: reqKind },
                    'Request sent to operations.'
                  );
                }}
              >
                <label>
                  Request
                  <Dropdown
                    className="admin-modal-dropdown"
                    value={reqKind}
                    ariaLabel="Request type"
                    options={[
                      { value: 'extension', label: 'Extend rental' },
                      { value: 'collection', label: 'Arrange collection' },
                    ]}
                    onChange={(val) => {
                      setRequestKinds((prev) => ({ ...prev, [b._id]: val }));
                      setRequestDates((prev) => ({ ...prev, [b._id]: '' }));
                    }}
                  />
                </label>
                <label>
                  Requested date
                  <DatePicker
                    name="date"
                    required
                    min={minDate}
                    max={maxDate}
                    value={selectedDate}
                    ariaLabel="Requested date"
                    onChange={(val) =>
                      setRequestDates((prev) => ({ ...prev, [b._id]: val }))
                    }
                  />
                </label>
                {extensionPreview && (
                  <p className="muted rental-meta">
                    Estimated extension: +{extensionPreview.extraDays}{' '}
                    {extensionPreview.extraDays === 1 ? 'day' : 'days'} (
                    {money(extensionPreview.cost)})
                  </p>
                )}
                <div className="admin-row-actions">
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setDetailTargetId(null)}
                  >
                    Close
                  </button>
                  <button disabled={busy}>Send request</button>
                </div>
              </form>
            )}

            {(b.status !== 'Confirmed' || b.serviceRequest?.state === 'Pending') && (
              <div className="admin-row-actions">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setDetailTargetId(null)}
                >
                  Close
                </button>
              </div>
            )}
          </Modal>
        );
      })()}

      <Modal
        open={Boolean(reviewTarget)}
        onClose={() => setReviewTarget(null)}
        busy={reviewBusy}
        className="admin-form"
        title={
          reviewTarget?.review
            ? `Edit review — ${reviewTarget.equipmentName}`
            : `Review — ${reviewTarget?.equipmentName || ''}`
        }
      >
        <form onSubmit={submitReview}>
          <div className="star-picker" role="group" aria-label="Rating">
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                className={star <= reviewRating ? 'star-btn is-active' : 'star-btn'}
                aria-label={`${star} star${star > 1 ? 's' : ''}`}
                onClick={() => setReviewRating(star)}
              >
                ★
              </button>
            ))}
            <span className="muted" style={{ marginLeft: 8 }}>
              {reviewRating} / 5
            </span>
          </div>
          <label>
            Review comment <span className="muted">(optional)</span>
            <textarea
              rows={3}
              maxLength={500}
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              placeholder="Share how the equipment performed on your job…"
            />
          </label>
          <Notice>{reviewError}</Notice>
          <div className="admin-row-actions">
            <button
              type="button"
              className="secondary"
              disabled={reviewBusy}
              onClick={() => setReviewTarget(null)}
            >
              Cancel
            </button>
            <button disabled={reviewBusy}>
              {reviewBusy
                ? 'Saving…'
                : reviewTarget?.review
                  ? 'Save edited review'
                  : 'Publish review'}
            </button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
