import { useCallback, useEffect, useState } from 'react';
import { usePendingLoad } from '../hooks/useLoadedMark';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Header } from '../components/layout/Header';
import { Breadcrumb } from '../components/common/Breadcrumb';
import { Button } from '../components/common/Button';
import { Card } from '../components/common/Card';
import { LoadError } from '../components/common/ErrorBanner';
import { LinkEventModal } from '../components/imports/ImportDialogs';
import { useAppContext } from '../context/useAppContext';
import { useRole } from '../context/useRole';
import { useUrlState } from '../hooks/useUrlState';
import { dayText, stampText } from '../utils/importText';
import { eventNumber } from '../utils/importChanges';
import { daysAwayText, suggestEvents } from '../utils/unlinkedLists';
import { loadErrorReason, NO_EDIT_ACCESS, writeErrorMessage } from '../utils/writeErrors';
import { changeImportBatch, fetchUnlinkedLists, skipImportLink, type ImportBatch } from '../services/importBatchesService';

/** Attendance lists with no event. Each shows the events it's probably from; a person decides. */
export function UnlinkedListsPage() {
  const { state, reload } = useAppContext();
  const { canEdit } = useRole();
  const [show, setShow] = useUrlState('show', 'open');
  const [lists, setLists] = useState<ImportBatch[] | null>(null);
  const [error, setError] = useState('');
  // Marks the page loaded for automated checks once this data is in (hooks/useLoadedMark).
  usePendingLoad(lists === null && !error);
  const [open, setOpen] = useState<{ batch: ImportBatch; startNew: boolean } | null>(null);
  const [busy, setBusy] = useState('');

  const load = useCallback(() => fetchUnlinkedLists()
    .then((l) => { setLists(l); setError(''); })
    .catch((err: unknown) => setError(loadErrorReason(err))), []);
  useEffect(() => { if (canEdit) void load(); }, [load, canEdit]);

  const run = async (batch: ImportBatch, done: string, change: () => Promise<void>, linked: boolean) => {
    setBusy(batch.id);
    try {
      await change();
      toast.success(done);
      await load();
      if (linked) void reload();
    } catch (err) {
      toast.error(writeErrorMessage(err, 'Nothing was changed'), { duration: 6000 });
    } finally {
      setBusy('');
    }
  };

  const skippedView = show === 'skipped';
  const waiting = lists?.filter((l) => !l.linkSkippedAt) ?? [];
  const skipped = lists?.filter((l) => l.linkSkippedAt) ?? [];
  const shown = skippedView ? skipped : waiting;
  const tab = (value: string, label: string, n: number) => (
    <button type="button" aria-pressed={(show === 'skipped') === (value === 'skipped')} onClick={() => setShow(value)}
      className={`rounded-full px-3 py-1.5 text-sm font-medium ${(show === 'skipped') === (value === 'skipped') ? 'bg-siue-red text-white' : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'}`}>
      {label} {lists ? n : ''}
    </button>
  );

  return (
    <div>
      <Header title="Lists not linked to an event" subtitle="Link an attendance list to its event, so it shows in Event impact" />
      <Breadcrumb crumbs={[{ label: 'Imports', href: '/imports' }, { label: 'Lists not linked to an event' }]} />
      <div className="p-4 sm:p-6 lg:p-8 space-y-4">
        {!canEdit ? <Card><p className="text-sm text-neutral-700">{NO_EDIT_ACCESS}</p></Card> : (
          <>
            <div className="flex flex-wrap gap-2">{tab('open', 'To link', waiting.length)}{tab('skipped', 'Skipped', skipped.length)}</div>
            {error && <LoadError title="The lists couldn’t be loaded" message={error} onRetry={() => void load()} />}
            {!lists && !error && <p className="text-sm text-neutral-500">Loading…</p>}
            {lists && !shown.length && !error && (
              <Card><p className="text-sm text-neutral-600">{skippedView ? 'No list has been skipped.' : 'Every attendance list is linked to an event or skipped.'}</p></Card>
            )}
            {shown.map((l) => {
              const suggestions = suggestEvents(l.activityDate, state.events);
              return (
                <Card key={l.id} className="!p-4 sm:!p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-neutral-800 break-words"><Link to={`/imports/${l.id}`} className="hover:text-siue-red hover:underline">{l.fileName}</Link></p>
                      <p className="text-sm text-neutral-600">{dayText(l.activityDate)}, {l.activityCount} activit{l.activityCount === 1 ? 'y' : 'ies'}</p>
                      {l.linkSkippedAt && <p className="text-sm text-neutral-500">Skipped {stampText(l.linkSkippedAt)} by {l.linkSkippedBy}</p>}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => setOpen({ batch: l, startNew: false })}>{suggestions.length ? 'Choose another event' : 'Choose an event'}</Button>
                      {!l.createdEventId && <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => setOpen({ batch: l, startNew: true })}>Create an event from this list</Button>}
                      <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => void run(l, l.linkSkippedAt ? 'Back in the lists to link' : 'Skipped. Find it under Skipped.', () => skipImportLink(l.id, !l.linkSkippedAt), false)}>
                        {l.linkSkippedAt ? 'Put back' : 'Skip'}
                      </Button>
                    </div>
                  </div>
                  {suggestions.length > 0 ? (
                    <ul aria-label={`Suggested events for ${l.fileName}`} className="mt-3 divide-y divide-neutral-100 border-t border-neutral-100">
                      {suggestions.slice(0, 5).map(({ event, daysAway }) => (
                        <li key={event.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                          <span className="min-w-0 break-words text-neutral-800">{event.name} <span className="text-neutral-500">{dayText(event.date as string)}, {daysAwayText(daysAway)}</span></span>
                          <Button size="sm" loading={busy === l.id} disabled={!!busy} aria-label={`Link ${l.fileName} to ${event.name}`}
                            onClick={() => void run(l, `Linked to ${event.name}`, () => changeImportBatch(l, { event_id: eventNumber(event.id) }), true)}>
                            Link
                          </Button>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="mt-3 text-sm text-neutral-500">No event within 3 days of this date.</p>}
                </Card>
              );
            })}
          </>
        )}
      </div>
      {open && <LinkEventModal {...open} onClose={() => setOpen(null)} onSaved={() => { void load(); void reload(); }} />}
    </div>
  );
}
