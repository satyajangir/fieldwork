export default function StockStepper({ item, busy, onAdjust }) {
  const qty = item.quantity ?? 1;
  return (
    <div className="stock-cell">
      <div className="stock-stepper">
        <button
          type="button"
          className="secondary stock-btn"
          aria-label={`Decrease stock for ${item.name}`}
          disabled={busy || qty <= 1}
          onClick={() => onAdjust(item, -1)}
        >
          −
        </button>
        <strong>{qty}</strong>
        <button
          type="button"
          className="secondary stock-btn"
          aria-label={`Increase stock for ${item.name}`}
          disabled={busy || qty >= 1000}
          onClick={() => onAdjust(item, 1)}
        >
          +
        </button>
      </div>
      <small>
        {item.availableCount ?? qty} / {qty} free today
      </small>
    </div>
  );
}
