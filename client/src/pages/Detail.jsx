import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../services/api.js';
import Notice from '../components/Notice.jsx';
import BookingForm from '../components/BookingForm.jsx';
import AvailabilityBadge from '../components/AvailabilityBadge.jsx';
import PillGroup from '../components/PillGroup.jsx';
import { equipmentImage } from '../utils/equipmentImage.js';

export default function Detail() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const initialStart = searchParams.get('startDate') || '';
  const initialEnd = searchParams.get('endDate') || '';
  const [item, setItem] = useState(null),
    [reviews, setReviews] = useState({ averageRating: 0, totalReviews: 0, items: [] }),
    [starFilter, setStarFilter] = useState(''),
    [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setItem(null);
    setReviews({ averageRating: 0, totalReviews: 0, items: [] });
    setStarFilter('');
    setError('');
    api(`/equipment/${id}`, { signal: controller.signal })
      .then(setItem)
      .catch((e) => {
        if (e.name !== 'AbortError') setError(e.message);
      });
    api(`/equipment/${id}/reviews`, { signal: controller.signal })
      .then(setReviews)
      .catch(() => {});
    return () => controller.abort();
  }, [id]);
  return (
    <section>
      <Link className="back" to="/">
        Back to equipment
      </Link>
      <Notice>{error}</Notice>
      {!item && !error && <p>Loading equipment…</p>}
      {item && (
        <div className="detail">
          <div>
            <img
              className="detail-image"
              src={equipmentImage(item)}
              alt={`Illustration of ${item.name}`}
            />
            <p className="eyebrow">{item.category}</p>
            <h1>{item.name}</h1>
            {reviews.totalReviews > 0 && (
              <p className="rating-pill">
                ★ {Number(reviews.averageRating).toFixed(1)} ·{' '}
                <span className="muted">
                  {reviews.totalReviews} review{reviews.totalReviews === 1 ? '' : 's'}
                </span>
              </p>
            )}
            <p>
              <AvailabilityBadge item={item} />
            </p>
            <p>{item.description}</p>
            <h2>Technical specifications</h2>
            <dl>
              {Object.entries(item.specs || {}).map(([key, value]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            <div className="safety">
              <h3>Work safely</h3>
              <p>{item.safety}</p>
              <small>
                Demo specifications. Verify the actual machine and operator manual before
                use.
              </small>
            </div>
            <div className="reviews-section">
              <h2>Customer reviews</h2>
              {reviews.items.length === 0 ? (
                <p className="muted">
                  No reviews yet. Completed rentals can leave a review.
                </p>
              ) : (
                <>
                  <PillGroup
                    className="pills"
                    ariaLabel="Filter reviews by rating"
                    value={starFilter}
                    options={[
                      { value: '', label: `All (${reviews.items.length})` },
                      ...[5, 4, 3, 2, 1].map((s) => ({
                        value: String(s),
                        label: `${s} ★ (${reviews.items.filter((r) => r.rating === s).length})`,
                      })),
                    ]}
                    onChange={setStarFilter}
                  />
                  {(() => {
                    const filtered = starFilter
                      ? reviews.items.filter((r) => r.rating === Number(starFilter))
                      : reviews.items;
                    if (!filtered.length) {
                      return (
                        <p className="muted" style={{ marginTop: 12 }}>
                          No {starFilter}-star reviews yet.
                        </p>
                      );
                    }
                    return (
                      <ul className="reviews-list">
                        {filtered.map((r) => (
                          <li key={r._id} className="review-card">
                            <div className="review-card-head">
                              <strong>{r.authorName}</strong>
                              <span
                                className="review-stars"
                                aria-label={`${r.rating} out of 5 stars`}
                              >
                                {'★'.repeat(r.rating)}
                                {'☆'.repeat(5 - r.rating)}
                              </span>
                            </div>
                            {r.comment && <p className="review-comment">{r.comment}</p>}
                            <small className="muted">
                              {new Date(r.createdAt).toLocaleDateString()}
                              {r.editedAt && (
                                <span className="review-edited">
                                  {' '}
                                  · Edited {new Date(r.editedAt).toLocaleDateString()}
                                </span>
                              )}
                            </small>
                          </li>
                        ))}
                      </ul>
                    );
                  })()}
                </>
              )}
            </div>
          </div>
          <BookingForm
            key={id}
            item={item}
            initialStart={initialStart}
            initialEnd={initialEnd}
          />
        </div>
      )}
    </section>
  );
}
