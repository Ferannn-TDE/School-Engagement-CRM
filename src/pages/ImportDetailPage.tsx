import { useCallback, useEffect, useState } from 'react';
import { usePendingLoad } from '../hooks/useLoadedMark';
import { Link, useParams } from 'react-router-dom';
import { FileUp, Link2, Pencil, RotateCcw, Undo2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { Header } from '../components/layout/Header';
import { Breadcrumb } from '../components/common/Breadcrumb';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { Card } from '../components/common/Card';
import { LoadError } from '../components/common/ErrorBanner';
import { DirectoryImportDetail } from '../components/imports/DirectoryImportDetail';
import { EditImportModal, LinkEventModal } from '../components/imports/ImportDialogs';
import { AttachRowsButton, ImportActivitiesTable, ImportRowsTable } from '../components/imports/ImportRows';
import { ImportNotFound } from '../components/imports/ImportNotFound';
import { useAppContext } from '../context/useAppContext';
import { useRole } from '../context/useRole';
import { useConfirm } from '../hooks/useConfirm';
import { canUndo, describeChange, type ImportChange } from '../utils/importChanges';
import { dayText, importedStamp } from '../utils/importText';
import { activityTypeLabel } from '../utils/reportLists';
import { loadErrorReason, writeErrorMessage } from '../utils/writeErrors';
import {
  archiveImportBatch, fetchImportActivities, fetchImportBatch, fetchImportChanges, restoreImportBatch, undoImportChange,
  type ImportBatch, type ImportedActivity,
} from '../services/importBatchesService';
import { fetchDirectoryImport, type DirectoryImport } from '../services/directoryImportsService';
import { formatCount } from '../utils/numbers';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

type Loaded =
  | { kind: 'activities'; batch: ImportBatch; activities: ImportedActivity[]; changes: ImportChange[] }
  | { kind: 'directory'; upload: DirectoryImport }
  | { kind: 'missing' };

async function loadImport(id: string): Promise<Loaded> {
  if (!UUID.test(id)) return { kind: 'missing' };
  const batch = await fetchImportBatch(id);
  if (batch) {
    const [activities, changes] = await Promise.all([fetchImportActivities(id), fetchImportChanges(id)]);
    return { kind: 'activities', batch, activities, changes };
  }
  const upload = await fetchDirectoryImport(id);
  return upload ? { kind: 'directory', upload } : { kind: 'missing' };
}

/** One import: what it is, its rows and its change log. Editors fix it here; viewers look. */
export function ImportDetailPage() {
  const { id = '' } = useParams();
  const { reload } = useAppContext();
  const [loaded, setLoaded] = useState<{ id: string; data: Loaded } | null>(null);
  const [error, setError] = useState('');
  // Marks the page loaded for automated checks once this data is in (hooks/useLoadedMark).
  usePendingLoad(loaded?.id !== id && !error);
  const [version, setVersion] = useState(0);

  const load = useCallback(() => loadImport(id)
    .then((data) => { setLoaded({ id, data }); setError(''); setVersion((v) => v + 1); })
    .catch((err: unknown) => setError(loadErrorReason(err))), [id]);
  useEffect(() => { void load(); }, [load]);
  // Anything changed here changes the school pages and reports too.
  const changed = useCallback(() => { void load(); void reload(); }, [load, reload]);

  const data = loaded?.id === id ? loaded.data : null;
  const title = data?.kind === 'activities' ? data.batch.fileName : data?.kind === 'directory' ? data.upload.fileName : 'Import';
  return (
    <div>
      <Header title="Imports" subtitle="What this file added, and every change since" />
      <Breadcrumb crumbs={[{ label: 'Imports', href: '/imports' }, { label: title }]} />
      <div className="p-4 sm:p-6 lg:p-8 space-y-6">
        {error && <LoadError title="This import couldn’t be loaded" message={error} onRetry={() => void load()} />}
        {!error && !data && <p className="text-sm text-neutral-500">Loading…</p>}
        {data?.kind === 'missing' && <ImportNotFound />}
        {data?.kind === 'directory' && <DirectoryImportDetail upload={data.upload} version={version} onChanged={changed} />}
        {data?.kind === 'activities' && <ActivityImportDetail {...data} version={version} onChanged={changed} />}
      </div>
    </div>
  );
}

function ActivityImportDetail({ batch, activities, changes, version, onChanged }: {
  batch: ImportBatch; activities: ImportedActivity[]; changes: ImportChange[]; version: number; onChanged: () => void;
}) {
  const { state } = useAppContext();
  const { canEdit } = useRole();
  const { confirm, dialog } = useConfirm();
  const [open, setOpen] = useState<'edit' | 'link' | null>(null);
  const [rowCount, setRowCount] = useState<number | null>(null);
  const eventName = (id?: string) => (id ? state.events.find((e) => e.id === id)?.name : undefined);
  const live = activities.filter((a) => !a.archived);
  const visitors = live.reduce((sum, a) => sum + (a.visitors ?? 0), 0);
  const attendance = batch.activityType === 'event_participation';
  const createdName = eventName(batch.createdEventId);

  const run = async (done: string, failed: string, change: () => Promise<void>) => {
    try {
      await change();
    } catch (err) {
      toast.error(writeErrorMessage(err, failed), { duration: 7000 });
      return false;
    }
    toast.success(done);
    onChanged();
  };
  const rollBack = () => confirm({
    title: 'Roll back this import?', confirmLabel: 'Roll back',
    message: `Its ${live.length === 1 ? 'activity leaves' : `${formatCount(live.length)} activities leave`} the school pages and reports.${createdName ? ` “${createdName}”, the event it created, is archived too unless something else uses it.` : ''} Nothing is deleted: Restore brings it all back.`,
  }, () => run('Import rolled back', 'Nothing was rolled back', () => archiveImportBatch(batch.id)));

  const field = (label: string, value: React.ReactNode) => (
    <div className="min-w-0"><dt className="text-sm text-neutral-500">{label}</dt><dd className="text-sm text-neutral-800 break-words">{value}</dd></div>
  );
  const names = { event: (id: string) => eventName(id), school: (id: string) => state.schools.find((s) => s.id === id)?.name };

  return (
    <>
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-neutral-800 break-words">
              {batch.fileName}{batch.archived && <Badge className="ml-2">Rolled back</Badge>}
            </h2>
            <p className="text-sm text-neutral-500 mt-1">
              {importedStamp('Imported', batch.createdAt, batch.createdBy)}
              {batch.archived && batch.archivedAt ? `. ${importedStamp('Rolled back', batch.archivedAt, batch.archivedBy)}` : ''}
            </p>
          </div>
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              {batch.archived ? (
                <Button size="sm" variant="secondary" onClick={() => confirm({
                  title: 'Restore this import?', confirmLabel: 'Restore', variant: 'primary',
                  message: 'Its activities, its rows and the event it created come back as they were.',
                }, () => run('Import restored', 'Nothing was restored', () => restoreImportBatch(batch.id)))}>
                  <RotateCcw size={14} /> Restore
                </Button>
              ) : (
                <>
                  <Button size="sm" variant="secondary" onClick={() => setOpen('edit')}><Pencil size={14} /> Edit</Button>
                  <Button size="sm" variant="secondary" onClick={() => setOpen('link')}><Link2 size={14} /> {batch.eventId ? 'Change the event' : 'Link to event'}</Button>
                  <Link to={`/import?tab=activities&replace=${batch.id}`}
                    className="inline-flex items-center gap-2 rounded-lg border border-siue-red px-3 py-1.5 text-sm font-medium text-siue-red hover:bg-red-50 pointer-coarse:min-h-10">
                    <FileUp size={14} /> Replace with a corrected file
                  </Link>
                  <Button size="sm" variant="ghost" onClick={rollBack}><Undo2 size={14} /> Roll back</Button>
                </>
              )}
            </div>
          )}
        </div>
        <dl className="mt-4 grid gap-4 grid-cols-2 lg:grid-cols-4">
          {field('Type', activityTypeLabel(batch.activityType, batch.activityTypeOther))}
          {field('Date', dayText(batch.activityDate))}
          {field('Event', batch.eventId
            ? eventName(batch.eventId) ?? 'An archived event'
            : <>None{attendance && batch.linkSkippedAt ? `, skipped by ${batch.linkSkippedBy}` : ''}</>)}
          {field('Size', `${formatCount(live.length)} activit${live.length === 1 ? 'y' : 'ies'}, ${formatCount(visitors)} visitor${visitors === 1 ? '' : 's'}, from ${formatCount(batch.rowCount)} row${batch.rowCount === 1 ? '' : 's'}`)}
          {batch.description && <div className="col-span-2 lg:col-span-4">{field('Description', batch.description)}</div>}
          {batch.replaces && <div className="col-span-2 lg:col-span-4">{field('Corrects', <Link to={`/imports/${batch.replaces}`} className="text-siue-red hover:underline">an earlier import of this list</Link>)}</div>}
        </dl>
      </Card>

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <h3 className="text-base font-semibold text-neutral-800">{canEdit && rowCount ? 'Rows' : 'Activities'}</h3>
            {canEdit && rowCount === 0 && !batch.archived && (
              <p className="text-sm text-neutral-600 mt-1 max-w-2xl">This import was saved before its rows were kept. Change its activities here, or add the rows from the original file first.</p>
            )}
          </div>
          {canEdit && rowCount === 0 && !batch.archived && <AttachRowsButton batch={batch} activities={activities} onDone={onChanged} />}
        </div>
        {canEdit && <ImportRowsTable batch={batch} version={version} onChanged={onChanged} onCount={setRowCount} />}
        {(!canEdit || rowCount === 0) && <ImportActivitiesTable batch={batch} activities={activities} editable={canEdit} onChanged={onChanged} />}
      </Card>

      <Card>
        <h3 className="text-base font-semibold text-neutral-800">Change log</h3>
        {changes.length === 0 ? (
          <p className="text-sm text-neutral-500 mt-2">No changes recorded. Changes are logged from December 2026 on.</p>
        ) : (
          <ul className="mt-2 divide-y divide-neutral-200">
            {changes.map((c) => {
              const { title, lines } = describeChange(c, names);
              return (
                <li key={c.id} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-neutral-800">{title}</p>
                    {lines.map((l) => (
                      <p key={l.field} className="text-neutral-700 break-words">{l.field}: <span className="text-neutral-500">{l.from}</span> → {l.to}</p>
                    ))}
                    <p className="text-neutral-500">{importedStamp('', c.at, c.by).trim()}{c.activities != null ? `, ${c.activities} activit${c.activities === 1 ? 'y' : 'ies'}` : ''}</p>
                  </div>
                  {canEdit && canUndo(c, changes, batch.archived) && (
                    <Button size="sm" variant="ghost" onClick={() => confirm({
                      title: 'Undo this edit?', confirmLabel: 'Undo', variant: 'primary',
                      message: 'The import and its activities go back to what they were before it, including any that were edited separately. An event made by this edit is archived unless something else uses it.',
                    }, () => run('Edit undone', 'Nothing was undone', () => undoImportChange(c.id)))}>
                      <Undo2 size={14} /> Undo
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {open === 'edit' && <EditImportModal batch={batch} activities={activities} onClose={() => setOpen(null)} onSaved={onChanged} />}
      {open === 'link' && <LinkEventModal batch={batch} activities={activities} onClose={() => setOpen(null)} onSaved={onChanged} />}
      {dialog}
    </>
  );
}
