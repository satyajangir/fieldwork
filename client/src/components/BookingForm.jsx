import { useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import {
  bookedDates,
  rentalDays,
  money,
  MAX_BOOKING_UNITS,
} from '@fieldwork/shared/rental';
import { api } from '../services/api.js';
import { useCart } from '../context/CartContext.jsx';
import Notice from './Notice.jsx';
import DateRangeCalendar from './DateRangeCalendar.jsx';
import UnitSelector from './UnitSelector.jsx';
import BookingConfirmation from './BookingConfirmation.jsx';
import CustomerAuthPrompt from './CustomerAuthPrompt.jsx';

export default function BookingForm({ item, initialStart = '', initialEnd = '' }) {
  const site = useOutletContext();
  const [start, setStart] = useState(initialStart),
    [end, setEnd] = useState(initialEnd),
    [units, setUnits] = useState(1),
    [availability, setAvailability] = useState(null),
    [user, setUser] = useState(null),
    [sessionChecked, setSessionChecked] = useState(false),
    [detailMode, setDetailMode] = useState('saved'), // 'saved' | 'edit_saved' | 'other'
    [profileForm, setProfileForm] = useState({
      name: '',
      phone: '',
      company: '',
      address: '',
    }),
    [error, setError] = useState(''),
    [cartAdded, setCartAdded] = useState(false),
    [busy, setBusy] = useState(false),
    [result, setResult] = useState(null);
  const { addItem } = useCart();

  useEffect(() => {
    const controller = new AbortController();
    api(`/equipment/${item._id}/availability`, { signal: controller.signal })
      .then(setAvailability)
      .catch((e) => {
        if (e.name !== 'AbortError') setError(e.message);
      });
    return () => controller.abort();
  }, [item._id]);

  function handleAuthenticated(found) {
    setUser(found);
    setProfileForm({
      name: found.name || '',
      phone: found.phone || '',
      company: found.company || '',
      address: found.address || '',
    });
  }

  useEffect(() => {
    const controller = new AbortController();
    Promise.allSettled([
      api('/customer/session', { signal: controller.signal }),
      api('/admin/session', { signal: controller.signal }),
    ]).then(([custRes, adminRes]) => {
      const found =
        (custRes.status === 'fulfilled' && custRes.value?.user) ||
        (adminRes.status === 'fulfilled' && adminRes.value?.user) ||
        null;
      if (found) handleAuthenticated(found);
      setSessionChecked(true);
    });
    return () => controller.abort();
  }, []);

  const quantity = availability?.quantity ?? item.quantity ?? 1;
  const bookedCounts = availability?.bookedCounts || {};
  const bookedDays = availability?.bookedDays || [];
  const maintenanceDates = availability?.maintenanceDates || [];

  let days = 0,
    dateError = '',
    rangeRemaining = quantity;

  if (start && end) {
    try {
      days = rentalDays(start, end);
      const selectedDays = bookedDates(start, days);
      rangeRemaining = Math.min(
        ...selectedDays.map((d) => Math.max(0, quantity - (bookedCounts[d] || 0)))
      );
      if (rangeRemaining === 0) {
        dateError = 'One or more selected dates are out of stock.';
      }
    } catch (e) {
      dateError = e.message;
    }
  } else if (start) {
    const used = bookedCounts[start] || 0;
    rangeRemaining = Math.max(0, quantity - used);
  }

  const maxUnits = Math.min(MAX_BOOKING_UNITS, Math.max(0, rangeRemaining));
  const effectiveUnits = maxUnits > 0 ? Math.min(units, maxUnits) : 1;

  async function saveProfileDetails() {
    const endpoint = user?.kind === 'customer' ? '/customer/profile' : '/admin/profile';
    const res = await api(endpoint, {
      method: 'PATCH',
      body: JSON.stringify({
        name: profileForm.name.trim() || user.name,
        phone: profileForm.phone.trim(),
        company: profileForm.company.trim(),
        address: profileForm.address.trim(),
      }),
    });
    if (res?.user) {
      setUser(res.user);
      setProfileForm({
        name: res.user.name || '',
        phone: res.user.phone || '',
        company: res.user.company || '',
        address: res.user.address || '',
      });
    }
    return res?.user;
  }

  async function handleSaveDetailsClick() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await saveProfileDetails();
      setDetailMode('saved');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function submit(e) {
    e.preventDefault();
    if (busy || !days || rangeRemaining === 0) return;
    setBusy(true);
    setError('');
    const formValues = Object.fromEntries(new FormData(e.currentTarget));
    try {
      let bookingDetails;
      if (user && detailMode === 'saved') {
        let activeUser = user;
        if (!user.phone) {
          activeUser = (await saveProfileDetails()) || user;
        }
        bookingDetails = {
          name: activeUser.name,
          email: activeUser.email,
          phone: activeUser.phone || profileForm.phone.trim(),
          company: activeUser.company || profileForm.company.trim(),
        };
      } else if (user && detailMode === 'edit_saved') {
        const updated = (await saveProfileDetails()) || user;
        setDetailMode('saved');
        bookingDetails = {
          name: updated.name,
          email: updated.email,
          phone: updated.phone,
          company: updated.company || '',
        };
      } else {
        bookingDetails = {
          ...formValues,
        };
      }

      const booking = await api('/bookings', {
        method: 'POST',
        body: JSON.stringify({
          ...bookingDetails,
          address: site.address,
          placeId: site.placeId,
          lat: site.lat,
          lng: site.lng,
          startDate: start,
          endDate: end,
          units: effectiveUnits,
          equipmentId: item._id,
        }),
      });

      setResult({
        ...booking,
        paymentStatus: 'unpaid',
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const hasSavedPhone = Boolean(user?.phone);

  return (
    <aside className="booking">
      <p className="eyebrow">LET’S GET YOU EQUIPPED</p>
      <h2>
        {money(item.dailyRateCents)} <small>/ day</small>
      </h2>
      {result ? (
        <BookingConfirmation result={result} />
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          <div className="selected-dates-bar">
            <div>
              <small>Selected dates</small>
              <strong>
                {start && end
                  ? `${start} → ${end}`
                  : start
                    ? `${start} → pick end date`
                    : 'Click calendar to pick dates'}
              </strong>
            </div>
            {(start || end) && (
              <button
                type="button"
                className="secondary calendar-clear"
                onClick={() => {
                  setStart('');
                  setEnd('');
                }}
              >
                Clear
              </button>
            )}
          </div>

          <DateRangeCalendar
            startDate={start}
            endDate={end}
            quantity={quantity}
            bookedDays={bookedDays}
            bookedCounts={bookedCounts}
            maintenanceDates={maintenanceDates}
            onChange={({ startDate, endDate }) => {
              setStart(startDate);
              setEnd(endDate);
            }}
          />

          <p className="muted">
            {days > 0
              ? `${rangeRemaining} of ${quantity} unit${quantity === 1 ? '' : 's'} available for selected dates.`
              : 'Both dates included. Maximum 90 days. Dates use UTC.'}
          </p>
          <Notice>{dateError}</Notice>

          <UnitSelector value={effectiveUnits} maxUnits={maxUnits} onChange={setUnits} />

          <div className="estimate">
            <span>
              {days
                ? `${days} days × ${effectiveUnits} unit${effectiveUnits === 1 ? '' : 's'} × ${money(item.dailyRateCents)}`
                : 'Estimated rental total'}
            </span>
            <strong>{money(days * effectiveUnits * item.dailyRateCents)}</strong>
          </div>

          {!sessionChecked ? (
            <p className="muted">Checking account session…</p>
          ) : user ? (
            <form onSubmit={submit} style={{ display: 'grid', gap: 12 }}>
              <p>Delivery address · {site.address}</p>
              <div className="booking-user-section">
                <div className="booking-account-card">
                  <div className="booking-account-header">
                    <div>
                      <small className="muted">Booking as</small>
                      <strong>{user.name}</strong>
                      <div className="muted" style={{ fontSize: '0.85rem' }}>
                        {user.email}
                        {hasSavedPhone && detailMode === 'saved' && (
                          <>
                            {' · '}
                            {user.phone}
                            {user.company ? ` · ${user.company}` : ''}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="booking-account-options">
                    {detailMode !== 'saved' ? (
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => setDetailMode('saved')}
                      >
                        Use saved details
                      </button>
                    ) : (
                      <>
                        {hasSavedPhone && (
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => {
                              setProfileForm({
                                name: user.name || '',
                                phone: user.phone || '',
                                company: user.company || '',
                                address: user.address || '',
                              });
                              setDetailMode('edit_saved');
                            }}
                          >
                            Edit my details
                          </button>
                        )}
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => setDetailMode('other')}
                        >
                          Book for someone else
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {detailMode === 'saved' && !hasSavedPhone && (
                  <>
                    <label>
                      Phone number
                      <input
                        required
                        name="phone"
                        type="tel"
                        autoComplete="tel"
                        pattern="[+0-9() .\-]{7,25}"
                        maxLength={25}
                        value={profileForm.phone}
                        onChange={(e) =>
                          setProfileForm((f) => ({ ...f, phone: e.target.value }))
                        }
                      />
                    </label>
                    <label>
                      Company <span className="muted">(optional)</span>
                      <input
                        name="company"
                        autoComplete="organization"
                        maxLength={150}
                        value={profileForm.company}
                        onChange={(e) =>
                          setProfileForm((f) => ({ ...f, company: e.target.value }))
                        }
                      />
                    </label>
                    <small className="muted">
                      Saved to your profile automatically for future bookings.
                    </small>
                  </>
                )}

                {detailMode === 'edit_saved' && (
                  <>
                    <label>
                      Full name
                      <input
                        required
                        minLength={2}
                        maxLength={100}
                        value={profileForm.name}
                        onChange={(e) =>
                          setProfileForm((f) => ({ ...f, name: e.target.value }))
                        }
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
                        onChange={(e) =>
                          setProfileForm((f) => ({ ...f, phone: e.target.value }))
                        }
                      />
                    </label>
                    <label>
                      Company <span className="muted">(optional)</span>
                      <input
                        maxLength={150}
                        value={profileForm.company}
                        onChange={(e) =>
                          setProfileForm((f) => ({ ...f, company: e.target.value }))
                        }
                      />
                    </label>
                    <div className="admin-row-actions">
                      <button
                        type="button"
                        className="secondary"
                        disabled={busy}
                        onClick={() => setDetailMode('saved')}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleSaveDetailsClick}
                      >
                        {busy ? 'Saving…' : 'Save details'}
                      </button>
                    </div>
                  </>
                )}

                {detailMode === 'other' && (
                  <>
                    <label>
                      Full name
                      <input required name="name" autoComplete="name" maxLength={100} />
                    </label>
                    <label>
                      Email
                      <input
                        required
                        name="email"
                        type="email"
                        autoComplete="email"
                        maxLength={254}
                      />
                    </label>
                    <label>
                      Phone number
                      <input
                        required
                        name="phone"
                        type="tel"
                        autoComplete="tel"
                        pattern="[+0-9() .\-]{7,25}"
                        maxLength={25}
                      />
                    </label>
                    <label>
                      Company <span className="muted">(optional)</span>
                      <input name="company" autoComplete="organization" maxLength={150} />
                    </label>
                  </>
                )}
              </div>

              <Notice>{error}</Notice>
              {cartAdded && (
                <p className="muted">
                  Added to cart. <Link to="/cart">View cart</Link>
                </p>
              )}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="secondary"
                  disabled={busy || !days || rangeRemaining === 0}
                  onClick={() => {
                    setError('');
                    addItem({
                      equipmentId: item._id,
                      name: item.name,
                      image: item.image || '',
                      dailyRateCents: item.dailyRateCents,
                      startDate: start,
                      endDate: end,
                      units: effectiveUnits,
                      totalDays: days,
                      totalCents: days * item.dailyRateCents * effectiveUnits,
                    });
                    setCartAdded(true);
                  }}
                >
                  Add to cart
                </button>
                <button
                  className="full"
                  style={{ flex: 1 }}
                  disabled={busy || !days || rangeRemaining === 0}
                >
                  {busy ? 'Submitting…' : 'Submit rental request'}
                </button>
              </div>
              <small>
                Requests are reviewed by our team (up to 5 customers per item). Once
                approved, complete Razorpay payment in My Rentals within 24 hours.
              </small>
            </form>
          ) : (
            <div style={{ display: 'grid', gap: 12 }}>
              {cartAdded && (
                <p className="muted">
                  Added to cart. <Link to="/cart">View cart</Link>
                </p>
              )}
              <button
                type="button"
                className="secondary"
                disabled={!days || rangeRemaining === 0}
                onClick={() => {
                  setError('');
                  addItem({
                    equipmentId: item._id,
                    name: item.name,
                    image: item.image || '',
                    dailyRateCents: item.dailyRateCents,
                    startDate: start,
                    endDate: end,
                    units: effectiveUnits,
                    totalDays: days,
                    totalCents: days * item.dailyRateCents * effectiveUnits,
                  });
                  setCartAdded(true);
                }}
              >
                Add to cart
              </button>
              <CustomerAuthPrompt onAuthenticated={handleAuthenticated} />
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
