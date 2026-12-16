import { useCallback, useEffect, useRef, useState } from 'react';
import { usePendingLoad } from '../../hooks/useLoadedMark';
import { Link } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { Archive, FileUp, Pencil, RotateCcw } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { IconButton } from '../common/IconButton';
import { DialogFooter, Modal } from '../common/Modal';
import { Missing } from '../common/Missing';
import { Pagination } from '../common/Pagination';
import { LoadError } from '../common/ErrorBanner';
import { HeaderWithInfo } from '../common/InfoTip';
import { COLUMN_HELP } from '../../constants/columnHelp';
import { ColGroup, cellClass, headClass, tableProps, type ColumnSpec } from '../common/tableColumns';
import { EditRowModal } from './ImportDialogs';
import { SchoolSearch } from './SchoolSearch';
import { useAppContext } from '../../context/useAppContext';
import { useConfirm } from '../../hooks/useConfirm';
import { fileHash, readActivityWorkbook } from '../../utils/activityImportFile';
import { matchRows, type MatchSchool } from '../../utils/activityImportMatch';
import { reviewAttachRows, type AttachReview } from '../../utils/attachRows';
import { parseVisitors, visitorRowMessage } from '../../utils/visitors';
import { loadErrorReason, writeErrorMessage } from '../../utils/writeErrors';
import { archiveActivity } from '../../services/activitiesService';
import { restoreItem } from '../../services/archiveService';
import {
  attachImportRows,
  changeImportActivity,
  changeImportRow,
  fetchArchivedSchoolsForMatching,
  fetchImportRows,
  removeVisitorName,
  setImportRowRemoved,
  type ImportBatch,
  type ImportedActivity,
  type ImportRow,
} from '../../services/importBatchesService';
import { ScrollRegion } from '../common/ScrollRegion';
import { formatCount } from '../../utils/numbers';

// The rows of an activity import (db/029): what each row said, which school it matched,
// its visitors and an optional name. Names are student data: only editors and admins
// can read import_rows (RLS), so viewers are shown the activities per school instead.

/** Row, School as typed (with its city and state), Matched school, Visitors, Name, Actions. */
const ROW_COLUMNS: ColumnSpec[] = [
  { kind: 'number', width: '4rem' }, 'primary', { kind: 'text', width: '15rem' }, { kind: 'number', width: '6.5rem' },
  { kind: 'text', width: '13rem' }, { kind: 'actions', width: '7rem' },
];
const PAGE = 25;

/** An import's saved rows, for editors. Each change goes to the database as one logged step. */
export function ImportRowsTable({ batch, version, onChanged, onCount }: {
  batch: ImportBatch;
  /** Changes when the import changed elsewhere on the page, so the rows are read again. */
  version: number;
  onChanged: () => void;
  onCount: (rows: number) => void;
}) {
  const { getSchoolById } = useAppContext();
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const [error, setError] = useState('');
  // Marks the page loaded for automated checks once this data is in (hooks/useLoadedMark).
  usePendingLoad(rows === null && !error);
  const [editing, setEditing] = useState<ImportRow | null>(null);
  const { confirm, dialog } = useConfirm();

  const load = useCallback(() => fetchImportRows(batch.id)
    .then((r) => { setRows(r); setError(''); onCount(r.length); })
    .catch((err: unknown) => setError(loadErrorReason(err))), [batch.id, onCount]);
  useEffect(() => { void load(); }, [load, version]);

  const run = async (done: string, failed: string, change: () => Promise<void>) => {
    try {
      await change();
    } catch (err) {
      toast.error(writeErrorMessage(err, failed), { duration: 6000 });
      return false;
    }
    toast.success(done);
    onChanged();
  };

  // Same look as the other tables (DataTable): grey header, 25 rows a page, nothing cut
  // off: long school names wrap.
  const [page, setPage] = useState(0);
  if (error) return <LoadError title="The rows couldn’t be loaded" message={error} onRetry={() => void load()} />;
  if (!rows) return <p className="text-sm text-neutral-500">Loading…</p>;
  if (!rows.length) return null;
  const current = Math.min(page, Math.max(1, Math.ceil(rows.length / PAGE)) - 1);
  const th = (i: number) => headClass(ROW_COLUMNS[i]);
  const td = (i: number) => `${cellClass(ROW_COLUMNS[i])} align-top text-sm break-words`;
  return (
    <>
      <ScrollRegion label="Rows" className="relative rounded-lg border border-neutral-100">
        <table {...tableProps(ROW_COLUMNS, 'divide-y divide-neutral-100')}>
          <ColGroup specs={ROW_COLUMNS} />
          <thead className="bg-neutral-50">
            <tr>
              <th className={th(0)}>Row</th>
              <th className={th(1)}><HeaderWithInfo label="School as typed" info={COLUMN_HELP.schoolAsTyped} /></th>
              <th className={th(2)}><HeaderWithInfo label="Matched school" info={COLUMN_HELP.matchedSchool} /></th>
              <th className={th(3)}><HeaderWithInfo label="Visitors" info={COLUMN_HELP.visitors} /></th>
              <th className={th(4)}>Name</th>
              <th className={th(5)}><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-neutral-50">
            {rows.slice(current * PAGE, (current + 1) * PAGE).map((r) => {
              const school = r.schoolId ? getSchoolById(r.schoolId) : undefined;
              return (
                <tr key={r.id} className={r.archived ? 'bg-neutral-50 text-neutral-400' : 'text-neutral-700 hover:bg-neutral-50'}>
                  <td className={`${td(0)} text-neutral-500`}>{r.rowNumber}</td>
                  <td className={td(1)}>
                    {r.schoolAsTyped || <Missing label="Blank" />}
                    {r.archived && <Badge className="ml-2">Removed</Badge>}
                    <p className="text-neutral-500">{[r.cityAsTyped, r.stateAsTyped].filter(Boolean).join(', ') || 'No city or state'}</p>
                  </td>
                  <td className={td(2)}>
                    {school ? <Link to={`/schools/${encodeURIComponent(school.id)}`} className="hover:text-siue-red hover:underline">{school.name}</Link>
                      : r.schoolId ? 'An archived school' : <Missing label="Not matched" />}
                  </td>
                  <td className={td(3)}>{r.visitors ?? 1}</td>
                  <td className={td(4)}>
                    {r.visitorName ? (
                      <div className="flex items-start justify-between gap-3">
                        <span className="min-w-0 break-words">{r.visitorName}</span>
                        <button
                          type="button"
                          className="shrink-0 text-xs text-neutral-500 hover:text-error underline"
                          onClick={() => confirm({
                            title: 'Remove this name?', confirmLabel: 'Remove name',
                            message: `Row ${r.rowNumber}: the name “${r.visitorName}” is blanked. The row, its school and its visitor count stay. This can’t be undone from the app.`,
                          }, () => run('Name removed', 'The name couldn’t be removed', () => removeVisitorName(r.id)))}
                        >
                          Remove name
                        </button>
                      </div>
                    ) : <Missing label="No name" />}
                  </td>
                  <td className={cellClass(ROW_COLUMNS[5])}>
                    {!batch.archived && (r.archived ? (
                      <IconButton icon={<RotateCcw size={15} />} label="Restore row" onClick={() => void run('Row restored', 'The row couldn’t be restored', () => setImportRowRemoved(r.id, false))} />
                    ) : (
                      <span className="inline-flex">
                        <IconButton icon={<Pencil size={15} />} label="Change row" onClick={() => setEditing(r)} />
                        <IconButton icon={<Archive size={15} />} label="Remove row" tone="danger" onClick={() => confirm({
                          title: 'Remove this row?', confirmLabel: 'Remove row',
                          message: `Row ${r.rowNumber}, ${r.schoolAsTyped}: its visitors are taken off the school’s activity, and the activity is archived if nothing else is left in it. Restore row puts it back.`,
                        }, () => run('Row removed', 'The row couldn’t be removed', () => setImportRowRemoved(r.id, true)))} />
                      </span>
                    ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </ScrollRegion>
      <Pagination pageIndex={current} pageSize={PAGE} total={rows.length} onPageChange={setPage} noun="rows" />
      {editing && (
        <EditRowModal
          title={`Change row ${editing.rowNumber}: ${editing.schoolAsTyped}`}
          schoolId={editing.schoolId} visitors={editing.visitors} blankAllowed
          onClose={() => setEditing(null)}
          onSave={async (schoolId, visitors) => { await changeImportRow(editing.id, schoolId, visitors); onChanged(); }}
        />
      )}
      {dialog}
    </>
  );
}

/** School, Visitors, Actions. */
const ACTIVITY_COLUMNS: ColumnSpec[] = ['primary', { kind: 'number', width: '8rem' }, 'actions'];

/**
 * The activities an import made, one per school: what viewers see, and what editors
 * change on imports saved before rows were kept (`editable`).
 */
export function ImportActivitiesTable({ batch, activities, editable, onChanged }: {
  batch: ImportBatch; activities: ImportedActivity[]; editable: boolean; onChanged: () => void;
}) {
  const { getSchoolById } = useAppContext();
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<ImportedActivity | null>(null);
  const { confirm, dialog } = useConfirm();
  const name = (a: ImportedActivity) => getSchoolById(a.schoolId)?.name ?? 'An archived school';
  const shown = (editable ? activities : activities.filter((a) => !a.archived))
    .map((a) => ({ a, name: name(a) })).sort((x, y) => x.name.localeCompare(y.name));
  const specs = editable ? ACTIVITY_COLUMNS : ACTIVITY_COLUMNS.slice(0, 2);
  const current = Math.min(page, Math.max(1, Math.ceil(shown.length / PAGE)) - 1);

  const run = async (done: string, change: () => Promise<void>) => {
    try {
      await change();
    } catch (err) {
      toast.error(writeErrorMessage(err, 'Nothing was changed'), { duration: 6000 });
      return false;
    }
    toast.success(done);
    onChanged();
  };
  if (!shown.length) return <p className="text-sm text-neutral-500">No activities are active.</p>;
  return (
    <>
      <ScrollRegion label="Activities" className="relative rounded-lg border border-neutral-100">
        <table {...tableProps(specs, 'divide-y divide-neutral-100')}>
          <ColGroup specs={specs} />
          <thead className="bg-neutral-50">
            <tr>
              <th className={headClass(specs[0])}>School</th>
              <th className={headClass(specs[1])}>Visitors</th>
              {editable && <th className={headClass(specs[2])}><span className="sr-only">Actions</span></th>}
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-neutral-50">
            {shown.slice(current * PAGE, (current + 1) * PAGE).map(({ a, name: school }) => (
              <tr key={a.id} className={a.archived ? 'bg-neutral-50 text-neutral-400' : 'text-neutral-700 hover:bg-neutral-50'}>
                <td className={`${cellClass(specs[0])} text-sm break-words`}>
                  {getSchoolById(a.schoolId)
                    ? <Link to={`/schools/${encodeURIComponent(a.schoolId)}`} className="hover:text-siue-red hover:underline">{school}</Link> : school}
                  {a.archived && <Badge className="ml-2">Removed</Badge>}
                </td>
                <td className={`${cellClass(specs[1])} text-sm`}>{a.visitors ?? <Missing label="Not recorded" />}</td>
                {editable && (
                  <td className={cellClass(specs[2])}>
                    {!batch.archived && (a.archived ? (
                      <IconButton icon={<RotateCcw size={15} />} label="Restore activity" onClick={() => void run('Activity restored', () => restoreItem('activity', a.id))} />
                    ) : (
                      <span className="inline-flex">
                        <IconButton icon={<Pencil size={15} />} label="Change activity" onClick={() => setEditing(a)} />
                        <IconButton icon={<Archive size={15} />} label="Remove activity" tone="danger" onClick={() => confirm({
                          title: 'Remove this activity?', confirmLabel: 'Remove activity',
                          message: `${school} leaves this import, its school page and the reports. Restore activity puts it back.`,
                        }, () => run('Activity removed', () => archiveActivity(a.id)))} />
                      </span>
                    ))}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
      <Pagination pageIndex={current} pageSize={PAGE} total={shown.length} onPageChange={setPage} noun="activities" />
      {editing && (
        <EditRowModal
          title={`Change the activity at ${name(editing)}`} schoolId={editing.schoolId} visitors={editing.visitors ?? null} blankAllowed={false}
          onClose={() => setEditing(null)}
          onSave={async (schoolId, visitors) => { await changeImportActivity(editing.id, schoolId, visitors ?? 1); onChanged(); }}
        />
      )}
      {dialog}
    </>
  );
}

/**
 * "Add rows from the original file", for an import saved before rows were kept. The file
 * must be the same one (its SHA-256 is checked here and again by the database). A row
 * whose school isn't certain waits for the editor to choose it or leave the row out
 * (audit A12). No activity is created.
 */
export function AttachRowsButton({ batch, activities, onDone }: { batch: ImportBatch; activities: ImportedActivity[]; onDone: () => void }) {
  const { state } = useAppContext();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<{ rows: AttachReview[]; schools: MatchSchool[] } | null>(null);
  // For the uncertain rows: the chosen school, or null for "leave this row out".
  const [answers, setAnswers] = useState<Record<number, string | null>>({});

  const onFile = async (file: File) => {
    setBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if ((await fileHash(bytes)) !== batch.fileHash) {
        toast.error(`That isn’t the file “${batch.fileName}” was imported from. Choose the original file, unchanged.`);
        return;
      }
      const read = readActivityWorkbook(XLSX.read(bytes, { type: 'array', raw: true }));
      if (!read.ok) {
        toast.error('No rows could be read from that file.');
        return;
      }
      const own = new Set(activities.map((a) => a.schoolId));
      const schools: MatchSchool[] = [
        ...state.schools.map((s) => ({ id: s.id, name: s.name, city: s.city, state: s.state })),
        ...await fetchArchivedSchoolsForMatching(),
      ];
      setAnswers({});
      setReview({ rows: reviewAttachRows(matchRows(read.rows, schools), own), schools: schools.filter((s) => own.has(s.id)) });
    } catch (err) {
      toast.error(writeErrorMessage(err, 'The file couldn’t be read'));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  const uncertain = review?.rows.filter((r) => !r.certain) ?? [];
  const unanswered = uncertain.filter((r) => !(r.row.row in answers)).length;
  const chosen = (r: AttachReview) => r.certain ?? answers[r.row.row] ?? null;
  const keep = review?.rows.filter((r) => chosen(r)) ?? [];
  // A Visitors value that can't be read is kept blank, and the rows are named (audit A15).
  // Not refused: the original import could only save after those rows were unticked.
  const problems = keep.map(({ row }) => visitorRowMessage(row.row, row.visitors ?? '')).filter(Boolean);

  const save = async () => {
    setBusy(true);
    try {
      const n = await attachImportRows(batch.id, batch.fileHash, keep.map((r) => ({
        rowNumber: r.row.row, schoolAsTyped: r.row.name, cityAsTyped: r.row.city, stateAsTyped: r.row.state, schoolId: chosen(r),
        visitors: parseVisitors(r.row.visitors ?? '').value, visitorName: r.row.visitorName?.trim() || null,
      })));
      toast.success(`Added ${n} row${n === 1 ? '' : 's'}`);
      setReview(null);
      onDone();
    } catch (err) {
      toast.error(writeErrorMessage(err, 'The rows couldn’t be added'), { duration: 6000 });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".xlsx,.xls,.csv"
        className="sr-only"
        aria-label={`Original file for ${batch.fileName}`}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); }}
      />
      <Button size="sm" variant="secondary" loading={busy && !review} onClick={() => input.current?.click()}>
        <FileUp size={14} /> Add rows from the original file
      </Button>
      {review && (
        <Modal open busy={busy} onClose={busy ? () => {} : () => setReview(null)} title="Check the schools before adding the rows" size="xl">
          <p className="text-sm text-neutral-700">
            <strong>{review.rows.length - uncertain.length}</strong> row{review.rows.length - uncertain.length === 1 ? ' names one of this import’s schools' : 's name one of this import’s schools'} exactly.{' '}
            {uncertain.length > 0 ? <><strong>{formatCount(uncertain.length)}</strong> {uncertain.length === 1 ? 'isn’t' : 'aren’t'} certain: choose a school, or leave the row out.</> : 'Nothing needs checking.'}
          </p>
          {uncertain.length > 0 && (
            <ul className="mt-4 divide-y divide-neutral-200 border-y border-neutral-200">
              {uncertain.map((r) => {
                const answer = answers[r.row.row];
                const answered = r.row.row in answers;
                const picked = answer ? review.schools.find((s) => s.id === answer) : undefined;
                const options = picked && !r.options.some((o) => o.id === picked.id) ? [...r.options, picked] : r.options;
                const set = (id: string | null) => setAnswers((a) => ({ ...a, [r.row.row]: id }));
                return (
                  <li key={r.row.row} className="py-3 text-sm">
                    <fieldset>
                      <legend className="text-neutral-800">
                        Row {r.row.row}: <strong>{r.row.name}</strong> <span className="text-neutral-500">({[r.row.city, r.row.state].filter(Boolean).join(', ') || 'no city or state'})</span>
                      </legend>
                      {options.map((s) => (
                        <label key={s.id} className="flex items-center gap-2 py-0.5">
                          <input type="radio" name={`attach-${r.row.row}`} className="accent-siue-red" checked={answer === s.id} onChange={() => set(s.id)} />
                          {s.name} <span className="text-neutral-500">({[s.city, s.state].filter(Boolean).join(', ')})</span>
                        </label>
                      ))}
                      <label className="flex items-center gap-2 py-0.5 text-neutral-600">
                        <input type="radio" name={`attach-${r.row.row}`} className="accent-siue-red" checked={answered && answer === null} onChange={() => set(null)} />
                        Leave this row out
                      </label>
                    </fieldset>
                    <SchoolSearch schools={review.schools} preferState={r.row.state} onPick={(s) => set(s.id)} />
                  </li>
                );
              })}
            </ul>
          )}
          {problems.length > 0 && (
            <p role="status" className="mt-3 text-sm text-neutral-700">
              {problems.slice(0, 3).join(' ')}{problems.length > 3 ? ` And ${problems.length - 3} more.` : ''} Saved without a visitor count.
            </p>
          )}
          <DialogFooter>
            {unanswered > 0 && <p className="mr-auto self-center text-sm text-neutral-600">{unanswered} row{unanswered === 1 ? '' : 's'} left to check</p>}
            <Button variant="ghost" onClick={() => setReview(null)} disabled={busy}>Cancel</Button>
            <Button onClick={() => void save()} loading={busy} pendingLabel="Saving…" disabled={unanswered > 0 || keep.length === 0}>Add {formatCount(keep.length)} row{keep.length === 1 ? '' : 's'}</Button>
          </DialogFooter>
        </Modal>
      )}
    </>
  );
}
