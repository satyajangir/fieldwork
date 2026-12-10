import { useCallback, useEffect, useState } from 'react';
import { api } from '../services/api.js';
import DataTable from './DataTable.jsx';
import Dropdown from './Dropdown.jsx';
import Modal from './Modal.jsx';
import Notice from './Notice.jsx';
import PillGroup from './PillGroup.jsx';
import SearchInput from './SearchInput.jsx';

const LANGUAGE_LABELS = {
  en: 'English',
  hi: 'Hindi',
  hinglish: 'Hinglish',
  other: 'Other',
};

export default function AdminReviews({ onUnauthorized, canWrite = false }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [rating, setRating] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sort, setSort] = useState('newest');
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  const [wordsOpen, setWordsOpen] = useState(false);
  const [words, setWords] = useState([]);
  const [wordsError, setWordsError] = useState('');
  const [newWord, setNewWord] = useState('');
  const [newLang, setNewLang] = useState('hinglish');
  const [wordBusy, setWordBusy] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ page, limit: 10 });
    if (status) params.set('status', status);
    if (rating) params.set('rating', rating);
    if (debouncedSearch) params.set('q', debouncedSearch);
    if (sort && sort !== 'newest') params.set('sort', sort);

    api(`/admin/reviews?${params}`, { signal: controller.signal })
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
  }, [page, status, rating, debouncedSearch, sort, reloadTick, onUnauthorized]);

  const loadBlockedWords = useCallback(() => {
    setWordsError('');
    api('/admin/blocked-words')
      .then((res) => setWords(res.items || []))
      .catch((e) => {
        setWordsError(e.message);
        if (e.status === 401) onUnauthorized();
      });
  }, [onUnauthorized]);

  useEffect(() => {
    if (wordsOpen) loadBlockedWords();
  }, [wordsOpen, loadBlockedWords]);

  async function toggleStatus(review) {
    const nextStatus = review.status === 'hidden' ? 'published' : 'hidden';
    setBusyId(review._id);
    setError('');
    try {
      await api(`/admin/reviews/${review._id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setReloadTick((t) => t + 1);
    } catch (e) {
      setError(e.message);
      if (e.status === 401) onUnauthorized();
    } finally {
      setBusyId('');
    }
  }

  async function removeReview(review) {
    if (!window.confirm(`Delete ${review.rating}★ review by ${review.authorName}?`)) {
      return;
    }
    setBusyId(review._id);
    setError('');
    try {
      await api(`/admin/reviews/${review._id}`, { method: 'DELETE' });
      setReloadTick((t) => t + 1);
    } catch (e) {
      setError(e.message);
      if (e.status === 401) onUnauthorized();
    } finally {
      setBusyId('');
    }
  }

  async function handleAddWord(e) {
    e.preventDefault();
    if (!newWord.trim()) return;
    setWordBusy(true);
    setWordsError('');
    try {
      await api('/admin/blocked-words', {
        method: 'POST',
        body: JSON.stringify({ word: newWord.trim(), language: newLang }),
      });
      setNewWord('');
      loadBlockedWords();
    } catch (err) {
      setWordsError(err.message);
      if (err.status === 401) onUnauthorized();
    } finally {
      setWordBusy(false);
    }
  }

  async function handleDeleteWord(id) {
    setWordsError('');
    try {
      await api(`/admin/blocked-words/${id}`, { method: 'DELETE' });
      loadBlockedWords();
    } catch (err) {
      setWordsError(err.message);
      if (err.status === 401) onUnauthorized();
    }
  }

  const columns = [
    {
      label: 'Equipment',
      render: (r) => r.equipment?.name || '—',
    },
    {
      label: 'Customer',
      render: (r) => r.authorName,
    },
    {
      label: 'Rating',
      render: (r) => (
        <span aria-label={`${r.rating} out of 5 stars`}>{'★'.repeat(r.rating)}</span>
      ),
    },
    {
      label: 'Comment',
      render: (r) => (
        <div>
          <span>{r.comment || <span className="muted">No comment</span>}</span>
          {r.editedAt && <small className="muted"> (edited)</small>}
        </div>
      ),
    },
    {
      label: 'Status',
      render: (r) => (
        <span className={`badge ${r.status === 'hidden' ? 'cancelled' : 'completed'}`}>
          {r.status === 'hidden' ? 'Hidden' : 'Published'}
        </span>
      ),
    },
    {
      label: 'Date',
      render: (r) => new Date(r.createdAt).toLocaleDateString(),
    },
    ...(canWrite
      ? [
          {
            label: 'Actions',
            render: (r) => (
              <div className="admin-row-actions">
                <button
                  type="button"
                  className="secondary"
                  disabled={busyId === r._id}
                  onClick={() => toggleStatus(r)}
                >
                  {r.status === 'hidden' ? 'Publish' : 'Hide'}
                </button>
                <button
                  type="button"
                  className="danger"
                  disabled={busyId === r._id}
                  onClick={() => removeReview(r)}
                >
                  Delete
                </button>
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="admin-panel">
      <div className="admin-toolbar">
        <PillGroup
          ariaLabel="Filter reviews by status"
          value={status}
          options={[
            { value: '', label: 'All' },
            { value: 'published', label: 'Published' },
            { value: 'hidden', label: 'Hidden' },
          ]}
          onChange={(v) => {
            setPage(1);
            setStatus(v);
          }}
        />
        <Dropdown
          value={rating}
          ariaLabel="Filter by star rating"
          options={[
            { value: '', label: 'All ratings' },
            { value: '5', label: '5 ★' },
            { value: '4', label: '4 ★' },
            { value: '3', label: '3 ★' },
            { value: '2', label: '2 ★' },
            { value: '1', label: '1 ★' },
          ]}
          onChange={(v) => {
            setPage(1);
            setRating(v);
          }}
        />
        <SearchInput
          value={search}
          placeholder="Search customer or comment…"
          onChange={(v) => {
            setPage(1);
            setSearch(v);
          }}
        />
        <Dropdown
          value={sort}
          ariaLabel="Sort reviews"
          options={[
            { value: 'newest', label: 'Newest first' },
            { value: 'oldest', label: 'Oldest first' },
          ]}
          onChange={(v) => {
            setPage(1);
            setSort(v);
          }}
        />
        <button type="button" className="secondary" onClick={() => setWordsOpen(true)}>
          Restricted words
        </button>
      </div>

      <Notice>{error}</Notice>

      <DataTable
        data={data}
        loading={loading}
        loadingMessage="Loading reviews…"
        emptyMessage="No customer reviews match these filters."
        columns={columns}
        page={page}
        pageSize={10}
        onPageChange={setPage}
      />

      <Modal
        open={wordsOpen}
        onClose={() => setWordsOpen(false)}
        title="Custom restricted words"
        className="admin-form"
      >
        <p className="muted">
          Built-in English (Obscenity) and Hindi/Hinglish filters are always active. Add
          extra words below to block them in customer reviews.
        </p>

        {canWrite && (
          <form onSubmit={handleAddWord} className="blocked-word-form">
            <input
              type="text"
              required
              maxLength={80}
              placeholder="Word or phrase (English / हिंदी / Hinglish)"
              value={newWord}
              onChange={(e) => setNewWord(e.target.value)}
            />
            <Dropdown
              value={newLang}
              ariaLabel="Word language"
              options={[
                { value: 'en', label: 'English' },
                { value: 'hi', label: 'Hindi' },
                { value: 'hinglish', label: 'Hinglish' },
                { value: 'other', label: 'Other' },
              ]}
              onChange={setNewLang}
            />
            <button disabled={wordBusy}>{wordBusy ? 'Adding…' : 'Add'}</button>
          </form>
        )}

        <Notice>{wordsError}</Notice>

        {words.length === 0 ? (
          <p className="muted">No custom restricted words added yet.</p>
        ) : (
          <ul className="blocked-word-list">
            {words.map((w) => (
              <li key={w._id} className="blocked-word-item">
                <span>
                  <strong>{w.word}</strong>{' '}
                  <small className="muted">
                    ({LANGUAGE_LABELS[w.language] || w.language})
                  </small>
                </span>
                {canWrite && (
                  <button
                    type="button"
                    className="danger"
                    onClick={() => handleDeleteWord(w._id)}
                  >
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </div>
  );
}
