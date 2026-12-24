function buildPageList(currentPage, lastPage) {
  if (lastPage <= 7) {
    return Array.from({ length: lastPage }, (_, i) => i + 1);
  }

  const pages = new Set([1, lastPage, currentPage]);
  if (currentPage > 1) pages.add(currentPage - 1);
  if (currentPage < lastPage) pages.add(currentPage + 1);

  const sorted = Array.from(pages).sort((a, b) => a - b);
  const result = [];
  for (let i = 0; i < sorted.length; i += 1) {
    if (i > 0 && sorted[i] - sorted[i - 1] > 1) {
      result.push(`ellipsis-${sorted[i - 1]}`);
    }
    result.push(sorted[i]);
  }
  return result;
}

export default function PaginationBar({
  meta,
  itemLabel = 'record(s)',
  onPageChange,
  onPerPageChange,
  pageSizeOptions = [10, 25, 50],
  disabled = false,
}) {
  const currentPage = Number(meta?.current_page || 1);
  const lastPage = Math.max(1, Number(meta?.last_page || 1));
  const perPage = Number(meta?.per_page || 10);
  const total = Number(meta?.total || 0);

  const start = total === 0 ? 0 : (currentPage - 1) * perPage + 1;
  const end = total === 0 ? 0 : Math.min(total, currentPage * perPage);
  const pages = buildPageList(currentPage, lastPage);

  return (
    <div className="px-4 py-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
      <div className="flex flex-wrap items-center gap-3">
        <span>
          Showing <strong className="text-slate-900">{start}–{end}</strong> of{' '}
          <strong className="text-slate-900">{total}</strong> {itemLabel}
        </span>

        {onPerPageChange && (
          <label className="inline-flex items-center gap-1.5">
            <span className="text-slate-500">Per page</span>
            <select
              value={perPage}
              disabled={disabled}
              onChange={(e) => onPerPageChange(Number(e.target.value))}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 cursor-pointer"
            >
              {pageSizeOptions.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={disabled || currentPage <= 1}
          onClick={() => onPageChange(currentPage - 1)}
          className="rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed px-2.5 py-1 font-medium text-slate-700 cursor-pointer"
        >
          Previous
        </button>

        {pages.map((entry) =>
          typeof entry === 'string' ? (
            <span key={entry} className="px-1 text-slate-400 select-none">
              …
            </span>
          ) : (
            <button
              key={entry}
              type="button"
              disabled={disabled}
              aria-current={entry === currentPage ? 'page' : undefined}
              onClick={() => {
                if (entry !== currentPage) onPageChange(entry);
              }}
              className={`min-w-7 rounded-lg border px-2 py-1 font-semibold transition cursor-pointer ${
                entry === currentPage
                  ? 'border-[#0f2942] bg-[#0f2942] text-white'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {entry}
            </button>
          ),
        )}

        <button
          type="button"
          disabled={disabled || currentPage >= lastPage}
          onClick={() => onPageChange(currentPage + 1)}
          className="rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed px-2.5 py-1 font-medium text-slate-700 cursor-pointer"
        >
          Next
        </button>
      </div>
    </div>
  );
}
