import { useState, useCallback, useEffect, useId, useMemo } from 'react';
import { usePendingLoad } from '../hooks/useLoadedMark';
import { Navigate } from 'react-router-dom';
import { useDropzone } from 'react-dropzone';
import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { Upload, FileSpreadsheet, AlertCircle, AlertTriangle, X, Download, Loader2, Users, School as SchoolIcon } from 'lucide-react';
import { Header } from '../components/layout/Header';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { LoadError } from '../components/common/ErrorBanner';
import { Select } from '../components/common/Select';
import { Badge } from '../components/common/Badge';
import { useAppContext } from '../context/useAppContext';
import { useUrlState } from '../hooks/useUrlState';
import { describeFileRejection, formatBytes, MAX_UPLOAD_BYTES } from '../utils/helpers';
import { CONTACT_FIELD_OPTIONS, SCHOOL_FIELD_OPTIONS } from '../constants';
import {
  buildCombinedTemplate,
  buildContactsTemplate,
  buildSchoolsTemplate,
  headerField,
  interpretCombinedWorkbook,
  looksLikeSpreadsheet,
  type ParsedRow,
} from '../utils/importParsing';
import { getDistricts } from '../services/schoolsService';
import { fetchArchivedDirectory, saveDirectoryImport } from '../services/directoryImportsService';
import { fileHash } from '../utils/activityImportFile';
import { planDirectoryImport, summarizeDirectoryImport, type Directory, type DirectorySummary, type FileContact, type FileSchool } from '../utils/directoryImport';
import { DirectoryImportDone, ProblemRows, RowStatusBadge } from '../components/imports/DirectoryImportPanels';
import { ImportSteps, MatchRules } from '../components/imports/ImportSteps';
import { districtProblem, matchDistrict } from '../utils/districts';
import { ArchivedMatchesPanel } from '../components/imports/ArchivedMatchesPanel';
import { ActivityImport } from '../components/imports/ActivityImport';
import { SiueStudentImport } from '../components/imports/SiueStudentImport';
import type { ArchivedDecision } from '../utils/archivedMatches';
import toast from 'react-hot-toast';
import { useRole } from '../context/useRole';
import { isNoAnswer, loadErrorReason, NO_EDIT_ACCESS, writeErrorMessage } from '../utils/writeErrors';
import { ColGroup, cellClass, headClass, tableProps, type ColumnSpec } from '../components/common/tableColumns';
import { ScrollRegion } from '../components/common/ScrollRegion';
import { formatCount } from '../utils/numbers';

/** Name, County, City, Type, Status. */
const SCHOOL_PREVIEW: ColumnSpec[] = ['primary', 'text', 'text', { kind: 'text', width: '9rem' }, { kind: 'badge', width: '11rem' }];
/** Name, Email, Role, School, Status. */
const CONTACT_PREVIEW: ColumnSpec[] = ['primary', { kind: 'text', width: '15rem' }, { kind: 'text', width: '9rem' }, { kind: 'text', width: '14rem' }, { kind: 'badge', width: '11rem' }];

/** Until the archived records have loaded; nothing can be imported before then. */
const NOT_LOADED: Directory = { schools: [], contacts: [] };

type ImportTab = 'contacts' | 'schools' | 'combined' | 'activities' | 'students';

/** Persistent, dismissible explanation of why an upload didn't work.
 *  Deliberately not a toast — toasts disappear after 3s and this is the only
 *  thing telling the user what went wrong. */
function UploadError({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-3 p-4 rounded-lg border border-red-200 bg-red-50"
    >
      <AlertCircle size={18} className="text-error shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-error">That file couldn&rsquo;t be uploaded</p>
        <p className="text-sm text-neutral-700 mt-0.5">{message}</p>
      </div>
      <button
        onClick={onDismiss}
        className="p-1 rounded hover:bg-red-100 text-neutral-500 shrink-0"
        aria-label="Dismiss"
      >
        <X size={16} />
      </button>
    </div>
  );
}

/** Shared dropzone interior so the idle / dragging / reading states stay
 *  identical between the two upload areas. */
function DropzoneBody({
  isParsing,
  isDragActive,
  idleLabel,
  hint,
  hintId,
}: {
  isParsing: boolean;
  isDragActive: boolean;
  idleLabel: string;
  hint: string;
  /** The id screen readers use to read the hint as the file input's description. */
  hintId: string;
}) {
  if (isParsing) {
    return (
      <>
        <Loader2 className="w-12 h-12 mx-auto mb-4 text-siue-red animate-spin" aria-hidden="true" />
        <p className="text-lg text-neutral-700 mb-2">Reading your file…</p>
        <p className="text-sm text-neutral-500">This can take a moment for large spreadsheets.</p>
        <p id={hintId} className="sr-only">{hint}</p>
      </>
    );
  }
  return (
    <>
      <Upload className="w-12 h-12 mx-auto mb-4 text-neutral-400" />
      <p className="text-lg text-neutral-700 mb-2">
        {isDragActive ? 'Drop file here' : idleLabel}
      </p>
      <p id={hintId} className="text-sm text-neutral-500">{hint}</p>
    </>
  );
}

interface CombinedPreview {
  schoolRows: ParsedRow[];
  contactRows: ParsedRow[];
  fileName: string;
  hash: string;
  schoolSheetName: string;
  contactSheetName: string | null;
  warnings: string[];
}

/** The district a file names, matched to the district table (utils/districts); undefined
 *  when blank, unknown or ambiguous. No district is ever created. */
function districtIdFor(name: string | undefined, state: string | undefined): number | undefined {
  const m = matchDistrict(name, state, getDistricts());
  return m.kind === 'matched' ? m.id : undefined;
}

/** The preview's list of district names that couldn't be matched (the school is still saved). */
function DistrictWarnings({ rows }: { rows: { row: number; school: string; district: string; state: string }[] }) {
  const districts = getDistricts();
  const problems = rows
    .map((r) => ({ ...r, problem: districtProblem(matchDistrict(r.district, r.state, districts)) }))
    .filter((r) => r.problem);
  if (!problems.length) return null;
  return (
    <div role="status" className="mb-4 p-4 rounded-lg border border-warning/30 bg-warning/10 text-sm">
      <p className="font-medium text-neutral-800 mb-1">
        {formatCount(problems.length)} district name{problems.length === 1 ? '' : 's'} not matched. Those schools are saved without a district; no district is created.
      </p>
      <ul className="list-disc ml-5 text-neutral-700 space-y-0.5">
        {problems.slice(0, 20).map((p) => (
          <li key={p.row}>Row {p.row}: {p.school || '(no name)'} — “{p.district}” {p.state ? `(${p.state})` : ''}: {p.problem}</li>
        ))}
      </ul>
      {problems.length > 20 && <p className="mt-1 text-neutral-600">…and {problems.length - 20} more.</p>}
    </div>
  );
}

export function ImportPage() {
  const { state, reload } = useAppContext();
  const { canEdit } = useRole();

  // Archived schools and contacts (db/009). Rows that match one are listed in the
  // preview; the person restores the record or skips those rows (the default).
  // null until they have loaded, and after a failed load: importing without them would
  // add an archived school or contact a second time, so the import buttons wait.
  const [archivedDirectory, setArchivedDirectory] = useState<Directory | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  // Marks the page loaded for automated checks once this data is in (hooks/useLoadedMark).
  usePendingLoad(archivedDirectory === null && lookupError === null);
  const [archivedDecisions, setArchivedDecisions] = useState<Record<string, ArchivedDecision>>({});
  const refreshArchivedDirectory = useCallback(async () => {
    try {
      setArchivedDirectory(await fetchArchivedDirectory());
      setLookupError(null);
    } catch (err) {
      console.error('fetchArchivedDirectory failed:', err);
      setArchivedDirectory(null);
      setLookupError(loadErrorReason(err));
    }
  }, []);
  useEffect(() => {
    void refreshArchivedDirectory();
  }, [refreshArchivedDirectory]);

  // Single-entity import state
  // Three tabs: "Schools & contacts" (with "What's in your file?": both, schools only or
  // contacts only, each with its own template and the same rules as before),
  // "Activities" and "SIUE students" (db/033). Kept in the address (?tab=activities,
  // ?tab=students, ?file=schools) so links and Back work.
  const [oldBatch] = useUrlState('batch');
  const [tabRaw, setTabRaw] = useUrlState('tab', 'people');
  const combinedHintId = useId();
  const fileHintId = useId();
  const [fileRaw, setFileRaw] = useUrlState('file', 'combined');
  const fileKind: 'combined' | 'schools' | 'contacts' =
    fileRaw === 'schools' || fileRaw === 'contacts' ? fileRaw : 'combined';
  const activeTab: ImportTab = tabRaw === 'activities' || tabRaw === 'students' ? tabRaw : fileKind;
  const [parsedData, setParsedData] = useState<ParsedRow[]>([]);
  const [headers, setHeaders] = useState<string[]>([]);
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({});
  // The preview's columns: Row, each mapped field (the name, else the first, fills the space), Status.
  const mappedFields = Object.values(columnMapping).filter(Boolean);
  const previewSpecs: ColumnSpec[] = [
    { kind: 'number', width: '4.5rem' },
    ...mappedFields.map((f, i): ColumnSpec => (f === 'name' || (!mappedFields.includes('name') && i === 0) ? 'primary' : 'text')),
    { kind: 'badge', width: '11rem' },
  ];
  const [fileName, setFileName] = useState('');
  const [hash, setHash] = useState('');
  const [step, setStep] = useState<'upload' | 'mapping' | 'preview' | 'done'>('upload');
  const [isImporting, setIsImporting] = useState(false);

  // Shared upload feedback. Only one tab is active at a time, and both reset
  // helpers clear these, so a single pair covers every dropzone on the page.
  const [isParsing, setIsParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);

  // Combined import state
  const [combinedPreview, setCombinedPreview] = useState<CombinedPreview | null>(null);
  const [combinedStep, setCombinedStep] = useState<'upload' | 'preview' | 'done'>('upload');
  const [result, setResult] = useState<{ summary: DirectorySummary; importId: string } | null>(null);

  const fieldOptions = activeTab === 'contacts' ? CONTACT_FIELD_OPTIONS : SCHOOL_FIELD_OPTIONS;

  const mapRow = useCallback((row: ParsedRow): Record<string, string> => {
    const mapped: Record<string, string> = {};
    for (const [header, field] of Object.entries(columnMapping)) {
      if (field && row[header] !== undefined) mapped[field] = String(row[header]).trim();
    }
    return mapped;
  }, [columnMapping]);

  // The file's rows in one shape, whichever of the three uploads it is.
  const rowLabel = useCallback((kind: 'school' | 'contact', i: number) => (
    activeTab === 'combined' ? `${kind === 'school' ? 'Schools' : 'Contacts'} row ${i + 2}` : `Row ${i + 2}`
  ), [activeTab]);
  const plan = useMemo(() => {
    const text = (r: ParsedRow, field: string) => String(r[field] ?? '').trim();
    const school = (r: ParsedRow): FileSchool => ({
      name: text(r, 'name'), city: text(r, 'city'),
      // Only what the file says; never assume Illinois.
      state: text(r, 'state').toUpperCase(),
      county: text(r, 'county'), address: text(r, 'address'), zipCode: text(r, 'zipCode'),
      schoolType: text(r, 'schoolType').toLowerCase().includes('middle') ? 'middle_school' : 'high_school',
      notes: text(r, 'notes'), districtId: districtIdFor(text(r, 'district'), text(r, 'state')),
    });
    const contact = (r: ParsedRow): FileContact => ({
      firstName: text(r, 'firstName'), lastName: text(r, 'lastName'), email: text(r, 'email'), phone: text(r, 'phone'),
      title: text(r, 'role'), notes: text(r, 'notes'),
      schoolName: text(r, 'schoolName') || text(r, 'schoolId'), schoolCity: text(r, 'schoolCity'), schoolState: text(r, 'schoolState').toUpperCase(),
    });
    const rows = activeTab === 'combined'
      ? { schools: combinedPreview?.schoolRows ?? [], contacts: combinedPreview?.contactRows ?? [] }
      : activeTab === 'schools' ? { schools: parsedData.map(mapRow), contacts: [] } : { schools: [], contacts: parsedData.map(mapRow) };
    return planDirectoryImport({
      schools: rows.schools.map(school), contacts: rows.contacts.map(contact),
      live: {
        schools: state.schools,
        contacts: state.contacts.map((c) => ({ id: c.id, name: `${c.firstName} ${c.lastName}`, email: c.email, schoolId: c.schoolId })),
      },
      archived: archivedDirectory ?? NOT_LOADED,
      decisions: archivedDecisions, oneSheet: activeTab !== 'combined', label: rowLabel,
    });
  }, [activeTab, combinedPreview, parsedData, mapRow, state.schools, state.contacts, archivedDirectory, archivedDecisions, rowLabel]);
  const problems = [
    ...plan.schoolRows.map((r, i) => ({ ...r, label: rowLabel('school', i) })),
    ...plan.contactRows.map((r, i) => ({ ...r, label: rowLabel('contact', i) })),
  ].filter((r) => r.status === 'problem').map((r) => ({ label: r.label, reason: r.note ?? '' }));
  const toSave = plan.schools.length + plan.contacts.length + plan.restoreSchools.length;
  const existingSchools = plan.schoolRows.filter((r) => r.status === 'existing').length;

  /** Saves the whole upload in one step: either all of it is recorded, or nothing is. */
  const save = async () => {
    if (!archivedDirectory || (activeTab !== 'combined' && activeTab !== 'schools' && activeTab !== 'contacts')) return;
    const file = activeTab === 'combined'
      ? { kind: 'schools_and_contacts' as const, name: combinedPreview?.fileName ?? '', hash: combinedPreview?.hash ?? '', rowCount: (combinedPreview?.schoolRows.length ?? 0) + (combinedPreview?.contactRows.length ?? 0) }
      : { kind: activeTab, name: fileName, hash, rowCount: parsedData.length };
    setIsImporting(true);
    setParseError(null);
    try {
      const saved = await saveDirectoryImport(file, plan);
      const summary = summarizeDirectoryImport(plan, saved, rowLabel);
      setResult({ summary, importId: saved.importId });
      setStep('done');
      setCombinedStep('done');
      const added = summary.schoolsCreated + summary.contactsCreated;
      if (summary.problems.length) toast.error(`Imported, but ${formatCount(summary.problems.length)} row${summary.problems.length === 1 ? '' : 's'} couldn’t be saved. See the summary.`);
      else toast.success(`Import complete: ${added} new, ${summary.contactsUpdated} updated`);
    } catch (err) {
      console.error('Import failed:', err);
      const lost = isNoAnswer(err);
      // Without an answer from the database, it may or may not have saved: say so.
      const message = lost
        ? 'The connection dropped before the database answered, so this upload may or may not have been saved. Look for it on the Imports page before you try again.'
        : writeErrorMessage(err, 'Nothing was saved');
      setParseError(message);
      toast.error(lost ? 'No answer from the database. Check the Imports page.' : message);
      setIsImporting(false);
      return;
    }
    setIsImporting(false);
    await Promise.all([reload(), refreshArchivedDirectory()]);
  };

  // ── Combined import helpers ─────────────────────────────────────────────────

  const parseCombinedFile = useCallback(
    (file: File) => {
      setParseError(null);
      setIsParsing(true);

      const reader = new FileReader();

      reader.onerror = () => {
        setIsParsing(false);
        setParseError(
          `We couldn't read "${file.name}". The file may be in use by another program — close it in Excel and try again.`
        );
      };

      reader.onload = async (e) => {
        try {
          const data = e.target?.result;
          if (!data) throw new Error('empty read result');

          const bytes = new Uint8Array(data as ArrayBuffer);
          const workbook = XLSX.read(bytes, { type: 'array' });
          const result = interpretCombinedWorkbook(workbook);

          if (!result.ok) {
            setIsParsing(false);
            // XLSX.read turns junk into an empty workbook rather than throwing,
            // so distinguish "not really a spreadsheet" from "genuinely empty".
            setParseError(
              !looksLikeSpreadsheet(bytes)
                ? `"${file.name}" doesn't look like a real Excel file, even though it's named like one. Try opening it in Excel and re-saving it as .xlsx, then upload again.`
                : result.reason === 'no-sheets'
                  ? `"${file.name}" has no sheets in it. Check you uploaded the right file.`
                  : `"${file.name}" doesn't contain any data rows. Make sure the first row is a header (name, county, city…) with at least one row of data beneath it.`
            );
            return;
          }

          setCombinedPreview({ ...result.data, fileName: file.name, hash: await fileHash(bytes) });
          setIsParsing(false);
          setCombinedStep('preview');
        } catch (err) {
          console.error('Combined file parse failed:', err);
          setIsParsing(false);
          setParseError(
            `We couldn't read "${file.name}". It may be damaged or not a real Excel file. Try opening it in Excel and re-saving it as .xlsx, then upload again.`
          );
        }
      };

      reader.readAsArrayBuffer(file);
    },
    []
  );

  const resetCombined = () => {
    setArchivedDecisions({});
    setCombinedPreview(null);
    setCombinedStep('upload');
    setResult(null);
    setIsParsing(false);
    setParseError(null);
  };

  // ── Single-entity import helpers ────────────────────────────────────────────

  const parseFile = useCallback(
    (file: File) => {
      setFileName(file.name);
      setParseError(null);
      setIsParsing(true);

      // Shared landing point for both CSV and Excel once rows are in hand.
      // `notASpreadsheet` is only ever true on the Excel path, where junk parses
      // to an empty workbook instead of throwing.
      const accept = (rows: ParsedRow[], hdrs: string[], notASpreadsheet = false) => {
        if (rows.length === 0) {
          setIsParsing(false);
          setParseError(
            notASpreadsheet
              ? `"${file.name}" doesn't look like a real spreadsheet, even though it's named like one. Try opening it in Excel and re-saving it, then upload again.`
              : `"${file.name}" doesn't contain any data rows. Make sure the first row is a header and there is at least one row of data beneath it.`
          );
          return;
        }
        if (hdrs.length === 0) {
          setIsParsing(false);
          setParseError(
            `"${file.name}" has no column headings, so its columns can't be matched up. Add a header row and try again.`
          );
          return;
        }
        setHeaders(hdrs);
        setParsedData(rows);
        autoMapColumns(hdrs);
        setIsParsing(false);
        setStep('mapping');
      };

      if (file.name.toLowerCase().endsWith('.csv')) {
        void file.arrayBuffer().then((b) => fileHash(new Uint8Array(b))).then(setHash);
        Papa.parse<ParsedRow>(file, {
          header: true,
          skipEmptyLines: true,
          complete: (results) => {
            accept(results.data, results.meta.fields ?? []);
          },
          error: (err) => {
            console.error('CSV parse failed:', err);
            setIsParsing(false);
            setParseError(
              `We couldn't read "${file.name}". Try opening it in Excel and re-saving it as a CSV, then upload again.`
            );
          },
        });
        return;
      }

      const reader = new FileReader();

      reader.onerror = () => {
        setIsParsing(false);
        setParseError(
          `We couldn't read "${file.name}". The file may be in use by another program — close it in Excel and try again.`
        );
      };

      reader.onload = async (e) => {
        try {
          const data = e.target?.result;
          if (!data) throw new Error('empty read result');

          const bytes = new Uint8Array(data as ArrayBuffer);
          const workbook = XLSX.read(bytes, { type: 'array' });
          if (workbook.SheetNames.length === 0) {
            setIsParsing(false);
            setParseError(`"${file.name}" has no sheets in it. Check you uploaded the right file.`);
            return;
          }

          setHash(await fileHash(bytes));
          const sheet = workbook.Sheets[workbook.SheetNames[0]];
          const jsonData = XLSX.utils.sheet_to_json<ParsedRow>(sheet, { defval: '' });
          accept(
            jsonData,
            jsonData.length > 0 ? Object.keys(jsonData[0]) : [],
            !looksLikeSpreadsheet(bytes)
          );
        } catch (err) {
          console.error('Spreadsheet parse failed:', err);
          setIsParsing(false);
          setParseError(
            `We couldn't read "${file.name}". It may be damaged or not a real spreadsheet. Try opening it in Excel and re-saving it, then upload again.`
          );
        }
      };

      reader.readAsArrayBuffer(file);
    },
    [activeTab] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const autoMapColumns = (hdrs: string[]) => {
    const mapping: Record<string, string> = {};
    for (const h of hdrs) {
      const field = headerField(h, activeTab === 'schools' ? 'schools' : 'contacts');
      if (field) mapping[h] = field;
    }
    setColumnMapping(mapping);
  };

  const reset = () => {
    setArchivedDecisions({});
    setParsedData([]);
    setHeaders([]);
    setColumnMapping({});
    setHash('');
    setResult(null);
    setFileName('');
    setStep('upload');
    setIsParsing(false);
    setParseError(null);
  };

  // Headers only (.xlsx), so nothing made-up can be imported by accident.
  const downloadTemplate = () => {
    if (activeTab === 'combined') XLSX.writeFile(buildCombinedTemplate(), 'schools-and-contacts-template.xlsx');
    else if (activeTab === 'contacts') XLSX.writeFile(buildContactsTemplate(), 'contacts-template.xlsx');
    else if (activeTab === 'schools') XLSX.writeFile(buildSchoolsTemplate(), 'schools-template.xlsx');
  };


  const { getRootProps: getCombinedRootProps, getInputProps: getCombinedInputProps, isDragActive: isCombinedDragActive } = useDropzone({
    accept: {
      'application/vnd.ms-excel': ['.xls'],
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
    },
    maxFiles: 1,
    noKeyboard: true, // the file input takes Tab instead (audit E04)
    maxSize: MAX_UPLOAD_BYTES,
    disabled: isParsing,
    onDrop: (files) => { if (files[0]) parseCombinedFile(files[0]); },
    // Without this a rejected file does nothing at all — no message, no state
    // change — and the page looks broken.
    onDropRejected: (rejections) => {
      const message = describeFileRejection(rejections[0], 'an Excel file (.xlsx or .xls)');
      setParseError(message);
      toast.error(message);
    },
  });

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    accept: {
      'text/csv': ['.csv'],
      'application/vnd.ms-excel': ['.xls'],
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
    },
    maxFiles: 1,
    noKeyboard: true, // the file input takes Tab instead (audit E04)
    maxSize: MAX_UPLOAD_BYTES,
    disabled: isParsing,
    onDrop: (files) => { if (files[0]) parseFile(files[0]); },
    onDropRejected: (rejections) => {
      const message = describeFileRejection(rejections[0], 'a CSV or Excel file (.csv, .xlsx, .xls)');
      setParseError(message);
      toast.error(message);
    },
  });


  // Older links to one import's rows: each import has its own page now.
  if (oldBatch) return <Navigate to={`/imports/${oldBatch}`} replace />;
  if (!canEdit) {
    return (
      <div>
        <Header title="Import Data" subtitle="Import contacts, schools and activities from spreadsheets" />
        <div className="p-4 sm:p-6 lg:p-8">
          <Card>
            <p className="text-sm text-neutral-700">{NO_EDIT_ACCESS}</p>
          </Card>
        </div>
      </div>
    );
  }
  return (
    <div>
      <Header
        title="Import Data"
        subtitle="Import contacts, schools and activities from spreadsheets"
      />
      <div className="p-4 sm:p-6 lg:p-8 space-y-6">
        {/* Tabs */}
        <div className="flex overflow-x-auto border-b border-neutral-200" role="tablist">
          {([
            { key: 'people', label: 'Schools & contacts' },
            { key: 'activities', label: 'Activities' },
            { key: 'students', label: 'SIUE students' },
          ] as const).map(({ key, label }) => {
            const selected = key === 'people' ? activeTab !== 'activities' && activeTab !== 'students' : key === activeTab;
            return (
              <button
                key={key}
                role="tab"
                aria-selected={selected}
                onClick={() => {
                  setTabRaw(key === 'people' ? '' : key);
                  reset();
                  resetCombined();
                }}
                className={`shrink-0 whitespace-nowrap px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                  selected ? 'border-siue-red text-siue-red' : 'border-transparent text-neutral-500 hover:text-neutral-700'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {activeTab !== 'activities' && activeTab !== 'students' && (
          <fieldset className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <legend className="sr-only">What's in your file?</legend>
            <span className="text-sm font-medium text-neutral-700" aria-hidden="true">What's in your file?</span>
            {([
              { key: 'combined', label: 'Schools and contacts' },
              { key: 'schools', label: 'Schools only' },
              { key: 'contacts', label: 'Contacts only' },
            ] as const).map(({ key, label }) => (
              <label key={key} className="inline-flex items-center gap-2 text-sm text-neutral-700 cursor-pointer">
                <input
                  type="radio"
                  name="import-file-kind"
                  className="accent-siue-red"
                  checked={fileKind === key}
                  onChange={() => {
                    setFileRaw(key === 'combined' ? '' : key);
                    reset();
                    resetCombined();
                  }}
                />
                {label}
              </label>
            ))}
          </fieldset>
        )}

        {activeTab === 'combined' && (
          <ImportSteps steps={['Choose a file', 'Review and confirm', 'Done']}
            current={['upload', 'preview', 'done'].indexOf(combinedStep)} />
        )}
        {(activeTab === 'schools' || activeTab === 'contacts') && (
          <ImportSteps steps={['Choose a file', 'Match columns', 'Review and confirm', 'Done']}
            current={['upload', 'mapping', 'preview', 'done'].indexOf(step)} />
        )}
        {(activeTab === 'combined' ? combinedStep : activeTab === 'schools' || activeTab === 'contacts' ? step : 'done') !== 'done' && (
          <p className="text-sm text-neutral-600">Nothing is saved until you confirm on the review step.</p>
        )}
        {(activeTab === 'combined' ? combinedStep : activeTab === 'schools' || activeTab === 'contacts' ? step : 'done') === 'upload' && <MatchRules />}

        {lookupError && activeTab !== 'activities' && activeTab !== 'students' && (
          <LoadError
            title="Archived schools and contacts couldn’t be loaded, so importing is paused"
            message={`${lookupError} Without them, an archived record could be added a second time.`}
            onRetry={() => void refreshArchivedDirectory()}
          />
        )}
        {parseError && (
          <UploadError message={parseError} onDismiss={() => setParseError(null)} />
        )}

        {/* ── Combined Import Tab ─────────────────────────────────────────── */}
        {activeTab === 'combined' && (
          <>
            {combinedStep === 'upload' && (
              <Card>
                <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold text-neutral-800">Upload Schools + Contacts File</h2>
                    <p className="text-sm text-neutral-500 mt-1">
                      Upload an Excel file with a <strong>Schools</strong> sheet and a <strong>Contacts</strong> sheet.
                      All records will enter as <Badge variant="warning" className="inline-flex">Unverified</Badge> for staff review.
                    </p>
                  </div>
                  <Button variant="secondary" size="sm" onClick={downloadTemplate}>
                    <Download size={14} />
                    Download template
                  </Button>
                </div>
                <div
                  {...getCombinedRootProps()}
                  className={`drop-zone border-2 border-dashed rounded-lg p-12 text-center transition-colors ${
                    isParsing
                      ? 'border-neutral-200 bg-neutral-50 cursor-wait'
                      : isCombinedDragActive
                        ? 'border-siue-red bg-red-50 cursor-pointer'
                        : 'border-neutral-300 hover:border-siue-red cursor-pointer'
                  }`}
                >
                  {/* The file input itself takes Tab, with its name and what it accepts (audit E04). */}
                  <input {...getCombinedInputProps({ 'aria-label': 'Schools and contacts file', 'aria-describedby': combinedHintId, tabIndex: 0, disabled: isParsing })} />
                  <DropzoneBody
                    isParsing={isParsing}
                    isDragActive={isCombinedDragActive}
                    hintId={combinedHintId}
                    idleLabel="Drag and drop Excel file, or click to browse"
                    hint={`Accepts .xlsx or .xls files with Schools + Contacts sheets — up to ${formatBytes(MAX_UPLOAD_BYTES)}`}
                  />
                </div>
                <div className="mt-4 p-4 bg-neutral-50 rounded-lg text-sm text-neutral-600 space-y-1">
                  <p className="font-medium text-neutral-700">Expected column names:</p>
                  <p><span className="font-mono text-xs bg-white px-1.5 py-0.5 rounded border border-neutral-200">Schools sheet:</span> name, district, county, address, city, state, zipCode, schoolType</p>
                  <p><span className="font-mono text-xs bg-white px-1.5 py-0.5 rounded border border-neutral-200">Contacts sheet:</span> firstName, lastName, email, phone, role, schoolName, schoolCity, schoolState</p>
                  <p>School city and state are only needed when two schools share a name.</p>
                </div>
              </Card>
            )}

            {combinedStep === 'preview' && combinedPreview && (
              <Card>
                <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
                  <div>
                    <h2 className="text-lg font-semibold text-neutral-800">Import Preview</h2>
                    <p className="text-sm text-neutral-500 flex items-center gap-2 mt-1">
                      <FileSpreadsheet size={16} />
                      {combinedPreview.fileName}
                    </p>
                    <p className="text-xs text-neutral-500 mt-1">
                      Reading schools from the &ldquo;{combinedPreview.schoolSheetName}&rdquo; sheet
                      {combinedPreview.contactSheetName
                        ? ` and contacts from the “${combinedPreview.contactSheetName}” sheet.`
                        : '. No second sheet found for contacts.'}
                    </p>
                  </div>
                  <Button variant="ghost" size="sm" onClick={resetCombined}>
                    <X size={16} />
                    Cancel
                  </Button>
                </div>

                {combinedPreview.warnings.length > 0 && (
                  <div className="mb-6 p-4 rounded-lg border border-amber-200 bg-amber-50">
                    <p className="text-sm font-semibold text-amber-900 flex items-center gap-2">
                      <AlertTriangle size={16} className="shrink-0" />
                      Check this before importing
                    </p>
                    <ul className="mt-2 space-y-1 list-disc list-inside">
                      {combinedPreview.warnings.map((w, i) => (
                        <li key={i} className="text-sm text-amber-900">{w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-4 mb-6">
                  <div className="p-4 bg-neutral-50 rounded-lg">
                    <div className="flex items-center gap-2 mb-2">
                      <SchoolIcon size={16} className="text-siue-red" />
                      <p className="text-base font-semibold text-neutral-800">Schools</p>
                    </div>
                    <p className="text-2xl font-bold text-neutral-800">{formatCount(combinedPreview.schoolRows.length)}</p>
                    {existingSchools > 0 && (
                      <p className="text-xs text-warning mt-1">
                        {existingSchools} already exist{existingSchools === 1 ? 's' : ''} and won’t be changed. Updating existing schools from a combined file is turned off for now; contacts in the file are still added to them.
                      </p>
                    )}
                    <p className="text-xs text-neutral-500 mt-1">
                      {formatCount(plan.schools.length)} new school{plan.schools.length === 1 ? '' : 's'}
                    </p>
                  </div>
                  <div className="p-4 bg-neutral-50 rounded-lg">
                    <div className="flex items-center gap-2 mb-2">
                      <Users size={16} className="text-siue-red" />
                      <p className="text-base font-semibold text-neutral-800">Contacts</p>
                    </div>
                    <p className="text-2xl font-bold text-neutral-800">{formatCount(combinedPreview.contactRows.length)}</p>
                    <p className="text-xs text-neutral-500 mt-1">linked by school name, with its city and state when the file gives them</p>
                  </div>
                </div>

                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800 flex items-start gap-2 mb-6">
                  <AlertCircle size={16} className="shrink-0 mt-0.5" />
                  <span>All imported records will be marked <strong>Unverified</strong>. Review them on the Schools and Contacts pages before treating them as confirmed data.</span>
                </div>

                <ArchivedMatchesPanel
                  matches={plan.archived}
                  decisions={archivedDecisions}
                  onChange={setArchivedDecisions}
                  disabled={isImporting}
                />

                <ProblemRows problems={problems} />

                <DistrictWarnings
                  rows={combinedPreview.schoolRows.map((r, i) => ({ row: i + 2, school: String(r['name'] ?? ''), district: String(r['district'] ?? ''), state: String(r['state'] ?? '') }))}
                />

                {/* Schools preview table */}
                {combinedPreview.schoolRows.length > 0 && (
                  <div className="mb-4">
                    <p className="text-xs font-semibold text-neutral-500 uppercase tracking-wider mb-2">Schools to import</p>
                    <ScrollRegion label="Schools to import" className="border border-neutral-100 rounded-lg">
                      <table {...tableProps(SCHOOL_PREVIEW, 'divide-y divide-neutral-100 text-sm')}>
                        <ColGroup specs={SCHOOL_PREVIEW} />
                        <thead className="bg-neutral-50">
                          <tr>
                            {['Name', 'County', 'City', 'Type', 'Status'].map((h, i) => (
                              <th key={h} className={headClass(SCHOOL_PREVIEW[i])}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-50">
                          {combinedPreview.schoolRows.slice(0, 8).map((row, i) => {
                            return (
                              <tr key={i}>
                                <td className={`${cellClass(SCHOOL_PREVIEW[0])} truncate font-medium text-neutral-700`}>{row['name'] as string}</td>
                                <td className={`${cellClass(SCHOOL_PREVIEW[1])} truncate text-neutral-500`}>{row['county'] as string}</td>
                                <td className={`${cellClass(SCHOOL_PREVIEW[2])} truncate text-neutral-500`}>{row['city'] as string}</td>
                                <td className={`${cellClass(SCHOOL_PREVIEW[3])} truncate text-neutral-500`}>{row['schoolType'] as string}</td>
                                <td className={cellClass(SCHOOL_PREVIEW[4])}>
                                  <RowStatusBadge row={plan.schoolRows[i]} />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                      {combinedPreview.schoolRows.length > 8 && (
                        <p className="text-xs text-neutral-500 p-3 text-center bg-neutral-50">
                          Showing first 8 of {formatCount(combinedPreview.schoolRows.length)} schools
                        </p>
                      )}
                    </ScrollRegion>
                  </div>
                )}

                {/* Contacts preview table */}
                {combinedPreview.contactRows.length > 0 && (
                  <div className="mb-6">
                    <p className="text-xs font-semibold text-neutral-500 uppercase tracking-wider mb-2">Contacts to import</p>
                    <ScrollRegion label="Contacts to import" className="border border-neutral-100 rounded-lg">
                      <table {...tableProps(CONTACT_PREVIEW, 'divide-y divide-neutral-100 text-sm')}>
                        <ColGroup specs={CONTACT_PREVIEW} />
                        <thead className="bg-neutral-50">
                          <tr>
                            {['Name', 'Email', 'Role', 'School', 'Status'].map((h, i) => (
                              <th key={h} className={headClass(CONTACT_PREVIEW[i])}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-50">
                          {combinedPreview.contactRows.slice(0, 8).map((row, i) => (
                            <tr key={i}>
                              <td className={`${cellClass(CONTACT_PREVIEW[0])} truncate font-medium text-neutral-700`}>
                                {row['firstName'] as string} {row['lastName'] as string}
                              </td>
                              <td className={`${cellClass(CONTACT_PREVIEW[1])} truncate text-neutral-500`}>{row['email'] as string}</td>
                              <td className={`${cellClass(CONTACT_PREVIEW[2])} truncate text-neutral-500`}>{row['role'] as string}</td>
                              <td className={`${cellClass(CONTACT_PREVIEW[3])} truncate text-neutral-500`}>{row['schoolName'] as string}</td>
                              <td className={cellClass(CONTACT_PREVIEW[4])}><RowStatusBadge row={plan.contactRows[i]} /></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {combinedPreview.contactRows.length > 8 && (
                        <p className="text-xs text-neutral-500 p-3 text-center bg-neutral-50">
                          Showing first 8 of {formatCount(combinedPreview.contactRows.length)} contacts
                        </p>
                      )}
                    </ScrollRegion>
                  </div>
                )}

                <div className="flex justify-end gap-3 pt-4 border-t border-neutral-100">
                  <Button variant="ghost" onClick={resetCombined} disabled={isImporting}>Cancel</Button>
                  <Button
                    onClick={() => void save()}
                    disabled={isImporting || !archivedDirectory || toSave === 0}
                  >
                    {isImporting ? (
                      <>
                        <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                        Importing…
                      </>
                    ) : toSave === 0 ? (
                      <>Nothing new to import</>
                    ) : (
                      <>Import {formatCount(plan.schools.length)} school{plan.schools.length === 1 ? '' : 's'} and {formatCount(plan.contacts.length)} contact{plan.contacts.length === 1 ? '' : 's'}</>
                    )}
                  </Button>
                </div>
              </Card>
            )}

            {combinedStep === 'done' && result && <DirectoryImportDone {...result} onAgain={resetCombined} />}
          </>
        )}

        {/* ── Activities from a list of schools (db/022) ─────────────────────── */}
        {activeTab === 'activities' && <ActivityImport />}

        {/* ── SIUE student counts by high school (db/033) ─────────────────────── */}
        {activeTab === 'students' && <SiueStudentImport />}

        {/* ── Single-entity Import Tabs ───────────────────────────────────── */}
        {(activeTab === 'contacts' || activeTab === 'schools') && (
          <>
            {step === 'upload' && (
              <Card>
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <h2 className="text-lg font-semibold text-neutral-800">
                    Upload {activeTab === 'contacts' ? 'Contact' : 'School'} File
                  </h2>
                  <Button variant="secondary" size="sm" onClick={downloadTemplate}>
                    <Download size={14} />
                    Download template
                  </Button>
                </div>
                <div
                  {...getRootProps()}
                  className={`drop-zone border-2 border-dashed rounded-lg p-12 text-center transition-colors ${
                    isParsing
                      ? 'border-neutral-200 bg-neutral-50 cursor-wait'
                      : isDragActive
                        ? 'border-siue-red bg-red-50 cursor-pointer'
                        : 'border-neutral-300 hover:border-siue-red cursor-pointer'
                  }`}
                >
                  {/* The file input itself takes Tab, with its name and what it accepts (audit E04). */}
                  <input {...getInputProps({ 'aria-label': 'File to import', 'aria-describedby': fileHintId, tabIndex: 0, disabled: isParsing })} />
                  <DropzoneBody
                    isParsing={isParsing}
                    isDragActive={isDragActive}
                    hintId={fileHintId}
                    idleLabel="Drag and drop file, or click to browse"
                    hint={`Supports CSV and Excel (.xlsx, .xls) files — up to ${formatBytes(MAX_UPLOAD_BYTES)}`}
                  />
                </div>
              </Card>
            )}

            {step === 'mapping' && (
              <Card>
                <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
                  <div>
                    <h2 className="text-lg font-semibold text-neutral-800">Map Columns</h2>
                    <p className="text-sm text-neutral-500 flex items-center gap-2 mt-1">
                      <FileSpreadsheet size={16} />
                      {fileName} - {formatCount(parsedData.length)} rows found
                    </p>
                  </div>
                  <Button variant="ghost" size="sm" onClick={reset}>
                    <X size={16} />
                    Cancel
                  </Button>
                </div>
                <div className="space-y-3">
                  {headers.map((header) => (
                    <div key={header} className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4">
                      <span className="text-sm text-neutral-600 w-full sm:w-48 truncate font-mono bg-neutral-50 px-3 py-2 rounded" title={header}>
                        {header}
                      </span>
                      <span className="hidden sm:inline text-neutral-400" aria-hidden="true">→</span>
                      <Select
                        options={fieldOptions.map((f) => ({ value: f.value, label: f.label }))}
                        placeholder="Skip this column"
                        value={columnMapping[header] || ''}
                        onChange={(e) =>
                          setColumnMapping((prev) => ({ ...prev, [header]: e.target.value }))
                        }
                        className="w-full sm:w-64"
                      />
                    </div>
                  ))}
                </div>
                <div className="flex justify-end gap-3 mt-6 pt-4 border-t border-neutral-100">
                  <Button variant="ghost" onClick={reset}>Cancel</Button>
                  <Button onClick={() => setStep('preview')} disabled={!archivedDirectory}>Validate & Preview</Button>
                </div>
              </Card>
            )}

            {step === 'preview' && (
              <Card>
                <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
                  <div>
                    <h2 className="text-lg font-semibold text-neutral-800">Import Preview</h2>
                    <div className="flex gap-4 mt-1">
                      <span className="text-sm text-neutral-500">{formatCount(parsedData.length)} total rows</span>
                    </div>
                  </div>
                  <Button variant="ghost" size="sm" onClick={reset}>
                    <X size={16} />
                    Cancel
                  </Button>
                </div>

                <ArchivedMatchesPanel
                  matches={plan.archived}
                  decisions={archivedDecisions}
                  onChange={setArchivedDecisions}
                  disabled={isImporting}
                />

                {activeTab === 'schools' && (
                  <DistrictWarnings
                    rows={parsedData.map((r, i) => { const m = mapRow(r); return { row: i + 2, school: m.name ?? '', district: m.district ?? '', state: m.state ?? '' }; })}
                  />
                )}

                <ProblemRows problems={problems} />

                <ScrollRegion label="File preview" className="border border-neutral-100 rounded-lg">
                  <table {...tableProps(previewSpecs, 'divide-y divide-neutral-100 text-sm')}>
                    <ColGroup specs={previewSpecs} />
                    <thead className="bg-neutral-50">
                      <tr>
                        <th className={headClass(previewSpecs[0])}>Row</th>
                        {Object.entries(columnMapping)
                          .filter(([, v]) => v)
                          .map(([h, v], i) => (
                            <th key={h} className={headClass(previewSpecs[i + 1])}>
                              {fieldOptions.find((f) => f.value === v)?.label || v}
                            </th>
                          ))}
                        <th className={headClass(previewSpecs[previewSpecs.length - 1])}>Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-50">
                      {parsedData.slice(0, 10).map((row, i) => {
                        const rowPlan = (activeTab === 'schools' ? plan.schoolRows : plan.contactRows)[i];
                        return (
                          <tr key={i} className={rowPlan?.status === 'problem' ? 'bg-red-50/50' : ''}>
                            <td className={`${cellClass(previewSpecs[0])} text-neutral-400`}>{i + 2}</td>
                            {Object.entries(columnMapping)
                              .filter(([, v]) => v)
                              .map(([h], ci) => (
                                <td key={h} className={`${cellClass(previewSpecs[ci + 1])} text-neutral-700 truncate`} title={String(row[h] ?? '')}>
                                  {row[h]}
                                </td>
                              ))}
                            <td className={cellClass(previewSpecs[previewSpecs.length - 1])}>
                              <RowStatusBadge row={rowPlan} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {parsedData.length > 10 && (
                    <p className="text-xs text-neutral-500 p-3 text-center bg-neutral-50">
                      Showing first 10 of {formatCount(parsedData.length)} rows
                    </p>
                  )}
                </ScrollRegion>

                <div className="flex justify-end gap-3 mt-6 pt-4 border-t border-neutral-100">
                  <Button variant="ghost" onClick={() => setStep('mapping')} disabled={isImporting}>Back to Mapping</Button>
                  <Button onClick={() => void save()} disabled={isImporting || !archivedDirectory || toSave === 0}>
                    {isImporting ? (
                      <>
                        <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                        Importing…
                      </>
                    ) : (
                      <>Import {toSave} row{toSave === 1 ? '' : 's'}</>
                    )}
                  </Button>
                </div>
              </Card>
            )}

            {step === 'done' && result && <DirectoryImportDone {...result} onAgain={reset} />}
          </>
        )}
      </div>
    </div>
  );
}
