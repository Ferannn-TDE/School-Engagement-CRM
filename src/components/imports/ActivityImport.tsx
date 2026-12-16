import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { usePendingLoad } from '../../hooks/useLoadedMark';
import { Link } from 'react-router-dom';
import { useDropzone } from 'react-dropzone';
import * as XLSX from 'xlsx';
import { AlertTriangle, CheckCircle, Download, Upload } from 'lucide-react';
import toast from 'react-hot-toast';
import { Card } from '../common/Card';
import { Button } from '../common/Button';
import { Input } from '../common/Input';
import { Select } from '../common/Select';
import { Badge } from '../common/Badge';
import { LoadError } from '../common/ErrorBanner';
import { ArchivedMatchesPanel } from './ArchivedMatchesPanel';
import { useAppContext } from '../../context/useAppContext';
import {
  hasSchoolRows,
  matchRows,
  type MatchSchool,
  type RowMatch,
  type RowOutcome,
} from '../../utils/activityImportMatch';
import { buildActivityTemplate, fileHash, planActivities, readActivityWorkbook } from '../../utils/activityImportFile';
import { looksLikeSpreadsheet } from '../../utils/importParsing';
import { parseVisitors, visitorRowMessage, visitorsLabel } from '../../utils/visitors';
import { EventPicker, NEW_EVENT } from '../events/EventPicker';
import { SimilarEvents } from './ImportDialogs';
import { SchoolSearch } from './SchoolSearch';
import { IMPORT_ACTIVITY_TYPES } from '../../constants';
import { specifyError } from '../../utils/labels';
import { MAX, textProblem } from '../../utils/formRules';
import { useUrlState } from '../../hooks/useUrlState';
import { activityDateError, EARLIEST_DAY, futureDateNote, latestActivityDay, todayDay } from '../../utils/activityDates';
import { describeFileRejection, formatBytes, MAX_UPLOAD_BYTES } from '../../utils/helpers';
import type { ArchivedDecision, ArchivedMatch } from '../../utils/archivedMatches';
import { restoreItem } from '../../services/archiveService';
import {
  createImportBatch,
  fetchArchivedSchoolsForMatching,
  fetchImportBatch,
  findImportBatchesByHash,
  type ImportBatch,
} from '../../services/importBatchesService';
import { isNoAnswer, loadErrorReason, writeErrorMessage } from '../../utils/writeErrors';
import { ColGroup, cellClass, headClass, tableProps, type ColumnSpec } from '../common/tableColumns';
import { ScrollRegion } from '../common/ScrollRegion';
import { formatDate } from '../../utils/dates';
import { formatCount } from '../../utils/numbers';

/** Use, Row, In the file, School. */
const MATCH_COLUMNS: ColumnSpec[] = [{ kind: 'text', width: '4.5rem' }, { kind: 'number', width: '4.5rem' }, { kind: 'text', width: '20rem' }, 'primary'];

// Import → Import Activities: a list of schools (the client's template, e.g. the
// attendees of an event) becomes one activity per school, all with the details chosen
// here, saved as one batch that can be archived as a whole (db/022). Matching rules:
// utils/activityImportMatch.ts. Nothing is saved until "Save"; uncertain matches are
// never picked for the user, schools are never created, archived schools are never
// restored without asking.

const OUTCOME_LABELS: Record<Exclude<RowOutcome, 'header' | 'blank' | 'not_a_school'>, string> = {
  matched: 'Matched',
  suggested: 'Suggested',
  not_k12: 'Not a K-12 school',
  not_found: 'Not found',
};

interface Details {
  activityType: string;
  /** The "Please specify" text when activityType is 'other' (db/030). */
  activityTypeOther: string;
  date: string;
  description: string;
  eventId: string;
  /** Whether "Which event is this list from?" was answered; "No event" is an answer. */
  eventAnswered: boolean;
  /** The name typed for "Other: type an event name" (eventId is NEW_EVENT). */
  newEventName: string;
}

interface Preview {
  fileName: string;
  hash: string;
  results: RowMatch[];
  schools: MatchSchool[];
  /** Earlier uploads of a file with the same bytes. */
  priorBatches: ImportBatch[];
}

const placeLabel = (s: { city: string; state: string }) => [s.city, s.state].filter(Boolean).join(', ');

export function ActivityImport() {
  const { state, reload } = useAppContext();
  const today = todayDay();
  const [details, setDetails] = useState<Details>({ activityType: 'event_participation', activityTypeOther: '', date: '', description: '', eventId: '', eventAnswered: false, newEventName: '' });
  // ?replace=<id>: a corrected file for an earlier import (its page's "Replace with a
  // corrected file"). The details start as that import's, and saving rolls it back.
  const [replaceId, setReplaceId] = useUrlState('replace');
  const [replacing, setReplacing] = useState<ImportBatch | null>(null);
  const [replaceError, setReplaceError] = useState('');
  // Marks the page loaded for automated checks once this data is in (hooks/useLoadedMark).
  usePendingLoad(!!replaceId && replacing?.id !== replaceId && !replaceError);
  const [replaceTry, setReplaceTry] = useState(0);
  useEffect(() => {
    if (!replaceId) return;
    let live = true;
    fetchImportBatch(replaceId)
      .then((b) => {
        if (!live) return;
        if (!b || b.archived) { setReplaceError('That import was rolled back or no longer exists, so it can’t be replaced.'); return; }
        setReplaceError('');
        setReplacing(b);
        setDetails({ activityType: b.activityType, activityTypeOther: b.activityTypeOther ?? '', date: b.activityDate, description: b.description, eventId: b.eventId ?? '', eventAnswered: true, newEventName: '' });
      })
      .catch((err: unknown) => { if (live) setReplaceError(loadErrorReason(err)); });
    return () => { live = false; };
  }, [replaceId, replaceTry]);
  const waitingForReplaced = !!replaceId && replacing?.id !== replaceId;
  const [preview, setPreview] = useState<Preview | null>(null);
  const [choices, setChoices] = useState<Record<number, string | null>>({});
  const [searching, setSearching] = useState<Record<number, boolean>>({});
  const [archivedDecisions, setArchivedDecisions] = useState<Record<string, ArchivedDecision>>({});
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  // The file whose checks couldn't be loaded: Retry reads it again.
  const [checkError, setCheckError] = useState<{ file: File; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<{ activities: number; rows: number; fileName: string; importId: string; replaced: boolean } | null>(null);

  // From 2000 to 2 years ahead: a list of people coming to tomorrow's event can be
  // imported now, and counts once the day comes (utils/activityDates).
  const latestDay = latestActivityDay();
  const dateError = activityDateError(details.date);
  const isFuture = !!details.date && !dateError && details.date > today;
  const otherError = details.activityType === 'other'
    ? specifyError(details.activityType, details.activityTypeOther) || textProblem(details.activityTypeOther, '"Please specify"', { max: MAX.other })
    : '';
  const descriptionError = textProblem(details.description, 'Description', { max: MAX.description });
  // "Other: type an event name": the name is required, and events with a close name are
  // offered first so the same event isn't made twice.
  const typingEvent = details.eventId === NEW_EVENT;
  const attendance = details.activityType === 'event_participation';
  const newEventError = typingEvent ? textProblem(details.newEventName, 'The event name', { required: true, max: MAX.name }) : '';
  const detailsReady = !!details.activityType && !dateError && !otherError && !descriptionError && !newEventError
    && (details.eventAnswered || details.activityType !== 'event_participation') && !waitingForReplaced;

  const schoolById = useMemo(() => new Map((preview?.schools ?? []).map((s) => [s.id, s])), [preview]);

  // A school that already has an activity with this date, type and event.
  const duplicateOf = useCallback(
    (schoolId: string) =>
      state.activities.find(
        (a) =>
          a.schoolId === schoolId &&
          a.date.slice(0, 10) === details.date &&
          a.activityType === details.activityType &&
          (a.eventId ?? '') === details.eventId &&
          // The import being replaced goes when this one is saved.
          a.importBatchId !== replacing?.id
      ),
    [state.activities, details, replacing]
  );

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
        const isCsv = file.name.toLowerCase().endsWith('.csv');
        if (!isCsv && !looksLikeSpreadsheet(bytes)) {
          setParsing(false);
          setParseError(`"${file.name}" doesn't look like a real Excel file, even though it's named like one. Try opening it in Excel and re-saving it as .xlsx, then upload again.`);
          return;
        }
        const read = readActivityWorkbook(XLSX.read(bytes, { type: 'array', raw: true }));
        if (!read.ok) {
          setParsing(false);
          setParseError(read.reason === 'no-sheets' ? `"${file.name}" has no sheets in it.` : `"${file.name}" has no schools in it.`);
          return;
        }

        // No preview without these two: rows would miss archived schools, and a repeated
        // file would go unnoticed.
        const hash = await fileHash(bytes);
        let archived: MatchSchool[];
        let priorBatches: ImportBatch[];
        try {
          [archived, priorBatches] = await Promise.all([fetchArchivedSchoolsForMatching(), findImportBatchesByHash(hash)]);
        } catch (err) {
          console.error('Import checks failed:', err);
          setCheckError({ file, message: loadErrorReason(err) });
          return;
        }
        const schools: MatchSchool[] = [
          ...state.schools.map((s) => ({ id: s.id, name: s.name, city: s.city, state: s.state })),
          ...archived,
        ];
        const results = matchRows(read.rows, schools);
        if (!hasSchoolRows(results)) {
          setParsing(false);
          setParseError(`"${file.name}" has only a header row. Add one school per row under it, then upload again.`);
          return;
        }

        // Matched rows start ticked, unless the school already has this activity.
        // Every other outcome starts unticked: the person picks or skips.
        const initial: Record<number, string | null> = {};
        for (const r of results) {
          const top = r.candidates[0]?.school;
          initial[r.row] = r.outcome === 'matched' && top && !duplicateOf(top.id) ? top.id : null;
        }
        setChoices(initial);
        setSearching({});
        setArchivedDecisions({});
        setPreview({ fileName: file.name, hash, results, schools, priorBatches });
      } catch (err) {
        console.error('Activity import parse failed:', err);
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
    disabled: parsing || !detailsReady,
    onDrop: (files) => { if (files[0]) parseFile(files[0]); },
    onDropRejected: (rejections) => {
      const message = describeFileRejection(rejections[0], 'a CSV or Excel file (.csv, .xlsx, .xls)');
      setParseError(message);
      toast.error(message);
    },
  });

  // Rows whose chosen school is archived count only once the person chooses Restore.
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

  const isUsed = useCallback(
    (row: number) => {
      const id = choices[row];
      if (!id) return false;
      const s = schoolById.get(id);
      return !s?.archived || archivedDecisions[`school:${id}`] === 'restore';
    },
    [choices, schoolById, archivedDecisions]
  );

  // The optional Visitors column, read for the rows that will be saved. A bad value
  // (0, negative, text) blocks saving until the file is fixed: guessing could miscount.
  const visitorsByRow = useMemo(() => {
    const m = new Map<number, ReturnType<typeof parseVisitors>>();
    for (const r of preview?.results ?? []) m.set(r.row, parseVisitors(r.visitors ?? ''));
    return m;
  }, [preview]);
  const visitorErrorRows = (preview?.results ?? []).filter((r) => isUsed(r.row) && visitorsByRow.get(r.row)?.error);
  const plan = useMemo(
    () => planActivities((preview?.results ?? []).map((r) => ({
      row: r.row,
      schoolId: isUsed(r.row) ? choices[r.row] : null,
      visitors: visitorsByRow.get(r.row)?.value ?? null,
    }))),
    [preview, choices, isUsed, visitorsByRow]
  );
  const totalVisitors = plan.reduce((n, p) => n + p.attendeeCount, 0);
  const usedRows = plan.reduce((n, p) => n + p.rows.length, 0);
  // The same file can't count twice (db/041): only the import being replaced may have it.
  const alreadyLive = preview?.priorBatches.find((b) => !b.archived && b.id !== replacing?.id);

  const reset = () => {
    setPreview(null);
    setChoices({});
    setParseError(null);
  };

  const save = async () => {
    if (!preview || !plan.length) return;
    setSaving(true);
    try {
      for (const m of archivedMatches) {
        if (archivedDecisions[m.key] === 'restore' && plan.some((p) => p.schoolId === m.id)) {
          await restoreItem('school', m.id);
        }
      }
      // The event, the import, its activities and rows, and the rollback of the import it
      // replaces are one step in the database: all of it is saved, or none (audit A06).
      const importId = await createImportBatch({
        fileName: preview.fileName,
        fileHash: preview.hash,
        rowCount: preview.results.filter((r) => r.outcome !== 'header' && r.outcome !== 'blank').length,
        activityType: details.activityType,
        activityTypeOther: details.activityType === 'other' ? details.activityTypeOther.trim() : undefined,
        activityDate: details.date,
        description: details.description.trim(),
        eventId: typingEvent ? undefined : details.eventId || undefined,
        newEventName: typingEvent ? details.newEventName.trim() : undefined,
        replaces: replacing?.id,
        activities: plan,
        // The rows behind the activities (db/029), so the batch can be previewed later.
        rows: (preview.results ?? []).filter((r) => isUsed(r.row)).map((r) => ({
          rowNumber: r.row,
          schoolAsTyped: r.name,
          cityAsTyped: r.city,
          stateAsTyped: r.state,
          schoolId: choices[r.row] ?? null,
          visitors: visitorsByRow.get(r.row)?.value ?? null,
          visitorName: r.visitorName?.trim() || null,
        })),
      });
      setSaved({ activities: plan.length, rows: usedRows, fileName: preview.fileName, importId, replaced: !!replacing });
      // The next file is another list: ask which event it's from again.
      setDetails((d) => ({ ...d, eventId: '', eventAnswered: false, newEventName: '' }));
      setReplacing(null);
      setReplaceId('');
      toast.success(`Saved ${formatCount(plan.length)} activit${plan.length === 1 ? 'y' : 'ies'}`);
      reset();
      await reload();
    } catch (err) {
      console.error('Activity import save failed:', err);
      toast.error(isNoAnswer(err)
        ? 'The connection dropped before the database answered, so this may or may not have been saved. Look for it on the Imports page before you try again.'
        // Already there: from a colleague, or from this save when the browser sent it twice.
        : writeErrorMessage(err, (err as { code?: string }).code === '23505' ? 'Not saved again' : 'Nothing was saved'), { duration: 7000 });
    } finally {
      setSaving(false);
    }
  };

  const setChoice = (row: number, id: string | null) => setChoices((c) => ({ ...c, [row]: id }));

  const groups = (['matched', 'suggested', 'not_k12', 'not_found'] as const).map((outcome) => ({
    outcome,
    rows: (preview?.results ?? []).filter((r) => r.outcome === outcome),
  }));
  const skippedRows = (preview?.results ?? []).filter((r) => r.outcome === 'not_a_school' || r.outcome === 'header');

  const renderChosen = (r: RowMatch) => {
    const id = choices[r.row];
    const s = id ? schoolById.get(id) : undefined;
    if (!s) return <span className="text-neutral-400">Skipped</span>;
    const dup = duplicateOf(s.id);
    return (
      <span>
        {s.name} <span className="text-neutral-500">({placeLabel(s)})</span>
        {s.archived && <Badge variant="default" className="ml-2">Archived</Badge>}
        {dup && <Badge variant="warning" className="ml-2">Possible duplicate</Badge>}
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {!preview && (
        <Card>
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
            <div>
              <h2 className="text-lg font-semibold text-neutral-800">Import activities from a list of schools</h2>
              <p className="text-sm text-neutral-500 mt-1 max-w-2xl">
                One row per attendee: school name, city, state, and optionally Visitors. Each school becomes one activity with
                the details below; a school listed several times gets one activity, and its rows are added up as its visitor count.
                A row counts as one visitor unless its Visitors column gives a number.
              </p>
            </div>
            <Button size="sm" variant="secondary" onClick={() => XLSX.writeFile(buildActivityTemplate(), 'activity-import-template.xlsx')}>
              <Download size={14} /> Download template
            </Button>
          </div>

          {replaceId && (replaceError ? (
            <div className="mb-4"><LoadError title="The import to replace couldn’t be opened" message={replaceError} onRetry={() => setReplaceTry((n) => n + 1)} /></div>
          ) : replacing && (
            <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-neutral-800">
              <p>You’re replacing <strong>{replacing.fileName}</strong>, imported {formatDate(replacing.createdAt)}. Check the details, upload the corrected file and save: the old import is rolled back in the same step.</p>
              <Button size="sm" variant="ghost" onClick={() => { setReplacing(null); setReplaceId(''); }}>Import as a new list instead</Button>
            </div>
          ))}

          {saved && (
            <p role="status" className="mb-4 flex items-center gap-2 text-sm text-success">
              <CheckCircle size={16} /> Saved {saved.activities} activit{saved.activities === 1 ? 'y' : 'ies'} from {saved.rows} row{saved.rows === 1 ? '' : 's'} of “{saved.fileName}”. {saved.replaced ? 'The import it corrects was rolled back. ' : ''}<Link to={`/imports/${saved.importId}`} className="font-medium underline">See this import</Link>
            </p>
          )}

          {/* Type, date, event and description: the same size, an even 2×2 grid. */}
          <div className="grid gap-4 sm:grid-cols-2 items-start mb-4">
            <Select
              label="Activity type"
              required
              value={details.activityType}
              onChange={(e) => setDetails((d) => ({ ...d, activityType: e.target.value }))}
              options={Object.entries(IMPORT_ACTIVITY_TYPES).map(([value, label]) => ({ value, label }))}
            />
            <Input
              label="Date"
              type="date"
              required
              min={EARLIEST_DAY}
              max={latestDay}
              value={details.date}
              error={details.date ? dateError || undefined : undefined}
              helpText={isFuture ? futureDateNote(details.date) : undefined}
              onChange={(e) => setDetails((d) => ({ ...d, date: e.target.value }))}
            />
            <EventPicker
              id="activity-import-event"
              label={attendance ? 'Which event is this list from?' : 'Linked event'}
              optional={!attendance}
              value={details.eventId}
              near={details.date}
              placeholder={attendance && !details.eventAnswered ? 'Choose an event, or “No event”' : undefined}
              linkableOnly
              allowCreate
              allowTypedName
              onChange={(eventId, ev) => {
                const evDay = ev?.date?.slice(0, 10);
                setDetails((d) => ({ ...d, eventId, eventAnswered: true, date: !d.date && evDay && evDay <= latestDay ? evDay : d.date }));
              }}
            />
            <Input
              label="Description"
              optional
              value={details.description}
              error={descriptionError || undefined}
              onChange={(e) => setDetails((d) => ({ ...d, description: e.target.value }))}
              placeholder="e.g. Students attended Engineering Day"
            />
          </div>
          {/* Other: "Please specify" is required, full width under the 2×2 grid (db/030). */}
          {details.activityType === 'other' && (
            <div className="mb-4">
              <Input
                id="activity-import-type-other"
                label="Please specify"
                required
                placeholder="What kind of activity was it?"
                value={details.activityTypeOther}
                error={otherError || undefined}
                onChange={(e) => setDetails((d) => ({ ...d, activityTypeOther: e.target.value }))}
              />
            </div>
          )}
          {typingEvent && (
            <div className="mb-4 space-y-2">
              <Input
                id="activity-import-new-event"
                label="New event name"
                required
                placeholder="e.g. Alumni panel"
                helpText={`Saved with the import as an event on ${details.date ? formatDate(details.date) : 'the batch date'}, type Not set, marked “Added from an import”.`}
                value={details.newEventName}
                error={details.newEventName ? newEventError || undefined : undefined}
                onChange={(e) => setDetails((d) => ({ ...d, newEventName: e.target.value }))}
              />
              <SimilarEvents name={details.newEventName} day={details.date} onUse={(eventId) => setDetails((d) => ({ ...d, eventId, newEventName: '' }))} />
            </div>
          )}

          {checkError && detailsReady && (
            <div className="mb-4">
              <LoadError
                title={`“${checkError.file.name}” wasn’t opened: earlier imports and archived schools couldn’t be checked`}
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
            className={`drop-zone border-2 border-dashed rounded-lg p-10 text-center transition-colors ${
              !detailsReady
                ? 'border-neutral-200 bg-neutral-50 cursor-not-allowed'
                : parsing
                  ? 'border-neutral-200 bg-neutral-50 cursor-wait'
                  : isDragActive
                    ? 'border-siue-red bg-red-50 cursor-pointer'
                    : 'border-neutral-300 hover:border-siue-red cursor-pointer'
            }`}
          >
            {/* The file input itself takes Tab, with its name and what it accepts (audit E04). */}
            <input {...getInputProps({ 'aria-label': 'Upload a list of schools', 'aria-describedby': fileHintId, tabIndex: 0, disabled: parsing || !detailsReady })} />
            <Upload size={28} className="mx-auto mb-2 text-neutral-400" />
            <p className="text-sm font-medium text-neutral-700">
              {!detailsReady ? (otherError ? 'Fill in “Please specify” for Other first' : newEventError ? 'Type the new event’s name first' : descriptionError ? 'Shorten the description first' : dateError ? 'Choose the activity type and date first' : 'Say which event this list is from first') : parsing ? 'Reading the file…' : 'Drag and drop the list, or click to browse'}
            </p>
            <p id={fileHintId} className="text-xs text-neutral-500 mt-1">
              .xlsx, .xls or .csv, up to {formatBytes(MAX_UPLOAD_BYTES)}. Columns: school name, city, state, with or without a header.
            </p>
          </div>
        </Card>
      )}

      {preview && (
        <Card>
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
            <div>
              <h2 className="text-lg font-semibold text-neutral-800">Preview: {preview.fileName}</h2>
              <p className="text-sm text-neutral-500 mt-1">
                {details.activityType === 'other' ? details.activityTypeOther.trim() : IMPORT_ACTIVITY_TYPES[details.activityType]} on {formatDate(details.date)}
                {details.eventId && ` · ${typingEvent ? `${details.newEventName.trim()} (new event)` : state.events.find((e) => e.id === details.eventId)?.name ?? ''}`}. Nothing is saved until you choose Save.
              </p>
            </div>
            <Button size="sm" variant="ghost" onClick={reset} disabled={saving}>Cancel</Button>
          </div>

          {alreadyLive ? (
            <div role="alert" className="mb-4 p-3 rounded-lg border border-error/30 bg-error/5 text-sm text-neutral-800">
              <p className="font-medium flex items-center gap-2"><AlertTriangle size={16} className="text-error" /> This file is already imported</p>
              <p className="mt-1">
                {alreadyLive.createdBy ?? 'Someone'} imported it on {formatDate(alreadyLive.createdAt)}, dated {formatDate(alreadyLive.activityDate)}. A file can only count once:{' '}
                <Link to={`/imports/${alreadyLive.id}`} className="font-medium text-siue-red hover:underline">open that import</Link> to edit it, replace it or roll it back.
              </p>
            </div>
          ) : preview.priorBatches.some((b) => b.archived) && (
            <p role="status" className="mb-4 text-sm text-neutral-600">This file was imported before and rolled back.</p>
          )}

          <div className="flex flex-wrap gap-2 mb-6 text-sm">
            {groups.map((g) => (
              <a key={g.outcome} href={`#ai-${g.outcome}`} className="px-3 py-1.5 rounded-full bg-neutral-100 text-neutral-700 hover:bg-neutral-200">
                {OUTCOME_LABELS[g.outcome]} <strong>{formatCount(g.rows.length)}</strong>
              </a>
            ))}
            <span className="px-3 py-1.5 rounded-full bg-neutral-100 text-neutral-500">Skipped rows {formatCount(skippedRows.length)}</span>
          </div>

          <ArchivedMatchesPanel matches={archivedMatches} decisions={archivedDecisions} onChange={setArchivedDecisions} disabled={saving} />

          {groups.map(({ outcome, rows }) =>
            rows.length === 0 ? null : (
              <section key={outcome} id={`ai-${outcome}`} className="mb-6" aria-label={OUTCOME_LABELS[outcome]}>
                <h3 className="text-sm font-semibold text-neutral-800 mb-1">
                  {OUTCOME_LABELS[outcome]} <span className="font-normal text-neutral-500">({formatCount(rows.length)} rows)</span>
                </h3>
                <p className="text-xs text-neutral-500 mb-2">
                  {outcome === 'matched' && 'Ticked. Untick any that are wrong. "Worded differently" means the file\'s name isn\'t the database name; check those.'}
                  {outcome === 'suggested' && 'Uncertain: pick the right school or leave it skipped. Never picked for you.'}
                  {outcome === 'not_k12' && 'Colleges and online schools aren\'t in the schools list. Skipped unless you pick a school.'}
                  {outcome === 'not_found' && 'No school matched. Search for it, or leave it skipped.'}
                </p>
                <ScrollRegion label={OUTCOME_LABELS[outcome]}>
                  <table {...tableProps(MATCH_COLUMNS, 'text-sm')}>
                    <ColGroup specs={MATCH_COLUMNS} />
                    <thead className="bg-neutral-50">
                      <tr className="border-b border-neutral-200">
                        <th className={headClass(MATCH_COLUMNS[0])}>Use</th>
                        <th className={headClass(MATCH_COLUMNS[1])}>Row</th>
                        <th className={headClass(MATCH_COLUMNS[2])}>In the file</th>
                        <th className={headClass(MATCH_COLUMNS[3])}>School</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100">
                      {rows.map((r) => {
                        const top = r.candidates[0]?.school;
                        const chosen = choices[r.row];
                        const chosenSchool = chosen ? schoolById.get(chosen) : undefined;
                        return (
                          <tr key={r.row} className="align-top">
                            <td className={cellClass(MATCH_COLUMNS[0])}>
                              <input
                                type="checkbox"
                                aria-label={`Use row ${r.row}`}
                                checked={isUsed(r.row)}
                                disabled={!chosen || (chosenSchool?.archived ?? false) || saving}
                                onChange={(e) => setChoice(r.row, e.target.checked ? chosen ?? null : null)}
                                className="accent-siue-red"
                              />
                            </td>
                            <td className={`${cellClass(MATCH_COLUMNS[1])} text-neutral-500`}>{r.row}</td>
                            <td className={`${cellClass(MATCH_COLUMNS[2])} break-words`}>
                              {r.name} <span className="text-neutral-500">({placeLabel(r) || 'no city or state'})</span>
                              {r.visitors && (
                                visitorsByRow.get(r.row)?.error ? (
                                  <p className="text-xs text-error mt-0.5">{visitorRowMessage(r.row, r.visitors)}</p>
                                ) : (
                                  <p className="text-xs text-neutral-500 mt-0.5">{visitorsLabel(visitorsByRow.get(r.row)!.value!)}</p>
                                )
                              )}
                            </td>
                            <td className={`${cellClass(MATCH_COLUMNS[3])} break-words`}>
                              {outcome === 'matched' && (
                                <>
                                  {chosen ? renderChosen(r) : (
                                    <button type="button" className="text-info hover:underline" onClick={() => setChoice(r.row, top?.id ?? null)}>
                                      Use {top?.name} ({top && placeLabel(top)})
                                    </button>
                                  )}
                                  {!r.identical && <Badge variant="info" className="ml-2">Worded differently</Badge>}
                                  {!chosen && top && duplicateOf(top.id) && <Badge variant="warning" className="ml-2">Possible duplicate</Badge>}
                                </>
                              )}
                              {outcome === 'suggested' && (
                                <fieldset>
                                  <legend className="sr-only">School for row {r.row}</legend>
                                  <p className="text-xs text-neutral-500 mb-1">{r.reasons.join(' · ')}</p>
                                  {r.candidates.map((c) => (
                                    <label key={c.school.id} className="flex items-center gap-2 py-0.5">
                                      <input type="radio" name={`row-${r.row}`} className="accent-siue-red" checked={chosen === c.school.id} onChange={() => setChoice(r.row, c.school.id)} disabled={saving} />
                                      <span>
                                        {c.school.name} <span className="text-neutral-500">({placeLabel(c.school)})</span>
                                        {c.school.archived && <Badge variant="default" className="ml-2">Archived</Badge>}
                                        {duplicateOf(c.school.id) && <Badge variant="warning" className="ml-2">Possible duplicate</Badge>}
                                      </span>
                                    </label>
                                  ))}
                                  <label className="flex items-center gap-2 py-0.5">
                                    <input type="radio" name={`row-${r.row}`} className="accent-siue-red" checked={!chosen} onChange={() => setChoice(r.row, null)} disabled={saving} />
                                    <span className="text-neutral-600">Skip</span>
                                  </label>
                                  {chosen && !r.candidates.some((c) => c.school.id === chosen) && <p className="mt-1">{renderChosen(r)}</p>}
                                </fieldset>
                              )}
                              {(outcome === 'not_k12' || outcome === 'not_found') && (
                                <>
                                  {chosen ? (
                                    <span>
                                      {renderChosen(r)}
                                      <button type="button" className="ml-2 text-xs text-info hover:underline" onClick={() => setChoice(r.row, null)}>Clear</button>
                                    </span>
                                  ) : (
                                    <span className="text-neutral-500">
                                      {outcome === 'not_k12' ? r.reasons.join('; ') : 'Skipped'}
                                    </span>
                                  )}
                                </>
                              )}
                              {outcome !== 'matched' && (
                                searching[r.row] || outcome === 'not_found' ? (
                                  <SchoolSearch schools={preview.schools} preferState={r.state} onPick={(s) => setChoice(r.row, s.id)} />
                                ) : (
                                  <button type="button" className="block mt-1 text-xs text-info hover:underline" onClick={() => setSearching((x) => ({ ...x, [r.row]: true }))}>
                                    Search for another school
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

          {skippedRows.length > 0 && (
            <details className="mb-6 text-sm">
              <summary className="cursor-pointer text-neutral-700">Skipped rows ({formatCount(skippedRows.length)}): headers and placeholders such as “None”</summary>
              <ul className="mt-2 ml-4 list-disc text-neutral-600">
                {skippedRows.map((r) => (
                  <li key={r.row}>Row {r.row}: {r.name || '(empty)'} {r.outcome === 'header' ? '(header row)' : '(not a school)'}</li>
                ))}
              </ul>
            </details>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-neutral-200">
            <p className="text-sm text-neutral-700">
              <strong>{formatCount(plan.length)}</strong> activit{plan.length === 1 ? 'y' : 'ies'} from {usedRows} row{usedRows === 1 ? '' : 's'}
              , {visitorsLabel(totalVisitors)} in total.
            </p>
            {visitorErrorRows.length > 0 && (
              <p role="alert" className="w-full text-sm text-error">
                Fix the Visitors column in {visitorErrorRows.length === 1 ? 'row' : 'rows'} {visitorErrorRows.map((r) => r.row).join(', ')} and upload the file again,
                or untick {visitorErrorRows.length === 1 ? 'that row' : 'those rows'}. Visitors must be a whole number from 1, or blank for one.
              </p>
            )}
            <div className="flex gap-2">
              <Button variant="ghost" onClick={reset} disabled={saving}>Cancel</Button>
              <Button onClick={() => void save()} loading={saving} pendingLabel="Saving…" disabled={saving || plan.length === 0 || !!alreadyLive || visitorErrorRows.length > 0}>
                {replacing ? 'Replace with' : 'Save'} {formatCount(plan.length)} activit{plan.length === 1 ? 'y' : 'ies'}
              </Button>
            </div>
          </div>
        </Card>
      )}

      <Link to="/imports" className="inline-block text-sm font-medium text-siue-red hover:underline">See every import: edit, link to an event, replace or roll back</Link>
    </div>
  );
}
