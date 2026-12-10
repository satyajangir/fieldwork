export default function Pager({ page, total, size, onChange }) {
  return (
    total > size && (
      <div className="pager">
        <button disabled={page === 1} onClick={() => onChange(page - 1)}>
          Previous
        </button>
        <span>
          Page {page} of {Math.ceil(total / size)}
        </span>
        <button disabled={page * size >= total} onClick={() => onChange(page + 1)}>
          Next
        </button>
      </div>
    )
  );
}
