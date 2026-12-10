export default function SearchInput({
  label,
  ariaLabel,
  value,
  onChange,
  placeholder,
  className = '',
  maxLength = 80,
}) {
  const input = (
    <input
      type="search"
      maxLength={maxLength}
      placeholder={placeholder}
      aria-label={!label ? ariaLabel || placeholder : undefined}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );

  if (!label) {
    return className ? <div className={className}>{input}</div> : input;
  }

  return (
    <label className={className}>
      {label}
      {input}
    </label>
  );
}
