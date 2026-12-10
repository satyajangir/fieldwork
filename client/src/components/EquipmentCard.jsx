import { Link } from 'react-router-dom';
import { money } from '@fieldwork/shared/rental';
import { equipmentImage } from '../utils/equipmentImage.js';
import AvailabilityBadge from './AvailabilityBadge.jsx';

export default function EquipmentCard({ item, startDate = '', endDate = '' }) {
  const detailHref =
    startDate && endDate
      ? `/equipment/${item._id}?startDate=${startDate}&endDate=${endDate}`
      : `/equipment/${item._id}`;

  return (
    <article className="card">
      <Link to={detailHref} tabIndex={-1} aria-hidden="true">
        <img src={equipmentImage(item)} alt="" />
      </Link>
      <div className="card-content">
        <p className="eyebrow">{item.category}</p>
        <h3>
          <Link to={detailHref}>{item.name}</Link>
        </h3>
        {item.ratingCount > 0 && (
          <p className="rating-pill" aria-label={`Rated ${item.ratingAverage} out of 5`}>
            ★ {Number(item.ratingAverage).toFixed(1)}{' '}
            <span className="muted">({item.ratingCount})</span>
          </p>
        )}
        <AvailabilityBadge item={item} showUntil />
        <div className="card-bottom">
          <span>
            <strong>{money(item.dailyRateCents)}</strong> / day
          </span>
          <Link className="button" to={detailHref}>
            Details & rent
          </Link>
        </div>
      </div>
    </article>
  );
}
