import { useEffect, useState } from 'react';
import { usePendingLoad } from '../../hooks/useLoadedMark';
import { Link } from 'react-router-dom';
import { RotateCcw, Undo2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { Card } from '../common/Card';
import { LoadError } from '../common/ErrorBanner';
import { DialogFooter, Modal } from '../common/Modal';
import { Pagination } from '../common/Pagination';
import { useAppContext } from '../../context/useAppContext';
import { useRole } from '../../context/useRole';
import { importedStamp, KIND_LABELS } from '../../utils/importText';
import { loadErrorReason, writeErrorMessage } from '../../utils/writeErrors';
import { formatCount } from '../../utils/numbers';
import {
  fetchDirectoryImportItems, fetchRollbackNotes, restoreDirectoryImport, rollBackDirectoryImport,
  type ContactValues, type DirectoryImport, type DirectoryImportItem, type RollbackNote,
} from '../../services/directoryImportsService';

const PAGE = 25;
const OUTCOMES = { created: 'added', updated: 'updated', restored: 'restored from the archive' } as const;
const some = (n: number, one: string) => `${formatCount(n)} ${one}${n === 1 ? '' : 's'}`;

/** One school or contact upload (db/042): what it added and changed, with roll back and restore. */
export function DirectoryImportDetail({ upload, version, onChanged }: { upload: DirectoryImport; version: number; onChanged: () => void }) {
  const { state } = useAppContext();
  const { canEdit } = useRole();
  const [items, setItems] = useState<DirectoryImportItem[] | null>(null);
  const [error, setError] = useState('');
  // Marks the page loaded for automated checks once this data is in (hooks/useLoadedMark).
  usePendingLoad(items === null && !error);
  const [tries, setTries] = useState(0);
  const [page, setPage] = useState(0);
  const [asking, setAsking] = useState<'rollback' | 'restore' | null>(null);

  useEffect(() => {
    let live = true;
    fetchDirectoryImportItems(upload.id)
      .then((i) => { if (live) { setItems(i); setError(''); } })
      .catch((err: unknown) => { if (live) setError(loadErrorReason(err)); });
    return () => { live = false; };
  }, [upload.id, version, tries]);

  // With its town: two schools can share a name.
  const schoolLabel = (id: string) => {
    const s = state.schools.find((x) => x.id === id);
    return s ? `${s.name}${s.city ? `, ${s.city}` : ''}` : 'an archived school';
  };
  const schoolName = (id: string | null) => (id ? schoolLabel(id) : 'no school');
  const changes = (i: DirectoryImportItem): string[] => {
    const { oldValues: from, newValues: to } = i;
    if (i.outcome !== 'updated' || !from || !to) return [];
    const line = (label: string, field: keyof Omit<ContactValues, 'links'>, show = (v: string | null) => v || 'blank') =>
      (from[field] !== to[field] ? [`${label}: ${show(from[field])} → ${show(to[field])}`] : []);
    return [...line('Name', 'name'), ...line('Phone', 'phone'), ...line('Title', 'job_name'), ...line('School', 'school_worked_at', schoolName)];
  };
  const count = (kind: string, outcome: string) => items?.filter((i) => i.kind === kind && i.outcome === outcome).length ?? 0;
  const skipped = items?.filter((i) => i.skippedReason) ?? [];

  return (
    <>
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-neutral-800 break-words">{upload.fileName}{upload.archived && <Badge className="ml-2">Rolled back</Badge>}</h2>
            <p className="text-sm text-neutral-600 mt-1">{KIND_LABELS[upload.kind]}, {formatCount(upload.rowCount)} row{upload.rowCount === 1 ? '' : 's'}</p>
            <p className="text-sm text-neutral-500">{importedStamp('Imported', upload.createdAt, upload.createdBy)}</p>
            {upload.archived && upload.archivedAt && <p className="text-sm text-neutral-500">{importedStamp('Rolled back', upload.archivedAt, upload.archivedBy)}</p>}
            {!upload.archived && upload.restoredAt && <p className="text-sm text-neutral-500">{importedStamp('Restored', upload.restoredAt, upload.restoredBy)}</p>}
          </div>
          {canEdit && (upload.archived
            ? <Button size="sm" variant="secondary" onClick={() => setAsking('restore')}><RotateCcw size={14} /> Restore</Button>
            : <Button size="sm" variant="secondary" onClick={() => setAsking('rollback')}><Undo2 size={14} /> Roll back</Button>)}
        </div>
        {items && (
          <p className="mt-4 text-sm text-neutral-700">
            Added {some(count('school', 'created'), 'school')} and {some(count('contact', 'created'), 'contact')}, updated {some(count('contact', 'updated'), 'contact')}. Schools that were already listed weren’t changed.
          </p>
        )}
        {skipped.length > 0 && (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-neutral-800">
            <p className="font-medium">{formatCount(skipped.length)} contact{skipped.length === 1 ? ' was' : 's were'} left as {skipped.length === 1 ? 'it is' : 'they are'}:</p>
            <ul className="mt-1 space-y-0.5">{skipped.map((i) => <li key={i.id}>{i.name}: {i.skippedReason}</li>)}</ul>
          </div>
        )}
      </Card>
      <Card>
        <h3 className="text-base font-semibold text-neutral-800 mb-2">What it did</h3>
        {error ? <LoadError title="The list couldn’t be loaded" message={error} onRetry={() => setTries((t) => t + 1)} />
          : !items ? <p className="text-sm text-neutral-500">Loading…</p>
          : items.length === 0 ? <p className="text-sm text-neutral-500">It added and changed nothing.</p> : (
            <>
              <ul className="divide-y divide-neutral-200">
                {items.slice(page * PAGE, (page + 1) * PAGE).map((i) => (
                  <li key={i.id} className="py-2 text-sm">
                    <p className="text-neutral-800 break-words">
                      {i.kind === 'school' && !i.recordArchived
                        ? <Link to={`/schools/${encodeURIComponent(i.recordId)}`} className="hover:text-siue-red hover:underline">{i.name}</Link> : i.name}
                      <span className="text-neutral-500">: {i.kind} {OUTCOMES[i.outcome]}</span>
                      {i.recordArchived && <Badge className="ml-2">Archived</Badge>}
                    </p>
                    {changes(i).map((c) => <p key={c} className="text-neutral-600 break-words">{c}</p>)}
                  </li>
                ))}
              </ul>
              <Pagination pageIndex={page} pageSize={PAGE} total={items.length} onPageChange={setPage} noun="records" flush />
            </>
          )}
      </Card>
      {asking && <RollbackDialog upload={upload} restore={asking === 'restore'} onClose={() => setAsking(null)} onChanged={onChanged} />}
    </>
  );
}

/** Says first what stands in the way and which contacts would be left alone, then rolls back or restores. */
function RollbackDialog({ upload, restore, onClose, onChanged }: { upload: DirectoryImport; restore: boolean; onClose: () => void; onChanged: () => void }) {
  const [notes, setNotes] = useState<RollbackNote[] | null>(restore ? [] : null);
  const [error, setError] = useState('');
  // Marks the page loaded for automated checks once this data is in (hooks/useLoadedMark).
  usePendingLoad(notes === null && !error);
  const [tries, setTries] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (restore) return;
    let live = true;
    fetchRollbackNotes(upload.id)
      .then((n) => { if (live) { setNotes(n); setError(''); } })
      .catch((err: unknown) => { if (live) setError(loadErrorReason(err)); });
    return () => { live = false; };
  }, [upload.id, restore, tries]);
  const blocking = notes?.filter((n) => n.blocks) ?? [];
  const leaving = notes?.filter((n) => !n.blocks) ?? [];
  const list = (rows: RollbackNote[]) => (
    <ul className="mt-1 max-h-56 overflow-y-auto space-y-0.5">{rows.map((n, i) => <li key={i}>{n.label}: {n.reason}</li>)}</ul>
  );

  const go = async () => {
    setBusy(true);
    try {
      const r = await (restore ? restoreDirectoryImport(upload.id) : rollBackDirectoryImport(upload.id));
      toast.success(`${restore ? 'Restored' : 'Rolled back'}: ${r.schools} school${r.schools === 1 ? '' : 's'} and ${r.contacts} contact${r.contacts === 1 ? '' : 's'}, ${r.put_back} contact${r.put_back === 1 ? '' : 's'} ${restore ? 'updated again' : 'put back'}${r.skipped.length ? `, ${formatCount(r.skipped.length)} left alone` : ''}`, { duration: 7000 });
      onChanged();
      onClose();
    } catch (err) {
      toast.error(writeErrorMessage(err, restore ? 'Nothing was restored' : 'Nothing was rolled back'), { duration: 7000 });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open busy={busy} onClose={busy ? () => {} : onClose} title={restore ? 'Restore this upload?' : 'Roll back this upload?'} size="lg">
      <div className="space-y-4 text-sm text-neutral-700">
        {restore ? (
          <p>The schools and contacts it added come back, and the contacts it updated get its values again. A contact edited since the rollback is left alone and listed.</p>
        ) : (
          <p>The schools and contacts it added are archived. The contacts it updated go back to what they were before, including their school. Nothing is deleted, and Restore brings the upload back.</p>
        )}
        {error && <LoadError title="What it would affect couldn’t be checked" message={error} onRetry={() => setTries((t) => t + 1)} />}
        {!notes && !error && <p className="text-neutral-500">Checking what else uses these records…</p>}
        {blocking.length > 0 && (
          <div role="alert" className="rounded-lg border border-error/30 bg-error/5 p-3">
            <p className="font-medium text-neutral-800">It can’t be rolled back yet. Records it added are in use:</p>
            {list(blocking)}
          </div>
        )}
        {leaving.length > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
            <p className="font-medium text-neutral-800">These contacts will be left as they are:</p>
            {list(leaving)}
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={() => void go()} loading={busy} pendingLabel={restore ? 'Restoring…' : 'Rolling back…'} disabled={!notes || blocking.length > 0}>{restore ? 'Restore' : 'Roll back'}</Button>
        </DialogFooter>
      </div>
    </Modal>
  );
}
