import Pager from './Pager.jsx';

export default function DataTable({
  data,
  loading = false,
  loadingMessage = 'Loading…',
  emptyMessage = 'No records found.',
  columns,
  rowKey = (row) => row._id,
  page,
  pageSize = 25,
  onPageChange,
}) {
  if (!data) return <p>{loadingMessage}</p>;
  return (
    <>
      <div className={`table-wrap${loading ? ' is-loading' : ''}`}>
        <table>
          <thead>
            <tr>
              {columns.map((col) => (
                <th key={col.label}>{col.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.items.map((row) => (
              <tr key={rowKey(row)}>
                {columns.map((col) => (
                  <td key={col.label} data-label={col.label}>
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!data.total && <p className="empty">{emptyMessage}</p>}
      <Pager page={page} total={data.total} size={pageSize} onChange={onPageChange} />
    </>
  );
}
