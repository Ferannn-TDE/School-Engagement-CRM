import { useCallback, useEffect, useState } from 'react';
import { usePendingLoad } from '../hooks/useLoadedMark';
import { Link } from 'react-router-dom';
import { Header } from '../components/layout/Header';
import { Badge } from '../components/common/Badge';
import { Card } from '../components/common/Card';
import { LoadError } from '../components/common/ErrorBanner';
import { Pagination } from '../components/common/Pagination';
import { useAppContext } from '../context/useAppContext';
import { useRole } from '../context/useRole';
import { useUrlState } from '../hooks/useUrlState';
import { setupStatus } from '../utils/setupStatus';
import { todayDay } from '../utils/activityDates';
import { importSummary, importedStamp } from '../utils/importText';
import { loadErrorReason } from '../utils/writeErrors';
import { fetchImportPage, type ImportListItem } from '../services/importBatchesService';
import { formatCount } from '../utils/numbers';

const PER_PAGE = 25;
const button = 'inline-flex items-center rounded-lg border px-3 py-1.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-siue-red';

/** Every import, newest first: activity lists, and school and contact uploads. Everyone can look. */
export function ImportsPage() {
  const { state } = useAppContext();
  const { canEdit } = useRole();
  const [pageParam, setPageParam] = useUrlState('page', '1');
  const page = Math.max(0, (parseInt(pageParam, 10) || 1) - 1);
  const [data, setData] = useState<{ imports: ImportListItem[]; total: number } | null>(null);
  const [error, setError] = useState('');
  // Marks the page loaded for automated checks once this data is in (hooks/useLoadedMark).
  usePendingLoad(data === null && !error);

  const load = useCallback(() => {
    fetchImportPage(page, PER_PAGE)
      .then((d) => {
        if (!d.imports.length && d.total > 0 && page > 0) setPageParam(String(Math.ceil(d.total / PER_PAGE)));
        else { setData(d); setError(''); }
      })
      .catch((err: unknown) => setError(loadErrorReason(err)));
  }, [page, setPageParam]);
  useEffect(() => { load(); }, [load]);

  const counted = setupStatus(state, todayDay());
  const eventName = (id?: string) => (id ? state.events.find((e) => e.id === id)?.name ?? 'an event no longer listed' : undefined);

  return (
    <div>
      <Header title="Imports" subtitle="Every uploaded list: what it added, and how to fix or undo it" />
      <div className="p-4 sm:p-6 lg:p-8 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-neutral-600">
            {formatCount(counted.importedActivities)} activit{counted.importedActivities === 1 ? 'y' : 'ies'} from {formatCount(counted.importedLists)} imported list{counted.importedLists === 1 ? '' : 's'} count{counted.importedLists === 1 ? 's' : ''} in the reports.
          </p>
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              <Link to="/imports/unlinked" className={`${button} border-siue-red text-siue-red hover:bg-red-50`}>Lists not linked to an event</Link>
              <Link to="/import" className={`${button} border-siue-red bg-siue-red text-white hover:bg-siue-maroon`}>Import data</Link>
            </div>
          )}
        </div>
        <Card padding={false}>
          {error ? (
            <div className="p-4"><LoadError title="Imports couldn’t be loaded" message={error} onRetry={load} /></div>
          ) : !data ? (
            <p className="p-6 text-sm text-neutral-500">Loading…</p>
          ) : data.imports.length === 0 ? (
            <p className="p-6 text-sm text-neutral-500">Nothing has been imported yet.</p>
          ) : (
            <ul className="divide-y divide-neutral-200">
              {data.imports.map((i) => (
                <li key={i.id}>
                  <Link to={`/imports/${i.id}`} className="block px-4 sm:px-6 py-3 hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-siue-red">
                    <p className="text-sm font-medium text-neutral-800 break-words">
                      {i.fileName}
                      {i.archived && <Badge className="ml-2">Rolled back</Badge>}
                    </p>
                    <p className="text-sm text-neutral-600 break-words">{importSummary(i, eventName(i.eventId))}</p>
                    <p className="text-xs text-neutral-500">
                      {importedStamp('Imported', i.createdAt, i.createdBy)}
                      {i.archived && i.archivedAt ? `. ${importedStamp('Rolled back', i.archivedAt, i.archivedBy)}` : ''}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {data && !error && <Pagination pageIndex={page} pageSize={PER_PAGE} total={data.total} onPageChange={(p) => setPageParam(String(p + 1))} noun="imports" flush />}
      </div>
    </div>
  );
}
