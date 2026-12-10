export default function Notice({ children, onDismiss }) {
  return children ? (
    <p className={`notice${onDismiss ? ' notice-dismissible' : ''}`} role="alert">
      <span>{children}</span>
      {onDismiss && (
        <button
          type="button"
          className="notice-dismiss"
          aria-label="Dismiss notice"
          onClick={onDismiss}
        >
          ×
        </button>
      )}
    </p>
  ) : null;
}
