export default function AvailabilityBadge({ item, showUntil = false }) {
  const count = item.availableCount ?? item.quantity ?? 1;
  return (
    <span className={`badge ${item.available ? '' : 'busy'}`}>
      {item.available
        ? `${count} available`
        : showUntil && item.outOfStockUntil
          ? `Out of stock until ${item.outOfStockUntil}`
          : 'Out of stock'}
    </span>
  );
}
