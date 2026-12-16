import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { usePendingLoad } from '../../hooks/useLoadedMark';
import { useDropzone } from 'react-dropzone';
import * as XLSX from 'xlsx';
import { todayDay } from '../../utils/activityDates';
import { AlertTriangle, Archive, CheckCircle, Download, Info, RotateCcw, Upload } from 'lucide-react';
import toast from 'react-hot-toast';
import { Card } from '../common/Card';
import { Button } from '../common/Button';
import { Select } from '../common/Select';
import { Badge } from '../common/Badge';
import { LoadError } from '../common/ErrorBanner';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { IconButton } from '../common/IconButton';
import { Pagination } from '../common/Pagination';
import { ArchivedMatchesPanel } from './ArchivedMatchesPanel';
import { SchoolSearch } from './SchoolSearch';
import { useAppContext } from '../../context/useAppContext';
import { useSiueStudents } from '../../context/useSiueStudents';
import { matchRows, type MatchSchool, type RowMatch, type RowOutcome } from '../../utils/activityImportMatch';
import { fileHash } from '../../utils/activityImportFile';
import {
  COMPLETE_TERM_NOTE,
  STUDENT_TYPE_LABELS,
  buildSiueStudentTemplate,
  parseStudentCount,
  parseStudentType,
  planSiueStudents,
  readSiueStudentWorkbook,
  type SiueFileRow,
} from '../../utils/siueStudentsFile';
import { COUNTS_ONLY_NOTE } from '../../utils/siueStudentHeaders';
import { defaultUploadTerm, studentCountText, studentsText } from '../../utils/siueStudents';
import { SIUE_TERMS } from '../../constants/reportSettings';
import { looksLikeSpreadsheet } from '../../utils/importParsing';
import { describeFileRejection, formatBytes, MAX_UPLOAD_BYTES } from '../../utils/helpers';
import type { ArchivedDecision, ArchivedMatch } from '../../utils/archivedMatches';
import { restoreItem } from '../../services/archiveService';
import { fetchArchivedSchoolsForMatching } from '../../services/importBatchesService';
import {
  archiveSiueStudentBatch,
  fetchSiueStudentBatchPage,
  findSiueStudentBatchesByHash,
  restoreSiueStudentBatch,
  saveSiueStudentBatch,
} from '../../services/siueStudentsService';
import type { SiueStudentBatch, SiueStudentTermUpload } from '../../types/siueStudents';
import { loadErrorReason, writeErrorMessage } from '../../utils/writeErrors';
import { ColGroup, cellClass, headClass, tableProps, type ColumnSpec } from '../common/tableColumns';
import { ScrollRegion } from '../common/ScrollRegion';
import { formatDate, formatDateTime } from '../../utils/dates';
import { formatCount } from '../../utils/numbers';

// Import → SIUE students: counts of current SIUE students by the high school they came
// from, for one term (db/033). An upload is the term's complete snapshot and replaces the
// term's current upload, which is kept as history. Matching reuses the activity import's
// rules (utils/activityImportMatch.ts); rows that aren't one of our schools are kept by
// name, so the saved total is the file's total. Counts only: a file with a student-level
// column is refused (utils/siueStudentHeaders.ts).

/** Use, Row, In the file, Saved as. */
const COLUMNS: ColumnSpec[] = [{ kind: 'text', width: '4.5rem' }, { kind: 'number', width: '4.5rem' }, { kind: 'text', width: '20rem' }, 'primary'];

type Group = Exclude<RowOutcome, 'header' | 'blank'>;
const GROUP_LABELS: Record<Group, string> = {
  matched: 'Matched',
  suggested: 'Suggested',
  not_k12: 'College or not K-12',
  not_found: 'Not found',
  not_a_school: 'Placeholder',
};
const GROUP_HELP: Record<Group, string> = {
  matched: 'Ticked. Untick any that are wrong: an unticked row is kept by name instead.',
  suggested: 'Uncertain: pick the right school, or leave it kept by name. Never picked for you.',
  not_k12: 'Colleges and online schools (usually transfers) aren\'t in our school list. Kept by name unless you pick a school.',
  not_found: 'No school matched. Search for it, or leave it kept by name (for example a school in another state).',
  not_a_school: 'Entries such as "Homeschool" or "Unknown". Kept by name, so the total still adds up.',
};
const KIND_LABELS = { college: 'college', not_in_list: 'not in our school list', placeholder: 'placeholder' } as const;

interface Preview {
  fileName: string;
  hash: string;
  term: string;
  rows: SiueFileRow[];
  hasTypeColumn: boolean;
  results: RowMatch[];
  schools: MatchSchool[];
  priorBatches: SiueStudentBatch[];
}

const placeLabel = (s: { city: string; state: string }) => [s.city, s.state].filter(Boolean).join(', ');
const when = (iso: string) => formatDate(iso);

function ReplacesNote({ upload }: { upload: SiueStudentTermUpload }) {
  return (
    <p className="flex items-start gap-2 text-sm text-neutral-800">
      <Info size={16} className="text-info shrink-0 mt-0.5" />
      <span>
        {upload.term} already has an upload: “{upload.fileName}”, {when(upload.createdAt)}{upload.createdBy ? ` by ${upload.createdBy}` : ''}.
        Saving this one replaces it. The earlier upload is kept as history and is never added in.
      </span>
    </p>
  );
}

/** Uploads per page in Recent uploads. */
const PER_PAGE = 10;

function RecentUploads({ refreshKey, onChanged }: { refreshKey: number; onChanged: () => void }) {
  const { data, error: countsError, refresh } = useSiueStudents();
  const [batches, setBatches] = useState<SiueStudentBatch[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // Marks the page loaded for automated checks once this data is in (hooks/useLoadedMark).
  usePendingLoad(batches === null && error === null);
  const [confirm, setConfirm] = useState<SiueStudentBatch | null>(null);
  const currentByTerm = useMemo(() => new Map((data?.uploads ?? []).map((u) => [u.term, u])), [data]);

  const load = useCallback(() => {
    fetchSiueStudentBatchPage(page, PER_PAGE)
      .then(({ batches: b, total: n }) => {
        if (!b.length && n > 0 && page > 0) { setPage(Math.ceil(n / PER_PAGE) - 1); return; }
        setBatches(b);
        setTotal(n);
        setError(null);
      })
      .catch((err: unknown) => setError(loadErrorReason(err)));
  }, [page]);
  useEffect(() => { load(); }, [load, refreshKey]);

  const status = (b: SiueStudentBatch) => {
    if (b.archived) return { badge: <Badge variant="default">Archived</Badge>, note: b.archivedAt ? `archived ${when(b.archivedAt)}${b.archivedBy ? ` by ${b.archivedBy}` : ''}` : 'archived' };
    const current = currentByTerm.get(b.term);
    if (current?.batchId === b.id) return { badge: <Badge variant="success">Current for {b.term}</Badge>, note: '' };
    return { badge: <Badge variant="info">Replaced</Badge>, note: current ? `replaced by the upload of ${when(current.createdAt)}` : 'replaced' };
  };

  const restore = async (b: SiueStudentBatch) => {
    try {
      await restoreSiueStudentBatch(b.id);
      toast.success(`Restored ${b.fileName}`);
      load();
      onChanged();
    } catch (err) {
      toast.error(writeErrorMessage(err, 'Couldn’t restore the upload'));
    }
  };

  const confirmIsCurrent = !!confirm && currentByTerm.get(confirm.term)?.batchId === confirm.id;
  return (
    <Card>
      <h2 className="text-lg font-semibold text-neutral-800">Recent uploads</h2>
      <p className="text-sm text-neutral-500 mt-1 mb-4">
        Each term’s figures come from its newest upload that isn’t archived (Current). Earlier uploads are kept as history.
        Archiving the current upload brings back the one before it; Restore undoes an archive.
      </p>
      {/* Which upload is current comes with the counts: without them every badge is a guess. */}
      {error || countsError ? (
        <LoadError title="Recent uploads couldn’t be loaded" message={error ?? countsError ?? ''} onRetry={() => { load(); void refresh(); }} />
      ) : batches === null ? (
        <p className="text-sm text-neutral-500">Loading…</p>
      ) : batches.length === 0 ? (
        <p className="text-sm text-neutral-500">No SIUE student uploads yet.</p>
      ) : (
        <ul className="divide-y divide-neutral-200">
          {batches.map((b) => {
            const s = status(b);
            return (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-neutral-800 break-words">
                    {b.term} · {b.fileName} <span className="ml-1 inline-block">{s.badge}</span>
                  </p>
                  <p className="text-xs text-neutral-500">
                    {b.rowCount} row{b.rowCount === 1 ? '' : 's'} · uploaded {formatDateTime(b.createdAt)}{b.createdBy ? ` by ${b.createdBy}` : ''}
                    {s.note ? ` · ${s.note}` : ''}
                  </p>
                </div>
                {b.archived ? (
                  <Button size="sm" variant="secondary" onClick={() => void restore(b)}>
                    <RotateCcw size={14} /> Restore
                  </Button>
                ) : (
                  <IconButton icon={<Archive size={15} />} label="Archive this upload" tone="danger" onClick={() => setConfirm(b)} />
                )}
              </li>
            );
          })}
        </ul>
      )}
      {batches !== null && !error && !countsError && (
        <Pagination pageIndex={page} pageSize={PER_PAGE} total={total} onPageChange={setPage} noun="uploads" flush />
      )}
      <ConfirmDialog
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title="Archive this upload?"
        message={confirm ? (confirmIsCurrent
          ? `${confirm.term}’s figures go back to its previous upload, if there is one, or to none. Nothing is deleted: Restore here brings this upload back.`
          : `“${confirm.fileName}” isn’t ${confirm.term}’s current upload, so no figures change. Nothing is deleted: Restore here brings it back.`) : ''}
        confirmLabel="Archive upload"
        variant="secondary"
        onConfirm={async () => {
          if (!confirm) return;
          try {
            await archiveSiueStudentBatch(confirm.id);
          } catch (err) {
            toast.error(writeErrorMessage(err, 'Couldn’t archive the upload'));
            throw err;
          }
          toast.success(`Archived ${confirm.fileName}`);
          load();
          onChanged();
        }}
      />
    </Card>
  );
}

export function SiueStudentImport() {
  const { state, reload } = useAppContext();
  const { data, refresh } = useSiueStudents();
  const today = todayDay();
  const [term, setTerm] = useState(() => defaultUploadTerm(today));
  const [preview, setPreview] = useState<Preview | null>(null);
  const [choices, setChoices] = useState<Record<number, string | null>>({});
  const [searching, setSearching] = useState<Record<number, boolean>>({});
  const [archivedDecisions, setArchivedDecisions] = useState<Record<string, ArchivedDecision>>({});
  const [repeatAcknowledged, setRepeatAcknowledged] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  // The file whose checks couldn't be loaded: Retry reads it again.
  const [checkError, setCheckError] = useState<{ file: File; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<{ term: string; students: number; fileName: string } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const currentUpload = (t: string) => data?.uploads.find((u) => u.term === t);
  const schoolById = useMemo(() => new Map((preview?.schools ?? []).map((s) => [s.id, s])), [preview]);

  const parseFile = (file: File) => {
    setParseError(null);
    setCheckError(null);
    setParsing(true);
    const reader = new FileReader();
    reader.onerror = () => {
      setParsing(false);
      setParseError(`We couldn't read "${file.name}". The file may be in use by another program — close it in Excel and try again.`);
    };
    reader.onload = async (e) => {
      try {
        const bytes = new Uint8Array(e.target?.result as ArrayBuffer);
        if (!file.name.toLowerCase().endsWith('.csv') && !looksLikeSpreadsheet(bytes)) {
          setParseError(`"${file.name}" doesn't look like a real Excel file, even though it's named like one. Try opening it in Excel and re-saving it as .xlsx, then upload again.`);
          return;
        }
        const read = readSiueStudentWorkbook(XLSX.read(bytes, { type: 'array', raw: true }));
        if (!read.ok) {
          setParseError(
            read.reason === 'student-level'
              ? `"${file.name}" has a column headed “${read.header.text}” (cell ${read.header.cell}). This upload takes counts only, never anything about a single student. Remove that column and upload again. Nothing was read or saved.`
              : read.reason === 'extra-column'
                ? `"${file.name}" has “${read.header.text}” in column ${read.column} (cell ${read.header.cell}). This upload takes columns A to F only: School name, City, State, Student count, Student type, CEEB code. Remove column ${read.column} and anything after it, then upload again. Nothing was read or saved.`
              : read.reason === 'unknown-header'
                ? `"${file.name}" has the heading “${read.header.text}” in column ${read.column} (cell ${read.header.cell}), which isn't that column's. The columns are A School name, B City, C State, D Student count, E Student type, F CEEB code. Fix the heading or move the column, then upload again. Nothing was read or saved.`
              : read.reason === 'no-sheets' ? `"${file.name}" has no sheets in it.` : `"${file.name}" has no schools in it.`
          );
          return;
        }

        // No preview without these two: rows would miss archived schools, and a repeated
        // file would go unnoticed.
        const hash = await fileHash(bytes);
        let archived: MatchSchool[];
        let priorBatches: SiueStudentBatch[];
        try {
          [archived, priorBatches] = await Promise.all([fetchArchivedSchoolsForMatching(), findSiueStudentBatchesByHash(hash)]);
        } catch (err) {
          console.error('Import checks failed:', err);
          setCheckError({ file, message: loadErrorReason(err) });
          return;
        }
        const schools: MatchSchool[] = [
          ...state.schools.map((s) => ({ id: s.id, name: s.name, city: s.city, state: s.state })),
          ...archived,
        ];
        const results = matchRows(read.rows.map(({ row, name, city, state: st }) => ({ row, name, city, state: st })), schools);

        // Matched rows start ticked; every other row starts kept by name.
        const initial: Record<number, string | null> = {};
        for (const r of results) initial[r.row] = r.outcome === 'matched' ? r.candidates[0]?.school.id ?? null : null;
        setChoices(initial);
        setSearching({});
        setArchivedDecisions({});
        setRepeatAcknowledged(false);
        setPreview({ fileName: file.name, hash, term, rows: read.rows, hasTypeColumn: read.hasTypeColumn, results, schools, priorBatches });
      } catch (err) {
        console.error('SIUE students parse failed:', err);
        setParseError(`We couldn't read "${file.name}". It may be damaged or not a real spreadsheet. Try re-saving it as .xlsx, then upload again.`);
      } finally {
        setParsing(false);
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const fileHintId = useId();
  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    accept: {
      'text/csv': ['.csv'],
      'application/vnd.ms-excel': ['.xls'],
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
    },
    maxFiles: 1,
    noKeyboard: true, // the file input takes Tab instead (audit E04)
    maxSize: MAX_UPLOAD_BYTES,
    disabled: parsing || !term,
    onDrop: (files) => { if (files[0]) parseFile(files[0]); },
    onDropRejected: (rejections) => {
      const message = describeFileRejection(rejections[0], 'a CSV or Excel file (.csv, .xlsx, .xls)');
      setParseError(message);
      toast.error(message);
    },
  });

  // A row whose chosen school is archived counts for that school only once the person
  // chooses Restore; otherwise it's kept by name.
  const archivedMatches: ArchivedMatch[] = useMemo(() => {
    const byKey = new Map<string, ArchivedMatch>();
    for (const [row, id] of Object.entries(choices)) {
      const s = id ? schoolById.get(id) : undefined;
      if (!s?.archived) continue;
      const key = `school:${s.id}`;
      const m = byKey.get(key) ?? { key, kind: 'school' as const, id: s.id, label: `${s.name} (${placeLabel(s)})`, rows: [] };
      m.rows.push(`Row ${row}`);
      byKey.set(key, m);
    }
    return [...byKey.values()];
  }, [choices, schoolById]);

  const usedSchool = useCallback(
    (row: number): string | null => {
      const id = choices[row];
      if (!id) return null;
      const s = schoolById.get(id);
      return !s?.archived || archivedDecisions[`school:${id}`] === 'restore' ? id : null;
    },
    [choices, schoolById, archivedDecisions]
  );

  const plan = useMemo(() => {
    if (!preview) return null;
    const outcomes = new Map(preview.results.map((r) => [r.row, r.outcome]));
    const used: Record<number, string | null> = {};
    for (const r of preview.rows) used[r.row] = usedSchool(r.row);
    return planSiueStudents({ rows: preview.rows, hasTypeColumn: preview.hasTypeColumn, outcomes, choices: used });
  }, [preview, usedSchool]);
  const fileRowByNumber = useMemo(() => new Map((preview?.rows ?? []).map((r) => [r.row, r])), [preview]);

  const repeatBlocked = !!preview?.priorBatches.length && !repeatAcknowledged;
  const atSchools = plan ? plan.counts.reduce((n, c) => n + c.studentCount, 0) : 0;
  const elsewhere = plan ? plan.other.reduce((n, c) => n + c.studentCount, 0) : 0;
  const schoolCount = plan ? new Set(plan.counts.map((c) => c.schoolId)).size : 0;

  const reset = () => {
    setPreview(null);
    setChoices({});
    setParseError(null);
  };

  const save = async () => {
    if (!preview || !plan || plan.problems.length || plan.savedTotal === 0) return;
    setSaving(true);
    try {
      for (const m of archivedMatches) {
        if (archivedDecisions[m.key] === 'restore' && plan.counts.some((c) => c.schoolId === m.id)) await restoreItem('school', m.id);
      }
      await saveSiueStudentBatch({
        term: preview.term,
        fileName: preview.fileName,
        fileHash: preview.hash,
        rowCount: preview.rows.length,
        counts: plan.counts,
        other: plan.other,
      });
      setSaved({ term: preview.term, students: plan.savedTotal, fileName: preview.fileName });
      toast.success(`Saved ${preview.term}`);
      reset();
      setRefreshKey((k) => k + 1);
      await Promise.all([refresh(), archivedMatches.length ? reload() : Promise.resolve()]);
    } catch (err) {
      console.error('SIUE students save failed:', err);
      toast.error(writeErrorMessage(err, 'Nothing was saved'));
    } finally {
      setSaving(false);
    }
  };

  const setChoice = (row: number, id: string | null) => setChoices((c) => ({ ...c, [row]: id }));
  const groups = (['matched', 'suggested', 'not_k12', 'not_found', 'not_a_school'] as const).map((outcome) => ({
    outcome,
    rows: (preview?.results ?? []).filter((r) => r.outcome === outcome),
  }));

  const rowDetail = (row: number) => {
    const f = fileRowByNumber.get(row);
    if (!f) return null;
    const count = parseStudentCount(f.count);
    const type = preview?.hasTypeColumn ? parseStudentType(f.type) : null;
    return (
      <p className="text-xs text-neutral-500 mt-0.5">
        {count.ok ? studentsText(count.value) : count.zero ? '0 students (skipped)' : <span className="text-error">{count.message}</span>}
        {preview?.hasTypeColumn && <> · {type ? STUDENT_TYPE_LABELS[type] : <span className="text-error">{f.type ? `type “${f.type}”?` : 'no type'}</span>}</>}
        {f.ceeb && <> · CEEB {f.ceeb}</>}
      </p>
    );
  };

  const savedAs = (r: RowMatch) => {
    const id = usedSchool(r.row);
    const s = id ? schoolById.get(id) : undefined;
    if (s) return <span>{s.name} <span className="text-neutral-500">({placeLabel(s)})</span>{s.archived && <Badge variant="default" className="ml-2">Archived</Badge>}</span>;
    const chosen = choices[r.row] ? schoolById.get(choices[r.row]!) : undefined;
    const kind = r.outcome === 'not_k12' ? 'college' : r.outcome === 'not_a_school' ? 'placeholder' : 'not_in_list';
    return (
      <span className="text-neutral-600">
        Kept by name ({KIND_LABELS[kind]})
        {chosen?.archived && <span className="text-neutral-500"> until {chosen.name} is restored</span>}
      </span>
    );
  };

  const termOptions = SIUE_TERMS.map((t) => ({ value: t.name, label: t.name }));
  const termUpload = currentUpload(term);
  const previewUpload = preview ? currentUpload(preview.term) : undefined;

  return (
    <div className="space-y-6">
      {!preview && (
        <Card>
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
            <div>
              <h2 className="text-lg font-semibold text-neutral-800">Upload SIUE student counts</h2>
              <p className="text-sm text-neutral-500 mt-1 max-w-2xl">
                How many current SIUE students came from each high school, for one term: school name, city, state and a student count,
                and optionally the student type (Freshman, Transfer or Other) and a CEEB code. Only editors and admins see these counts.
              </p>
            </div>
            <Button size="sm" variant="secondary" onClick={() => XLSX.writeFile(buildSiueStudentTemplate(), 'siue-students-template.xlsx')}>
              <Download size={14} /> Download template
            </Button>
          </div>

          <div className="mb-4 space-y-2 rounded-lg border border-info/30 bg-info/5 p-3">
            <p className="flex items-start gap-2 text-sm font-medium text-neutral-800">
              <Info size={16} className="text-info shrink-0 mt-0.5" /> {COMPLETE_TERM_NOTE}
            </p>
            <p className="ml-6 text-sm text-neutral-700">{COUNTS_ONLY_NOTE}</p>
          </div>

          {saved && (
            <p role="status" className="mb-4 flex items-center gap-2 text-sm text-success">
              <CheckCircle size={16} /> Saved {saved.term}: {studentsText(saved.students)} from “{saved.fileName}”. It’s the current upload for {saved.term}.
            </p>
          )}

          <div className="grid gap-4 sm:grid-cols-2 items-start mb-4">
            <Select
              id="siue-students-term"
              label="Term"
              required
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              options={termOptions}
            />
          </div>
          {termUpload && <div className="mb-4"><ReplacesNote upload={termUpload} /></div>}

          {checkError && (
            <div className="mb-4">
              <LoadError
                title={`“${checkError.file.name}” wasn’t opened: earlier uploads and archived schools couldn’t be checked`}
                message={checkError.message}
                onRetry={() => parseFile(checkError.file)}
              />
            </div>
          )}
          {parseError && (
            <div role="alert" className="mb-4 flex items-start gap-2 p-3 rounded-lg border border-error/30 bg-error/5 text-sm text-neutral-800">
              <AlertTriangle size={16} className="text-error shrink-0 mt-0.5" />
              <span>{parseError}</span>
            </div>
          )}

          <div
            {...getRootProps()}
            className={`drop-zone border-2 border-dashed rounded-lg p-6 sm:p-10 text-center transition-colors ${
              parsing
                ? 'border-neutral-200 bg-neutral-50 cursor-wait'
                : isDragActive
                  ? 'border-siue-red bg-red-50 cursor-pointer'
                  : 'border-neutral-300 hover:border-siue-red cursor-pointer'
            }`}
          >
            {/* The file input itself takes Tab, with its name and what it accepts (audit E04). */}
            <input {...getInputProps({ 'aria-label': 'Upload SIUE student counts', 'aria-describedby': fileHintId, tabIndex: 0, disabled: parsing })} />
            <Upload size={28} className="mx-auto mb-2 text-neutral-400" />
            <p className="text-sm font-medium text-neutral-700">{parsing ? 'Reading the file…' : 'Drag and drop the file, or click to browse'}</p>
            <p id={fileHintId} className="text-xs text-neutral-500 mt-1">
              .xlsx, .xls or .csv, up to {formatBytes(MAX_UPLOAD_BYTES)}. Columns: school name, city, state, student count, then optional type and CEEB code.
            </p>
          </div>
        </Card>
      )}

      {preview && plan && (
        <Card>
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
            <div className="min-w-0">
              <h2 className="text-lg font-semibold text-neutral-800 break-words">Preview: {preview.fileName}</h2>
              <p className="text-sm text-neutral-500 mt-1">SIUE students, {preview.term}. Nothing is saved until you choose Save.</p>
            </div>
            <Button size="sm" variant="ghost" onClick={reset} disabled={saving}>Cancel</Button>
          </div>

          <div className="mb-4 space-y-2 rounded-lg border border-info/30 bg-info/5 p-3">
            <p className="flex items-start gap-2 text-sm font-medium text-neutral-800">
              <Info size={16} className="text-info shrink-0 mt-0.5" /> {COMPLETE_TERM_NOTE}
            </p>
            {previewUpload && <ReplacesNote upload={previewUpload} />}
          </div>

          {preview.priorBatches.length > 0 && (
            <div role="alert" className="mb-4 p-3 rounded-lg border border-warning/40 bg-warning/10 text-sm text-neutral-800">
              <p className="font-medium flex items-center gap-2"><AlertTriangle size={16} className="text-warning" /> This file was uploaded before</p>
              <ul className="mt-1 ml-6 list-disc text-neutral-700">
                {preview.priorBatches.map((b) => (
                  <li key={b.id}>
                    {b.term}, {when(b.createdAt)}{b.createdBy ? ` by ${b.createdBy}` : ''}{b.archived ? ' (archived since)' : ''}
                  </li>
                ))}
              </ul>
              {!repeatAcknowledged && (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" onClick={() => setRepeatAcknowledged(true)}>Upload it anyway</Button>
                  <Button size="sm" variant="ghost" onClick={reset}>Cancel</Button>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-2 mb-6 text-sm">
            {groups.map((g) => (
              <a key={g.outcome} href={`#ss-${g.outcome}`} className="px-3 py-1.5 rounded-full bg-neutral-100 text-neutral-700 hover:bg-neutral-200">
                {GROUP_LABELS[g.outcome]} <strong>{formatCount(g.rows.length)}</strong>
              </a>
            ))}
          </div>

          <ArchivedMatchesPanel matches={archivedMatches} decisions={archivedDecisions} onChange={setArchivedDecisions} disabled={saving} />

          {groups.map(({ outcome, rows }) =>
            rows.length === 0 ? null : (
              <section key={outcome} id={`ss-${outcome}`} className="mb-6" aria-label={GROUP_LABELS[outcome]}>
                <h3 className="text-sm font-semibold text-neutral-800 mb-1">
                  {GROUP_LABELS[outcome]} <span className="font-normal text-neutral-500">({formatCount(rows.length)} {rows.length === 1 ? 'row' : 'rows'})</span>
                </h3>
                <p className="text-xs text-neutral-500 mb-2">{GROUP_HELP[outcome]}</p>
                <ScrollRegion label={GROUP_LABELS[outcome]}>
                  <table {...tableProps(COLUMNS, 'text-sm')}>
                    <ColGroup specs={COLUMNS} />
                    <thead className="bg-neutral-50">
                      <tr className="border-b border-neutral-200">
                        <th className={headClass(COLUMNS[0])}>School</th>
                        <th className={headClass(COLUMNS[1])}>Row</th>
                        <th className={headClass(COLUMNS[2])}>In the file</th>
                        <th className={headClass(COLUMNS[3])}>Saved as</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100">
                      {rows.map((r) => {
                        const top = r.candidates[0]?.school;
                        const chosen = choices[r.row];
                        const chosenSchool = chosen ? schoolById.get(chosen) : undefined;
                        return (
                          <tr key={r.row} className="align-top">
                            <td className={cellClass(COLUMNS[0])}>
                              <input
                                type="checkbox"
                                aria-label={`Count row ${r.row} for a school in our list`}
                                checked={!!usedSchool(r.row)}
                                disabled={!chosen || (chosenSchool?.archived ?? false) || saving}
                                onChange={(e) => setChoice(r.row, e.target.checked ? chosen ?? null : null)}
                                className="accent-siue-red"
                              />
                            </td>
                            <td className={`${cellClass(COLUMNS[1])} text-neutral-500`}>{r.row}</td>
                            <td className={`${cellClass(COLUMNS[2])} break-words`}>
                              {r.name || <span className="text-neutral-400">(no name)</span>} <span className="text-neutral-500">({placeLabel(r) || 'no city or state'})</span>
                              {rowDetail(r.row)}
                            </td>
                            <td className={`${cellClass(COLUMNS[3])} break-words`}>
                              {outcome === 'matched' && (
                                <>
                                  {chosen ? savedAs(r) : (
                                    <>
                                      {savedAs(r)}
                                      <button type="button" className="block mt-1 text-xs text-info hover:underline" onClick={() => setChoice(r.row, top?.id ?? null)}>
                                        Use {top?.name} ({top && placeLabel(top)})
                                      </button>
                                    </>
                                  )}
                                  {!r.identical && <Badge variant="info" className="ml-2">Worded differently</Badge>}
                                </>
                              )}
                              {outcome === 'suggested' && (
                                <fieldset>
                                  <legend className="sr-only">School for row {r.row}</legend>
                                  <p className="text-xs text-neutral-500 mb-1">{r.reasons.join(' · ')}</p>
                                  {r.candidates.map((c) => (
                                    <label key={c.school.id} className="flex items-center gap-2 py-0.5">
                                      <input type="radio" name={`ss-row-${r.row}`} className="accent-siue-red" checked={chosen === c.school.id} onChange={() => setChoice(r.row, c.school.id)} disabled={saving} />
                                      <span>
                                        {c.school.name} <span className="text-neutral-500">({placeLabel(c.school)})</span>
                                        {c.school.archived && <Badge variant="default" className="ml-2">Archived</Badge>}
                                      </span>
                                    </label>
                                  ))}
                                  <label className="flex items-center gap-2 py-0.5">
                                    <input type="radio" name={`ss-row-${r.row}`} className="accent-siue-red" checked={!chosen} onChange={() => setChoice(r.row, null)} disabled={saving} />
                                    <span className="text-neutral-600">Keep by name</span>
                                  </label>
                                  {chosen && !r.candidates.some((c) => c.school.id === chosen) && <p className="mt-1">{savedAs(r)}</p>}
                                </fieldset>
                              )}
                              {(outcome === 'not_k12' || outcome === 'not_found' || outcome === 'not_a_school') && (
                                <span>
                                  {savedAs(r)}
                                  {chosen && <button type="button" className="ml-2 text-xs text-info hover:underline" onClick={() => setChoice(r.row, null)}>Clear</button>}
                                </span>
                              )}
                              {outcome !== 'matched' && (
                                searching[r.row] || outcome === 'not_found' ? (
                                  <SchoolSearch schools={preview.schools} preferState={r.state} onPick={(s) => setChoice(r.row, s.id)} />
                                ) : (
                                  <button type="button" className="block mt-1 text-xs text-info hover:underline" onClick={() => setSearching((x) => ({ ...x, [r.row]: true }))}>
                                    Search for a school in our list
                                  </button>
                                )
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </ScrollRegion>
              </section>
            )
          )}

          {plan.zeroRows.length > 0 && (
            <p className="mb-4 text-sm text-neutral-600">
              {plan.zeroRows.length === 1 ? 'Row' : 'Rows'} {plan.zeroRows.join(', ')} {plan.zeroRows.length === 1 ? 'has' : 'have'} a count of 0: nothing to store, skipped.
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-neutral-200">
            <p className="text-sm text-neutral-700">
              <strong>{studentsText(plan.savedTotal)}</strong> in {preview.term}: {studentCountText(atSchools)} from {schoolCount} school{schoolCount === 1 ? '' : 's'} in our list,
              {' '}{studentCountText(elsewhere)} from {formatCount(plan.other.length)} other{plan.other.length === 1 ? '' : 's'} kept by name.
            </p>
            {plan.problems.length > 0 && (
              <div role="alert" className="w-full text-sm text-error">
                <p>Fix {plan.problems.length === 1 ? 'this row' : 'these rows'} in the file and upload it again. Counts must be whole numbers of at least 1.</p>
                <ul className="mt-1 ml-5 list-disc">
                  {plan.problems.slice(0, 20).map((p) => <li key={p.row}>Row {p.row}: {p.message}</li>)}
                  {plan.problems.length > 20 && <li>and {plan.problems.length - 20} more</li>}
                </ul>
              </div>
            )}
            <div className="flex gap-2">
              <Button variant="ghost" onClick={reset} disabled={saving}>Cancel</Button>
              <Button
                onClick={() => void save()}
                loading={saving}
                pendingLabel="Saving…"
                // Without the current uploads it couldn't say that this one replaces another.
                disabled={saving || !data || plan.savedTotal === 0 || plan.problems.length > 0 || repeatBlocked}
              >
                {previewUpload ? `Save and replace ${preview.term}` : `Save ${preview.term}`}
              </Button>
            </div>
          </div>
        </Card>
      )}

      <RecentUploads refreshKey={refreshKey} onChanged={() => { void refresh(); }} />
    </div>
  );
}
