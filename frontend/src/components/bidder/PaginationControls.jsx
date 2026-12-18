export function PaginationControls({ pagination, onPageChange, label }) {
  if (!pagination || pagination.totalPages <= 1) return null;
  return (
    <nav className="pagination-controls" aria-label={`${label} pages`}>
      <button
        type="button"
        className="btn btn--outline btn--sm"
        disabled={!pagination.hasPrevPage}
        onClick={() => onPageChange?.(pagination.page - 1)}
      >
        Previous
      </button>
      <span>Page {pagination.page} of {pagination.totalPages} ({pagination.totalItems} total)</span>
      <button
        type="button"
        className="btn btn--outline btn--sm"
        disabled={!pagination.hasNextPage}
        onClick={() => onPageChange?.(pagination.page + 1)}
      >
        Next
      </button>
    </nav>
  );
}
