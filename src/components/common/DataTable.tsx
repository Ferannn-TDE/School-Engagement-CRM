import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  flexRender,
  type ColumnDef,
  type PaginationState,
  type SortingState,
  type Updater,
} from '@tanstack/react-table';
import { ChevronUp, ChevronDown, ChevronsUpDown } from 'lucide-react';
import { classNames } from '../../utils/helpers';
import { countNoun } from '../../utils/numbers';
import { Pagination } from './Pagination';
import { useUrlState, useUrlStateBatch } from '../../hooks/useUrlState';
import { ExportCsvButton } from './ExportCsvButton';
import { InfoTip } from './InfoTip';
import type { CsvColumn } from '../../utils/csv';
import { ColGroup, cellClass, headClass, specKind, tableProps, type ColumnSpec } from './tableColumns';
import { ScrollRegion } from './ScrollRegion';
import { useMediaQuery, PHONE_QUERY } from '../../hooks/useMediaQuery';

interface DataTableProps<T> {
  data: T[];
  columns: ColumnDef<T, unknown>[];
  searchValue?: string;
  pageSize?: number;
  onRowClick?: (row: T) => void;
  emptyMessage?: string;
  emptyAction?: React.ReactNode;
  /** Keep sort, page and page size in the address (?sort=-name&page=3&size=50), so
   *  they survive leaving the tab, a refresh and the back button. */
  urlState?: boolean;
  /** Changes whenever the page's own filters change; the table then returns to
   *  page 1. Restoring a saved address is not a change. */
  resetKey?: string;
  /** Every row's height, so rows stay the same however long a value is. Cells cut long
   *  text to fit (see OneLine); room for two lines by default. */
  rowHeight?: string;
  /** "Export CSV": exports every row of the current filtered, sorted view (all pages). */
  exportCsv?: { name: string; columns: CsvColumn<T>[] };
  /** Told the rows shown, with the search applied, every page (the rows Export CSV gets). */
  onRowsShownChange?: (rows: T[]) => void;
  /** What the table lists ("Schools"), naming it when it scrolls sideways. */
  label?: string;
  /** What the rows are, for "1–25 of 1,824 schools". Defaults to a one-word label, lower-cased. */
  noun?: string;
  /** Below 768 px, show each row as a card instead of the table (audit E06). */
  cardsOnPhone?: boolean;
  /** Beside Export CSV, how many rows it gets: ["school", "schools"] reads "24 schools". */
  exportCount?: [one: string, many: string];
}

// Design system "Pagination": 10, 25 (the default), 50 or 100 rows.
const PAGE_SIZES = [10, 25, 50, 100];

function parseSort(value: string): SortingState {
  if (!value) return [];
  return value.startsWith('-') ? [{ id: value.slice(1), desc: true }] : [{ id: value, desc: false }];
}

function formatSort(sorting: SortingState): string {
  const first = sorting[0];
  return first ? `${first.desc ? '-' : ''}${first.id}` : '';
}

export function DataTable<T>({
  data,
  columns,
  searchValue,
  pageSize = 25,
  onRowClick,
  emptyMessage = 'No data found.',
  emptyAction,
  urlState = false,
  resetKey,
  rowHeight = '4rem',
  exportCsv,
  onRowsShownChange,
  label = 'Table',
  noun,
  cardsOnPhone = false,
  exportCount,
}: DataTableProps<T>) {
  // Both stores always exist (hooks can't be conditional); urlState picks one.
  const [localSorting, setLocalSorting] = useState<SortingState>([]);
  const [localPagination, setLocalPagination] = useState<PaginationState>({ pageIndex: 0, pageSize });
  const [urlSort, setUrlSort] = useUrlState('sort');
  const [urlPage, setUrlPage] = useUrlState('page', '1');
  const [urlSize] = useUrlState('size', String(pageSize));
  // Page and size change together; two separate updates would each start from the
  // old address and the second would undo the first.
  const setUrlValues = useUrlStateBatch();

  // Parsed once per address, not per render: a new array every render made the sorted
  // rows new every render, onRowsShownChange re-rendered the page, and a sorted table
  // re-rendered without end (so a second sort never showed).
  const parsedSort = useMemo(() => parseSort(urlSort), [urlSort]);
  const sorting = urlState ? parsedSort : localSorting;
  const parsedSize = Number(urlSize);
  const pagination: PaginationState = urlState
    ? {
        pageIndex: Math.max(0, (Number(urlPage) || 1) - 1),
        pageSize: PAGE_SIZES.includes(parsedSize) ? parsedSize : pageSize,
      }
    : localPagination;

  const onSortingChange = (updater: Updater<SortingState>) => {
    const next = typeof updater === 'function' ? updater(sorting) : updater;
    if (urlState) setUrlSort(formatSort(next));
    else setLocalSorting(next);
  };
  const onPaginationChange = (updater: Updater<PaginationState>) => {
    const next = typeof updater === 'function' ? updater(pagination) : updater;
    if (urlState) {
      setUrlValues({
        page: next.pageIndex === 0 ? '' : String(next.pageIndex + 1),
        size: next.pageSize === pageSize ? '' : String(next.pageSize),
      });
    } else {
      setLocalPagination(next);
    }
  };

  // Back to page 1 when the search or the page's filters change, but not on the
  // first render: that is a saved address being restored.
  const lastReset = useRef<string | undefined>(undefined);
  const combinedReset = `${resetKey ?? ''}\u0000${searchValue ?? ''}`;
  useEffect(() => {
    if (lastReset.current !== undefined && lastReset.current !== combinedReset) {
      if (urlState) setUrlPage('1');
      else setLocalPagination((p) => ({ ...p, pageIndex: 0 }));
    }
    lastReset.current = combinedReset;
  }, [combinedReset, urlState, setUrlPage]);

  const table = useReactTable({
    data,
    columns,
    state: { sorting, globalFilter: searchValue, pagination },
    onSortingChange,
    onPaginationChange,
    // Data arrives after the page renders; resetting then would throw away a
    // restored page number. Resets happen explicitly above instead.
    autoResetPageIndex: false,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  const shownRows = table.getPrePaginationRowModel().rows;
  useEffect(() => {
    onRowsShownChange?.(shownRows.map((r) => r.original));
  }, [shownRows, onRowsShownChange]);

  // A saved page number beyond the end (the data shrank since): move to the last page.
  const pageCount = table.getPageCount();
  useEffect(() => {
    if (pageCount > 0 && pagination.pageIndex >= pageCount) table.setPageIndex(pageCount - 1);
  }, [pageCount, pagination.pageIndex, table]);

  // Each column's type (columnDef.meta.kind, see tableColumns.ts) sets its width and
  // alignment; the first column is the primary one unless another says so.
  const visible = table.getVisibleLeafColumns();
  const hasPrimary = visible.some((c) => c.columnDef.meta?.kind === 'primary');
  const specs: ColumnSpec[] = visible.map((c, i) => ({
    kind: c.columnDef.meta?.kind ?? (!hasPrimary && i === 0 ? 'primary' : 'text'),
    width: c.columnDef.meta?.width,
  }));
  const specById = new Map(visible.map((c, i) => [c.id, specs[i]]));

  // On a phone each row is a card, so nothing scrolls sideways (audit E06). The cards
  // use the same cells, rows, sort and pages as the table; only the layout changes.
  const phone = useMediaQuery(PHONE_QUERY) && cardsOnPhone;
  const sortId = useId();
  const headerText = (id: string) => {
    const h = table.getColumn(id)?.columnDef.header;
    return typeof h === 'string' ? h : id;
  };
  const sortOptions = visible.filter((c) => c.getCanSort() && typeof c.columnDef.header === 'string').flatMap((c) => {
    const kind = specById.get(c.id) ?? 'text';
    const [low, high] = c.columnDef.meta?.sortLabels ?? (specKind(kind) === 'number' ? ['low to high', 'high to low'] : specKind(kind) === 'date' ? ['oldest first', 'newest first'] : ['A to Z', 'Z to A']);
    const asc = { value: c.id, label: `${headerText(c.id)}: ${low}` };
    const desc = { value: `-${c.id}`, label: `${headerText(c.id)}: ${high}` };
    return c.columnDef.sortDescFirst ? [desc, asc] : [asc, desc];
  });
  const currentSort = formatSort(sorting);

  return (
    <div className="pb-4">
      {exportCsv && (
        <div className={classNames('flex items-center gap-3 px-4 pt-4 pb-3 print:hidden', exportCount ? 'justify-between' : 'justify-end')}>
          {exportCount && (
            <p className="text-sm font-medium text-neutral-700">
              {countNoun(table.getPrePaginationRowModel().rows.length, exportCount[0], exportCount[1])}
            </p>
          )}
          <ExportCsvButton name={exportCsv.name} columns={exportCsv.columns}
            rows={table.getPrePaginationRowModel().rows.map((r) => r.original)} />
        </div>
      )}
      {phone ? (
        <>
          {sortOptions.length > 0 && (
            <div className="px-4 pb-3">
              <label htmlFor={sortId} className="block text-sm font-medium text-neutral-700 mb-1">Sort by</label>
              <select
                id={sortId}
                value={currentSort}
                onChange={(e) => {
                  const v = e.target.value;
                  table.setSorting(v ? [{ id: v.replace(/^-/, ''), desc: v.startsWith('-') }] : []);
                }}
                className="w-full rounded-lg border border-control-border bg-white px-3 py-2 text-sm"
              >
                <option value="">Default order</option>
                {sortOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
          )}
          {table.getRowModel().rows.length === 0 ? (
            <div className="px-4 py-12 text-center text-neutral-400">
              <p className="text-lg mb-2">{emptyMessage}</p>
              {emptyAction}
            </div>
          ) : (
            <ul aria-label={label} className="divide-y divide-neutral-100 border-y border-neutral-100">
              {table.getRowModel().rows.map((row) => {
                const cells = row.getVisibleCells();
                const kindOf = (id: string) => specKind(specById.get(id) ?? 'text');
                const title = cells.find((c) => kindOf(c.column.id) === 'primary');
                const corner = cells.filter((c) => c.column.columnDef.meta?.card === 'corner');
                const actions = cells.filter((c) => kindOf(c.column.id) === 'actions');
                const fields = cells.filter((c) => c !== title && !corner.includes(c) && !actions.includes(c));
                return (
                  <li
                    key={row.id}
                    className={classNames('px-4 py-3 text-sm', onRowClick && 'cursor-pointer')}
                    onClick={() => onRowClick?.(row.original)}
                  >
                    <div className="flex items-start justify-between gap-3">
                      {/* The row's main field names the card. */}
                      <h2 className="min-w-0 flex-1 font-normal">{title && flexRender(title.column.columnDef.cell, title.getContext())}</h2>
                      {corner.map((c) => <div key={c.id} className="shrink-0">{flexRender(c.column.columnDef.cell, c.getContext())}</div>)}
                    </div>
                    {fields.length > 0 && (
                      <dl className="mt-2 grid grid-cols-[minmax(5.5rem,auto)_minmax(0,1fr)] items-start gap-x-3 gap-y-1.5">
                        {fields.map((c) => (
                          <Fragment key={c.id}>
                            <dt className="flex items-center gap-1 text-xs text-neutral-500 pt-0.5">
                              {headerText(c.column.id)}
                              {c.column.columnDef.meta?.info && <InfoTip label={headerText(c.column.id)} text={c.column.columnDef.meta.info} />}
                            </dt>
                            <dd className="min-w-0 text-neutral-700">{flexRender(c.column.columnDef.cell, c.getContext())}</dd>
                          </Fragment>
                        ))}
                      </dl>
                    )}
                    {actions.length > 0 && (
                      <div className="mt-2 flex justify-end gap-2">
                        {actions.map((c) => <Fragment key={c.id}>{flexRender(c.column.columnDef.cell, c.getContext())}</Fragment>)}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      ) : (
        <ScrollRegion label={label} className="rounded-lg border border-neutral-100">
          <table {...tableProps(specs, 'divide-y divide-neutral-100')}>
            <ColGroup specs={specs} />
            <thead className="bg-neutral-50">
              {table.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id}>
                  {headerGroup.headers.map((header) => {
                    const spec = specById.get(header.column.id) ?? 'text';
                    const sorted = header.column.getIsSorted();
                    const sortIcon = sorted === 'asc' ? <ChevronUp size={14} /> : sorted === 'desc' ? <ChevronDown size={14} /> : <ChevronsUpDown size={14} />;
                    return (
                      // Sorting is a button in the header cell, and the cell says how it is
                      // sorted (audit E02). The info tip sits beside the button, not in it.
                      <th
                        key={header.id}
                        className={headClass(spec)}
                        aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined}
                      >
                        {/* Wraps in a narrow column, so the (i) stays in its own column. */}
                        <div className={classNames('flex flex-wrap items-center gap-x-1', specKind(spec) === 'actions' && 'justify-end')}>
                          {header.column.getCanSort() ? (
                            <button
                              type="button"
                              onClick={header.column.getToggleSortingHandler()}
                              className="-mx-1 inline-flex items-center gap-1 rounded px-1 uppercase tracking-wider hover:text-neutral-700"
                            >
                              {flexRender(header.column.columnDef.header, header.getContext())}
                              <span className="text-neutral-400" aria-hidden="true">{sortIcon}</span>
                            </button>
                          ) : (
                            flexRender(header.column.columnDef.header, header.getContext())
                          )}
                          {header.column.columnDef.meta?.info && (
                            <InfoTip
                              label={typeof header.column.columnDef.header === 'string' ? header.column.columnDef.header : header.column.id}
                              text={header.column.columnDef.meta.info}
                            />
                          )}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody className="bg-white divide-y divide-neutral-50">
              {table.getRowModel().rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={visible.length}
                    className="px-4 py-12 text-center text-neutral-400"
                  >
                    <p className="text-lg mb-2">{emptyMessage}</p>
                    {emptyAction}
                  </td>
                </tr>
              ) : (
                table.getRowModel().rows.map((row) => (
                  <tr
                    key={row.id}
                    className={classNames(
                      'hover:bg-neutral-50 transition-colors',
                      onRowClick && 'cursor-pointer'
                    )}
                    onClick={() => onRowClick?.(row.original)}
                    style={{ height: rowHeight }}
                  >
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id} className={classNames(cellClass(specById.get(cell.column.id) ?? 'text'), 'text-sm text-neutral-700')}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </ScrollRegion>
      )}

      <Pagination
        pageIndex={table.getState().pagination.pageIndex}
        pageSize={table.getState().pagination.pageSize}
        total={table.getFilteredRowModel().rows.length}
        onPageChange={(i) => table.setPageIndex(i)}
        onPageSizeChange={(size) => table.setPageSize(size)}
        pageSizes={PAGE_SIZES}
        noun={noun ?? (/^\w+$/.test(label) ? label.toLowerCase() : undefined)}
      />
    </div>
  );
}
