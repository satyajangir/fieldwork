import { useState } from 'react';
import { api } from '../services/api.js';
import Notice from './Notice.jsx';

export default function AdminLogin({ onSuccess, initialError = '' }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError);

  async function login(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await api('/admin/login', {
        method: 'POST',
        body: JSON.stringify(Object.fromEntries(new FormData(e.currentTarget))),
      });
      onSuccess(res.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="login">
      <p className="eyebrow">FIELDWORK OPERATIONS</p>
      <h1>Staff sign in</h1>
      <p>Manage reservations and keep jobs moving.</p>
      <form onSubmit={login}>
        <label>
          Email
          <input required name="email" type="email" autoComplete="username" />
        </label>
        <label>
          Password
          <input
            required
            name="password"
            type="password"
            autoComplete="current-password"
            maxLength={72}
          />
        </label>
        <Notice>{error}</Notice>
        <button disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </section>
  );
}
