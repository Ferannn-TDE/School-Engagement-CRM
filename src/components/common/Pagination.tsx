/** The page sizes tables offer (DataTable keeps the choice in the address). */
import { formatCount } from '../../utils/numbers';
const DEFAULT_SIZES = [10, 25, 50, 100];

interface PaginationProps {
  pageIndex: number;
  pageSize: number;
  total: number;
  onPageChange: (pageIndex: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  pageSizes?: number[];
  /** What the rows are, for "1–25 of 1,824 schools". */
  noun?: string;
  /** Under a list with no side padding: line up with its edges instead of a table's cell padding. */
  flush?: boolean;
}

const count = (n: number) => formatCount(n);

/**
 * Previous / page / Next under a table, the same everywhere (design system
 * "Pagination"): "1–25 of 1,824 schools". Hidden when one page holds everything.
 */
export function Pagination({ pageIndex, pageSize, total, onPageChange, onPageSizeChange, pageSizes = DEFAULT_SIZES, noun, flush }: PaginationProps) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  if (pageCount <= 1) return null;
  const first = pageIndex * pageSize + 1;
  const last = Math.min((pageIndex + 1) * pageSize, total);
  // Disabled uses colours, not transparency, so it stays readable (audit E05).
  const button = 'min-h-9 pointer-coarse:min-h-11 px-3 rounded-control border border-control bg-white text-neutral-700 hover:bg-neutral-50 disabled:bg-neutral-100 disabled:text-neutral-500 disabled:border-neutral-200 disabled:cursor-not-allowed';
  return (
    <nav aria-label="Pagination" className={`flex flex-wrap items-center justify-between gap-3 mt-4 text-sm ${flush ? '' : 'px-4'}`}>
      <p className="text-neutral-500">
        {count(first)}–{count(last)} of {count(total)}{noun ? ` ${noun}` : ''}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {onPageSizeChange && (
          <select
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="min-h-9 pointer-coarse:min-h-11 rounded-control border border-control bg-white px-2 text-sm"
            aria-label="Rows per page"
          >
            {pageSizes.map((size) => <option key={size} value={size}>{size} per page</option>)}
          </select>
        )}
        <button type="button" onClick={() => onPageChange(pageIndex - 1)} disabled={pageIndex === 0} className={button}>Previous</button>
        <span className="text-neutral-500">Page {pageIndex + 1} of {pageCount}</span>
        <button type="button" onClick={() => onPageChange(pageIndex + 1)} disabled={pageIndex >= pageCount - 1} className={button}>Next</button>
      </div>
    </nav>
  );
}
