import DatePicker from './DatePicker.jsx';

export default function DateRangeInputs({
  startDate,
  endDate,
  onStartChange,
  onEndChange,
  onClear,
  startLabel = 'Start date',
  endLabel = 'End date',
  startAriaLabel = 'Start date',
  endAriaLabel = 'End date',
  startPlaceholder = 'From date',
  endPlaceholder = 'To date',
  minStart,
  minEnd,
  required = false,
  className = '',
  clearClassName = 'secondary',
  children,
}) {
  const startInput = (
    <DatePicker
      value={startDate}
      onChange={onStartChange}
      min={minStart}
      required={required}
      ariaLabel={startAriaLabel}
      placeholder={startPlaceholder}
    />
  );

  const endInput = (
    <DatePicker
      value={endDate}
      onChange={onEndChange}
      min={minEnd}
      required={required}
      ariaLabel={endAriaLabel}
      placeholder={endPlaceholder}
    />
  );

  const fields = (
    <>
      {startLabel ? (
        <label>
          {startLabel}
          {startInput}
        </label>
      ) : (
        startInput
      )}
      {endLabel ? (
        <label>
          {endLabel}
          {endInput}
        </label>
      ) : (
        endInput
      )}
      {onClear && (startDate || endDate) && (
        <button type="button" className={clearClassName} onClick={onClear}>
          Clear dates
        </button>
      )}
      {children}
    </>
  );

  return className ? <div className={className}>{fields}</div> : fields;
}
