import { useState } from 'react';
import { api } from '../services/api';
import Notice from './Notice';

export default function CustomerAuthPrompt({
  onAuthenticated,
  title = 'Create an account to order',
  subtitle = 'Sign up or sign in to place your rental order and track payments.',
}) {
  const [mode, setMode] = useState('register');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const normalizedEmail = email.trim();
      if (mode === 'register') {
        await api('/customer/register', {
          method: 'POST',
          body: JSON.stringify({
            name: name.trim(),
            email: normalizedEmail,
            password,
          }),
        });
      }
      await api('/customer/login', {
        method: 'POST',
        body: JSON.stringify({
          email: normalizedEmail,
          password,
        }),
      });
      const session = await api('/customer/session');
      if (session?.user) {
        onAuthenticated(session.user);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="booking-account-card" style={{ display: 'grid', gap: 12 }}>
      <div>
        <strong>{title}</strong>
        <p className="muted" style={{ margin: '4px 0 0', fontSize: '0.9rem' }}>
          {subtitle}
        </p>
      </div>

      <div style={{ display: 'flex', gap: 8 }}>
        <button
          type="button"
          className={mode === 'register' ? 'full' : 'secondary'}
          style={{ flex: 1 }}
          disabled={busy}
          onClick={() => {
            setMode('register');
            setError('');
          }}
        >
          Create account
        </button>
        <button
          type="button"
          className={mode === 'login' ? 'full' : 'secondary'}
          style={{ flex: 1 }}
          disabled={busy}
          onClick={() => {
            setMode('login');
            setError('');
          }}
        >
          Sign in
        </button>
      </div>

      <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 10 }}>
        {mode === 'register' && (
          <label>
            Full name
            <input
              required
              name="name"
              autoComplete="name"
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
        )}
        <label>
          Email
          <input
            required
            name="email"
            type="email"
            autoComplete="email"
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label>
          Password
          <input
            required
            name="password"
            type="password"
            autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
            minLength={mode === 'register' ? 10 : 1}
            maxLength={72}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {mode === 'register' && (
            <small className="muted">At least 10 characters.</small>
          )}
        </label>
        <Notice>{error}</Notice>
        <button className="full" disabled={busy}>
          {busy
            ? mode === 'register'
              ? 'Creating account…'
              : 'Signing in…'
            : mode === 'register'
              ? 'Create account & continue'
              : 'Sign in & continue'}
        </button>
      </form>
    </div>
  );
}
