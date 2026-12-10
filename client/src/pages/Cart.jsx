import { useEffect, useMemo, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { bookedDates, money } from '@fieldwork/shared/rental';
import { api } from '../services/api.js';
import { useCart } from '../context/CartContext.jsx';
import CustomerAuthPrompt from '../components/CustomerAuthPrompt.jsx';
import Notice from '../components/Notice.jsx';

export default function Cart() {
  const site = useOutletContext();
  const { items, subtotalCents, updateUnits, removeItem, clearCart } = useCart();
  const [user, setUser] = useState(null);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [formState, setFormState] = useState({
    name: '',
    email: '',
    phone: '',
    company: '',
    address: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmedOrder, setConfirmedOrder] = useState(null);
  const [availabilityMap, setAvailabilityMap] = useState({});

  useEffect(() => {
    const uniqueIds = Array.from(new Set(items.map((i) => i.equipmentId)));
    if (!uniqueIds.length) {
      setAvailabilityMap({});
      return;
    }
    const controller = new AbortController();
    Promise.allSettled(
      uniqueIds.map((eqId) =>
        api(`/equipment/${eqId}/availability`, { signal: controller.signal }).then(
          (d) => [eqId, d]
        )
      )
    ).then((results) => {
      const next = {};
      for (const r of results) {
        if (r.status === 'fulfilled') next[r.value[0]] = r.value[1];
      }
      setAvailabilityMap(next);
    });
    return () => controller.abort();
  }, [items]);

  const itemConflicts = useMemo(() => {
    const conflicts = {};
    for (const item of items) {
      const avail = availabilityMap[item.equipmentId];
      if (!avail) continue;
      const days = bookedDates(item.startDate, item.totalDays);
      const maintSet = new Set(avail.maintenanceDates || []);
      if (days.some((d) => maintSet.has(d))) {
        conflicts[item.cartItemId] = 'Scheduled maintenance overlaps selected dates.';
        continue;
      }
      const remaining = Math.min(
        ...days.map((d) =>
          Math.max(0, (avail.quantity ?? 1) - (avail.bookedCounts?.[d] || 0))
        )
      );
      if (remaining === 0) {
        conflicts[item.cartItemId] = 'No units available for these dates.';
      } else if (item.units > remaining) {
        conflicts[item.cartItemId] =
          `Only ${remaining} unit${remaining === 1 ? '' : 's'} available.`;
      }
    }
    return conflicts;
  }, [items, availabilityMap]);

  const hasConflicts = Object.keys(itemConflicts).length > 0;

  function handleAuthenticated(found) {
    setUser(found);
    setFormState({
      name: found.name || '',
      email: found.email || '',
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

  async function handleCheckout(e) {
    e.preventDefault();
    if (!items.length) return;
    setError('');
    setBusy(true);
    try {
      const customerPayload = {
        name: formState.name.trim(),
        email: formState.email.trim(),
        phone: formState.phone.trim(),
        company: formState.company.trim(),
        address: site.address,
        placeId: site.placeId,
        lat: site.lat,
        lng: site.lng,
      };

      const batch = await api('/bookings/batch', {
        method: 'POST',
        body: JSON.stringify({
          ...customerPayload,
          items: items.map((i) => ({
            equipmentId: i.equipmentId,
            startDate: i.startDate,
            endDate: i.endDate,
            units: i.units,
          })),
        }),
      });

      clearCart();
      setConfirmedOrder({
        bookings: batch.bookings,
        totalCents: batch.totalCents,
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (confirmedOrder) {
    return (
      <section className="cart-page">
        <h1>Requests submitted</h1>
        <p className="muted">
          Your rental requests are pending admin approval. Once each item is approved, you
          can pay for it in <strong>My rentals</strong> within 24 hours. Total estimated:{' '}
          <strong>{money(confirmedOrder.totalCents)}</strong>.
        </p>
        <ul>
          {confirmedOrder.bookings.map((b) => (
            <li key={b.id}>
              <strong>{b.equipmentName}</strong> · {b.startDate} → {b.endDate} · {b.units}{' '}
              unit{b.units > 1 ? 's' : ''} ({money(b.totalCents)})
            </li>
          ))}
        </ul>
        <p style={{ marginTop: 16 }}>
          <Link to="/my-rentals">View my rentals</Link> ·{' '}
          <Link to="/">Browse more equipment</Link>
        </p>
      </section>
    );
  }

  return (
    <section className="cart-page">
      <h1>Your cart</h1>
      {items.length === 0 ? (
        <div>
          <p className="muted">Your equipment cart is empty.</p>
          <Link to="/">Browse equipment</Link>
        </div>
      ) : (
        <div className="cart-layout">
          <div className="cart-items">
            {items.map((item) => (
              <article key={item.cartItemId} className="cart-item">
                <div>
                  <strong>{item.name}</strong>
                  <p className="muted">
                    {item.startDate} → {item.endDate} ({item.totalDays} day
                    {item.totalDays > 1 ? 's' : ''}) · {item.units} unit
                    {item.units > 1 ? 's' : ''}
                  </p>
                  {itemConflicts[item.cartItemId] && (
                    <p className="cart-conflict">{itemConflicts[item.cartItemId]}</p>
                  )}
                </div>
                <div className="cart-item-actions">
                  <div
                    className="cart-unit-stepper"
                    aria-label={`Units for ${item.name}`}
                  >
                    <button
                      type="button"
                      className="secondary"
                      disabled={item.units <= 1}
                      aria-label="Decrease units"
                      onClick={() => updateUnits(item.cartItemId, item.units - 1)}
                    >
                      −
                    </button>
                    <span>{item.units}</span>
                    <button
                      type="button"
                      className="secondary"
                      disabled={item.units >= 3}
                      aria-label="Increase units"
                      onClick={() => updateUnits(item.cartItemId, item.units + 1)}
                    >
                      +
                    </button>
                  </div>
                  <strong>{money(item.totalCents)}</strong>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => removeItem(item.cartItemId)}
                  >
                    Remove
                  </button>
                </div>
              </article>
            ))}
            <div className="cart-summary">
              <span>Total</span>
              <strong>{money(subtotalCents)}</strong>
            </div>
          </div>

          {!sessionChecked ? (
            <div className="booking">
              <h2>Checkout details</h2>
              <p className="muted">Checking account session…</p>
            </div>
          ) : !user ? (
            <div className="booking">
              <h2>Checkout details</h2>
              <CustomerAuthPrompt onAuthenticated={handleAuthenticated} />
            </div>
          ) : (
            <form className="booking" onSubmit={handleCheckout}>
              <h2>Checkout details</h2>
              <p className="muted">
                Pre-filled from your account — you can edit any field below.
              </p>
              <label>
                Full name
                <input
                  required
                  name="name"
                  maxLength={100}
                  value={formState.name}
                  onChange={(e) => setFormState((f) => ({ ...f, name: e.target.value }))}
                />
              </label>
              <label>
                Email
                <input
                  required
                  name="email"
                  type="email"
                  maxLength={254}
                  value={formState.email}
                  onChange={(e) => setFormState((f) => ({ ...f, email: e.target.value }))}
                />
              </label>
              <label>
                Phone number
                <input
                  required
                  name="phone"
                  type="tel"
                  pattern="[+0-9() .\-]{7,25}"
                  maxLength={25}
                  value={formState.phone}
                  onChange={(e) => setFormState((f) => ({ ...f, phone: e.target.value }))}
                />
              </label>
              <label>
                Company <span className="muted">(optional)</span>
                <input
                  name="company"
                  maxLength={150}
                  value={formState.company}
                  onChange={(e) =>
                    setFormState((f) => ({ ...f, company: e.target.value }))
                  }
                />
              </label>
              <p>Delivery address · {site.address}</p>
              <Notice>{error}</Notice>
              <button className="full" disabled={busy || hasConflicts}>
                {busy ? 'Submitting…' : `Submit request (${money(subtotalCents)})`}
              </button>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
