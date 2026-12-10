export default function PillGroup({
  options,
  value,
  onChange,
  className = 'pills',
  ariaLabel,
  role = 'group',
}) {
  return (
    <div className={className} role={role} aria-label={ariaLabel}>
      {options.map((opt) => {
        const optionValue = typeof opt === 'string' ? opt : opt.value;
        const optionLabel = typeof opt === 'string' ? opt : opt.label;
        return (
          <button
            key={optionValue || '__all__'}
            type="button"
            aria-pressed={value === optionValue}
            onClick={() => onChange(optionValue)}
          >
            {optionLabel}
          </button>
        );
      })}
    </div>
  );
}
