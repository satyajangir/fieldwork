import { Link } from 'react-router-dom';
import { money } from '@fieldwork/shared/rental';

export default function BookingConfirmation({ result }) {
  const units = result.units || 1;
  return (
    <div role="status">
      <h3>Request received</h3>
      <p>
        Your rental request is pending admin approval. Once approved, you can complete
        payment in <Link to="/my-rentals">My rentals</Link> within 24 hours.
      </p>
      <p>
        Reference: <code>{result.id}</code>
      </p>
      <p>
        {result.totalDays} days · {units} unit{units === 1 ? '' : 's'} ·{' '}
        {money(result.totalCents)}
      </p>
      <Link to="/" className="button">
        Browse equipment
      </Link>
    </div>
  );
}
