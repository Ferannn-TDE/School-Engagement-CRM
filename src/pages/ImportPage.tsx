import { useState, useCallback, useEffect, useMemo } from 'react';
import { useDropzone } from 'react-dropzone';
import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { Upload, FileSpreadsheet, CheckCircle, AlertCircle, AlertTriangle, X, Download, Loader2, Users, School as SchoolIcon } from 'lucide-react';
import { Header } from '../components/layout/Header';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { LoadError } from '../components/common/ErrorBanner';
import { Select } from '../components/common/Select';
import { Badge } from '../components/common/Badge';
import { useAppContext } from '../context/useAppContext';
import { useUrlState } from '../hooks/useUrlState';
import { roleFromTitle } from '../utils/contactRoles';
import {
  isValidEmail,
  describeFileRejection,
  formatBytes,
  MAX_UPLOAD_BYTES,
} from '../utils/helpers';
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
import { importContactsBulk } from '../services/contactsService';
import { getDistricts, importSchoolsBulk } from '../services/schoolsService';
import { districtProblem, matchDistrict } from '../utils/districts';
import { fetchArchivedLookup, restoreItem } from '../services/archiveService';
import { ArchivedMatchesPanel } from '../components/imports/ArchivedMatchesPanel';
import { ActivityImport } from '../components/imports/ActivityImport';
import { SiueStudentImport } from '../components/imports/SiueStudentImport';
import {
  findArchivedMatches,
  isRowSkipped,
  restoredSchoolId,
} from '../utils/archivedMatches';
import type { ArchivedDecision, ArchivedLookup, ArchivedMatch, ImportRowRef } from '../utils/archivedMatches';
import toast from 'react-hot-toast';
import { useRole } from '../context/useRole';
import { loadErrorReason, NO_EDIT_ACCESS, writeErrorMessage } from '../utils/writeErrors';
import { ColGroup, cellClass, headClass, tableProps, type ColumnSpec } from '../components/common/tableColumns';

/** Name, County, City, Type, Status. */
const SCHOOL_PREVIEW: ColumnSpec[] = ['primary', 'text', 'text', { kind: 'text', width: '9rem' }, { kind: 'badge', width: '11rem' }];
/** Name, Email, Role, School. */
const CONTACT_PREVIEW: ColumnSpec[] = ['primary', { kind: 'text', width: '15rem' }, { kind: 'text', width: '9rem' }, { kind: 'text', width: '14rem' }];

/** Until the archived records have loaded; nothing can be imported before then. */
const NOT_LOADED: ArchivedLookup = { schools: [], contacts: [] };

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
}: {
  isParsing: boolean;
  isDragActive: boolean;
  idleLabel: string;
  hint: string;
}) {
  if (isParsing) {
    return (
      <>
        <Loader2 className="w-12 h-12 mx-auto mb-4 text-siue-red animate-spin" />
        <p className="text-lg text-neutral-700 mb-2">Reading your file…</p>
        <p className="text-sm text-neutral-500">This can take a moment for large spreadsheets.</p>
      </>
    );
  }
  return (
    <>
      <Upload className="w-12 h-12 mx-auto mb-4 text-neutral-400" />
      <p className="text-lg text-neutral-700 mb-2">
        {isDragActive ? 'Drop file here' : idleLabel}
      </p>
      <p className="text-sm text-neutral-500">{hint}</p>
    </>
  );
}

interface ValidationResult {
  row: number;
  field: string;
  message: string;
  severity: 'error' | 'warning';
}

interface CombinedPreview {
  schoolRows: ParsedRow[];
  contactRows: ParsedRow[];
  duplicateNames: string[];
  fileName: string;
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
        {problems.length} district name{problems.length === 1 ? '' : 's'} not matched. Those schools are saved without a district; no district is created.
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
  const { state, dispatch, addSchoolsBulk, reload } = useAppContext();
  const { canEdit } = useRole();

  // Archived schools and contacts (db/009). Rows that match one are listed in the
  // preview; the person restores the record or skips those rows (the default).
  // null until they have loaded, and after a failed load: importing without them would
  // add an archived school or contact a second time, so the import buttons wait.
  const [archivedLookup, setArchivedLookup] = useState<ArchivedLookup | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const lookup = archivedLookup ?? NOT_LOADED;
  const [archivedDecisions, setArchivedDecisions] = useState<Record<string, ArchivedDecision>>({});
  const refreshArchivedLookup = useCallback(async () => {
    try {
      setArchivedLookup(await fetchArchivedLookup());
      setLookupError(null);
    } catch (err) {
      console.error('fetchArchivedLookup failed:', err);
      setArchivedLookup(null);
      setLookupError(loadErrorReason(err));
    }
  }, []);
  useEffect(() => {
    void refreshArchivedLookup();
  }, [refreshArchivedLookup]);

  /** Restores the archived records the person chose to restore. Returns how many. */
  const restoreChosen = async (matches: ArchivedMatch[]): Promise<number> => {
    const chosen = matches.filter((m) => archivedDecisions[m.key] === 'restore');
    for (const m of chosen) await restoreItem(m.kind, m.id);
    return chosen.length;
  };

  // Single-entity import state
  // Three tabs: "Schools & contacts" (with "What's in your file?": both, schools only or
  // contacts only, each with its own template and the same rules as before),
  // "Activities" and "SIUE students" (db/033). Kept in the address (?tab=activities,
  // ?tab=students, ?file=schools) so links and Back work.
  const [tabRaw, setTabRaw] = useUrlState('tab', 'people');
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
    { kind: 'badge', width: '10rem' },
  ];
  const [validationErrors, setValidationErrors] = useState<ValidationResult[]>([]);
  const [fileName, setFileName] = useState('');
  const [step, setStep] = useState<'upload' | 'mapping' | 'preview' | 'done'>('upload');
  const [isImporting, setIsImporting] = useState(false);

  // Shared upload feedback. Only one tab is active at a time, and both reset
  // helpers clear these, so a single pair covers every dropzone on the page.
  const [isParsing, setIsParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);

  // Combined import state
  const [combinedPreview, setCombinedPreview] = useState<CombinedPreview | null>(null);
  const [combinedStep, setCombinedStep] = useState<'upload' | 'preview' | 'done'>('upload');
  const [combinedResult, setCombinedResult] = useState<{
    schoolsCreated: number; schoolsExisting: number; schoolsFailed: number;
    contactsCreated: number; contactsUpdated: number; contactsFailed: number;
    archivedRestored: number; archivedSkipped: number;
  } | null>(null);

  const fieldOptions = activeTab === 'contacts' ? CONTACT_FIELD_OPTIONS : SCHOOL_FIELD_OPTIONS;

  const combinedRefs = useMemo(() => {
    if (!combinedPreview) return { schools: [] as ImportRowRef[], contacts: [] as ImportRowRef[] };
    return {
      schools: combinedPreview.schoolRows.map((r, i) => ({
        label: `Schools row ${i + 1}`,
        schoolName: ((r['name'] as string) || '').trim(),
      })),
      contacts: combinedPreview.contactRows.map((r, i) => ({
        label: `Contacts row ${i + 1}`,
        schoolName: ((r['schoolName'] as string) || '').trim(),
        email: ((r['email'] as string) || '').trim(),
      })),
    };
  }, [combinedPreview]);
  const combinedMatches = useMemo(
    () => findArchivedMatches(lookup, [...combinedRefs.schools, ...combinedRefs.contacts]),
    [lookup, combinedRefs]
  );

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

      reader.onload = (e) => {
        try {
          const data = e.target?.result;
          if (!data) throw new Error('empty read result');

          const bytes = new Uint8Array(data as ArrayBuffer);
          const workbook = XLSX.read(bytes, { type: 'array' });
          const result = interpretCombinedWorkbook(
            workbook,
            state.schools.map((s) => s.name)
          );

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

          setCombinedPreview({ ...result.data, fileName: file.name });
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
    [state.schools]
  );

  const handleCombinedImport = async () => {
    if (!combinedPreview || !archivedLookup) return;
    setIsImporting(true);
    try {
      // ── Archived matches: restore what the person chose, skip the rest ─────
      const restored = await restoreChosen(combinedMatches);
      const keepSchool = combinedPreview.schoolRows.map((_, i) => !isRowSkipped(lookup, combinedRefs.schools[i], archivedDecisions));
      const keepContact = combinedPreview.contactRows.map((_, i) => !isRowSkipped(lookup, combinedRefs.contacts[i], archivedDecisions));
      const archivedSkipped = keepSchool.filter((k) => !k).length + keepContact.filter((k) => !k).length;

      // ── Schools ──────────────────────────────────────────────────────────────
      // importSchoolsBulk does a fresh DB pre-fetch so it handles duplicates
      // correctly even across sessions (not relying on potentially-stale state).
      const schoolResult = await importSchoolsBulk(
        combinedPreview.schoolRows
          .filter((r, i) => keepSchool[i] && (r['name'] as string)?.trim())
          .map((r) => ({
            name: (r['name'] as string).trim(),
            districtId: districtIdFor(r['district'] as string, r['state'] as string),
            county: (r['county'] as string) || '',
            address: (r['address'] as string) || '',
            city: (r['city'] as string) || '',
            // Only what the file says; never assume Illinois.
            state: ((r['state'] as string) || '').trim().toUpperCase(),
            zipCode: (r['zipCode'] as string) || '',
            // Left out when the file doesn't say, so an existing school keeps its type.
            schoolType: ((r['schoolType'] as string) || '').trim()
              ? ((r['schoolType'] as string).toLowerCase().includes('middle') ? 'middle_school' : 'high_school')
              : undefined,
          }))
      );

      // Dispatch only newly created schools — importSchoolsBulk returns new ones first
      dispatch({ type: 'ADD_SCHOOLS_BULK', payload: schoolResult.schools.slice(0, schoolResult.created) });

      // Build name→id map from ALL schools (new + existing returned by importSchoolsBulk)
      const nameToId = new Map<string, string>();
      for (const s of state.schools) nameToId.set(s.name.toLowerCase(), s.id);
      for (const s of schoolResult.schools) nameToId.set(s.name.toLowerCase(), s.id);
      // Restored schools aren't in state yet.
      for (const s of lookup.schools) {
        const id = restoredSchoolId(lookup, s.name, archivedDecisions);
        if (id) nameToId.set(s.name.toLowerCase(), id);
      }

      // ── Contacts ─────────────────────────────────────────────────────────────
      const contactsToImport = combinedPreview.contactRows
        .filter((_, i) => keepContact[i])
        .map((r) => ({
          firstName: (r['firstName'] as string) || '',
          lastName: (r['lastName'] as string) || '',
          email: ((r['email'] as string) || '').trim(),
          phone: (r['phone'] as string) || undefined,
          title: ((r['role'] as string) || '').trim(),
          role: roleFromTitle(r['role'] as string),
          schoolId: nameToId.get(((r['schoolName'] as string) || '').toLowerCase()) ?? '',
        }))
        .filter((c) => c.firstName && c.email && isValidEmail(c.email));

      const contactResult = await importContactsBulk(contactsToImport);

      // Dispatch newly created contacts only
      dispatch({ type: 'ADD_CONTACTS_BULK', payload: contactResult.contacts.slice(0, contactResult.created) });

      const stats = {
        schoolsCreated: schoolResult.created,
        schoolsExisting: schoolResult.existing,
        schoolsFailed: schoolResult.failed,
        contactsCreated: contactResult.created,
        contactsUpdated: contactResult.updated,
        contactsFailed: contactResult.failed,
        archivedRestored: restored,
        archivedSkipped,
      };

      setCombinedResult(stats);
      if (restored > 0) await reload();
      void refreshArchivedLookup();
      setCombinedStep('done');

      const totalNew = stats.schoolsCreated + stats.contactsCreated;
      const totalUpdated = stats.contactsUpdated;
      const totalFailed = stats.schoolsFailed + stats.contactsFailed;

      if (totalFailed === 0) {
        toast.success(`Import complete — ${totalNew} new, ${totalUpdated} updated`);
      } else {
        toast.error(
          `Import finished, but ${totalFailed} record${totalFailed !== 1 ? 's' : ''} couldn't be saved. See the summary below.`
        );
      }
    } catch (err) {
      console.error('Combined import failed:', err);
      setParseError(
        'The import could not be completed and nothing was saved. Check your internet connection and try again.'
      );
      setCombinedStep('upload');
      toast.error(writeErrorMessage(err, 'Import failed — nothing was saved'));
    } finally {
      setIsImporting(false);
    }
  };

  const resetCombined = () => {
    setArchivedDecisions({});
    setCombinedPreview(null);
    setCombinedStep('upload');
    setCombinedResult(null);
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

      reader.onload = (e) => {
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

  const singleRefs = useMemo<ImportRowRef[]>(
    () =>
      parsedData.map((row, i) => {
        const mapped: Record<string, string> = {};
        for (const [header, field] of Object.entries(columnMapping)) {
          if (field && row[header] !== undefined) mapped[field] = String(row[header]).trim();
        }
        return activeTab === 'contacts'
          ? { label: `Row ${i + 1}`, schoolName: mapped.schoolId, email: mapped.email }
          : { label: `Row ${i + 1}`, schoolName: mapped.name };
      }),
    [parsedData, columnMapping, activeTab]
  );
  const singleMatches = useMemo(() => findArchivedMatches(lookup, singleRefs), [lookup, singleRefs]);

  /** How a row that matches an archived record will be handled, for the Status column. */
  const archivedStatus = (ref: ImportRowRef | undefined): ArchivedDecision | null => {
    if (!ref || findArchivedMatches(lookup, [ref]).length === 0) return null;
    return isRowSkipped(lookup, ref, archivedDecisions) ? 'skip' : 'restore';
  };
  const archivedBadge = (status: ArchivedDecision) =>
    status === 'skip' ? (
      <Badge variant="default">Archived — skip</Badge>
    ) : (
      <Badge variant="info">Archived — restore</Badge>
    );
  const singleSkippedCount = singleRefs.filter(
    (ref, i) =>
      archivedStatus(ref) === 'skip' &&
      !validationErrors.some((e) => e.row === i && e.severity === 'error')
  ).length;

  const validateData = () => {
    const errors: ValidationResult[] = [];

    if (activeTab === 'contacts') {
      parsedData.forEach((row, i) => {
        const mapped = mapRow(row);
        if (!mapped.firstName) errors.push({ row: i, field: 'firstName', message: 'Missing first name', severity: 'error' });
        if (!mapped.lastName) errors.push({ row: i, field: 'lastName', message: 'Missing last name', severity: 'error' });
        if (!mapped.email) {
          errors.push({ row: i, field: 'email', message: 'Missing email', severity: 'error' });
        } else if (!isValidEmail(mapped.email)) {
          errors.push({ row: i, field: 'email', message: 'Invalid email format', severity: 'error' });
        }
        const existingEmail = state.contacts.find((c) => c.email.toLowerCase() === mapped.email?.toLowerCase());
        if (existingEmail) {
          errors.push({ row: i, field: 'email', message: 'Duplicate email (already exists)', severity: 'warning' });
        }
        if (mapped.schoolId) {
          const schoolMatch = state.schools.find(
            (s) => s.name.toLowerCase() === mapped.schoolId.toLowerCase()
          );
          // A school that is archived is listed under "rows that match archived records" instead.
          const archivedSchool = lookup.schools.some((s) => s.name.toLowerCase() === mapped.schoolId.toLowerCase());
          if (!schoolMatch && !archivedSchool) {
            errors.push({ row: i, field: 'schoolId', message: `School "${mapped.schoolId}" not found — row will be skipped`, severity: 'error' });
          }
        }
      });
    } else {
      parsedData.forEach((row, i) => {
        const mapped = mapRow(row);
        if (!mapped.name) errors.push({ row: i, field: 'name', message: 'Missing school name', severity: 'error' });
        if (!mapped.county) errors.push({ row: i, field: 'county', message: 'Missing county', severity: 'error' });
        const dup = state.schools.find((s) => s.name.toLowerCase() === mapped.name?.toLowerCase());
        if (dup) errors.push({ row: i, field: 'name', message: 'School already exists — will be skipped', severity: 'warning' });
      });
    }

    setValidationErrors(errors);
    setStep('preview');
  };

  const mapRow = (row: ParsedRow): Record<string, string> => {
    const mapped: Record<string, string> = {};
    for (const [header, field] of Object.entries(columnMapping)) {
      if (field && row[header] !== undefined) {
        mapped[field] = String(row[header]).trim();
      }
    }
    return mapped;
  };

  const handleImport = async () => {
    if (!archivedLookup) return;
    setIsImporting(true);
    try {
      const errorRows = new Set(validationErrors.filter((e) => e.severity === 'error').map((e) => e.row));
      // Archived matches: restore what the person chose; rows matching a record they
      // skipped are left out, like rows with errors.
      const restored = await restoreChosen(singleMatches);
      parsedData.forEach((_, i) => {
        if (isRowSkipped(lookup, singleRefs[i], archivedDecisions)) errorRows.add(i);
      });

      if (activeTab === 'contacts') {
        const validContacts = parsedData
          .map((row, i) => ({ row, i }))
          .filter(({ i }) => !errorRows.has(i))
          .map(({ row }) => {
            const mapped = mapRow(row);
            const school = state.schools.find(
              (s) => s.name.toLowerCase() === (mapped.schoolId || '').toLowerCase()
            );
            return {
              firstName: mapped.firstName || '',
              lastName: mapped.lastName || '',
              email: mapped.email || '',
              phone: mapped.phone || undefined,
              title: (mapped.role || '').trim() || undefined,
              role: roleFromTitle(mapped.role),
              schoolId: school?.id ?? restoredSchoolId(lookup, mapped.schoolId || '', archivedDecisions) ?? '',
              isActive: true,
              dataSource: 'imported' as const,
              isVerified: false as const,
              notes: mapped.notes || undefined,
            };
          });

        const result = await importContactsBulk(validContacts);
        dispatch({ type: 'ADD_CONTACTS_BULK', payload: result.contacts.slice(0, result.created) });
        toast.success(`Imported ${result.created} new, ${result.updated} updated (${result.failed + errorRows.size} skipped/failed)`);
      } else {
        // Restored archived schools already exist, so they aren't added again.
        const existingNames = new Set([
          ...state.schools.map((s) => s.name.toLowerCase()),
          ...lookup.schools.map((s) => s.name.toLowerCase()),
        ]);
        const validSchools = parsedData
          .map((row, i) => ({ row, i }))
          .filter(({ i }) => !errorRows.has(i))
          .map(({ row }) => {
            const mapped = mapRow(row);
            return {
              name: mapped.name || '',
              districtId: districtIdFor(mapped.district, mapped.state),
              county: mapped.county || '',
              address: mapped.address || '',
              city: mapped.city || '',
              state: (mapped.state || '').trim().toUpperCase(),
              zipCode: mapped.zipCode || '',
              schoolType: (mapped.schoolType === 'middle_school' ? 'middle_school' : 'high_school') as 'high_school' | 'middle_school',
              isActive: true,
              dataSource: 'imported' as const,
              isVerified: false as const,
              notes: mapped.notes || undefined,
            };
          })
          .filter((s) => !existingNames.has(s.name.toLowerCase()));

        await addSchoolsBulk(validSchools);
        toast.success(`Imported ${validSchools.length} schools (${errorRows.size + (parsedData.length - validSchools.length - errorRows.size)} skipped)`);
      }
      if (restored > 0) {
        toast.success(`Restored ${restored} archived record${restored !== 1 ? 's' : ''}`);
        await reload();
      }
      void refreshArchivedLookup();
      setStep('done');
    } catch (err) {
      console.error('Import failed:', err);
      setParseError(
        'The import could not be completed and nothing was saved. Check your internet connection and try again.'
      );
      toast.error(writeErrorMessage(err, 'Import failed — nothing was saved'));
    } finally {
      setIsImporting(false);
    }
  };

  const reset = () => {
    setArchivedDecisions({});
    setParsedData([]);
    setHeaders([]);
    setColumnMapping({});
    setValidationErrors([]);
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
    maxSize: MAX_UPLOAD_BYTES,
    disabled: isParsing,
    onDrop: (files) => { if (files[0]) parseFile(files[0]); },
    onDropRejected: (rejections) => {
      const message = describeFileRejection(rejections[0], 'a CSV or Excel file (.csv, .xlsx, .xls)');
      setParseError(message);
      toast.error(message);
    },
  });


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

        {lookupError && activeTab !== 'activities' && activeTab !== 'students' && (
          <LoadError
            title="Archived schools and contacts couldn’t be loaded, so importing is paused"
            message={`${lookupError} Without them, an archived record could be added a second time.`}
            onRetry={() => void refreshArchivedLookup()}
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
                  className={`border-2 border-dashed rounded-lg p-12 text-center transition-colors ${
                    isParsing
                      ? 'border-neutral-200 bg-neutral-50 cursor-wait'
                      : isCombinedDragActive
                        ? 'border-siue-red bg-red-50 cursor-pointer'
                        : 'border-neutral-300 hover:border-siue-red cursor-pointer'
                  }`}
                >
                  <input {...getCombinedInputProps()} />
                  <DropzoneBody
                    isParsing={isParsing}
                    isDragActive={isCombinedDragActive}
                    idleLabel="Drag and drop Excel file, or click to browse"
                    hint={`Accepts .xlsx or .xls files with Schools + Contacts sheets — up to ${formatBytes(MAX_UPLOAD_BYTES)}`}
                  />
                </div>
                <div className="mt-4 p-4 bg-neutral-50 rounded-lg text-sm text-neutral-600 space-y-1">
                  <p className="font-medium text-neutral-700">Expected column names:</p>
                  <p><span className="font-mono text-xs bg-white px-1.5 py-0.5 rounded border border-neutral-200">Schools sheet:</span> name, district, county, address, city, state, zipCode, schoolType</p>
                  <p><span className="font-mono text-xs bg-white px-1.5 py-0.5 rounded border border-neutral-200">Contacts sheet:</span> firstName, lastName, email, phone, role, schoolName</p>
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
                    <p className="text-2xl font-bold text-neutral-800">{combinedPreview.schoolRows.length}</p>
                    {combinedPreview.duplicateNames.length > 0 && (
                      <p className="text-xs text-warning mt-1">
                        {combinedPreview.duplicateNames.length} already exist and won’t be changed. Updating existing schools from a combined file is turned off for now; contacts in the file are still added to them.
                      </p>
                    )}
                    <p className="text-xs text-neutral-500 mt-1">
                      {combinedPreview.schoolRows.length - combinedPreview.duplicateNames.length} new schools
                    </p>
                  </div>
                  <div className="p-4 bg-neutral-50 rounded-lg">
                    <div className="flex items-center gap-2 mb-2">
                      <Users size={16} className="text-siue-red" />
                      <p className="text-base font-semibold text-neutral-800">Contacts</p>
                    </div>
                    <p className="text-2xl font-bold text-neutral-800">{combinedPreview.contactRows.length}</p>
                    <p className="text-xs text-neutral-500 mt-1">will be linked by school name</p>
                  </div>
                </div>

                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800 flex items-start gap-2 mb-6">
                  <AlertCircle size={16} className="shrink-0 mt-0.5" />
                  <span>All imported records will be marked <strong>Unverified</strong>. Review them on the Schools and Contacts pages before treating them as confirmed data.</span>
                </div>

                <ArchivedMatchesPanel
                  matches={combinedMatches}
                  decisions={archivedDecisions}
                  onChange={setArchivedDecisions}
                  disabled={isImporting}
                />

                <DistrictWarnings
                  rows={combinedPreview.schoolRows.map((r, i) => ({ row: i + 2, school: String(r['name'] ?? ''), district: String(r['district'] ?? ''), state: String(r['state'] ?? '') }))}
                />

                {/* Schools preview table */}
                {combinedPreview.schoolRows.length > 0 && (
                  <div className="mb-4">
                    <p className="text-xs font-semibold text-neutral-500 uppercase tracking-wider mb-2">Schools to import</p>
                    <div className="overflow-x-auto border border-neutral-100 rounded-lg">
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
                            const isDup = combinedPreview.duplicateNames.some(
                              (n) => n.toLowerCase() === ((row['name'] as string) ?? '').toLowerCase()
                            );
                            return (
                              <tr key={i} className={isDup ? 'bg-amber-50/50' : ''}>
                                <td className={`${cellClass(SCHOOL_PREVIEW[0])} truncate font-medium text-neutral-700`}>{row['name'] as string}</td>
                                <td className={`${cellClass(SCHOOL_PREVIEW[1])} truncate text-neutral-500`}>{row['county'] as string}</td>
                                <td className={`${cellClass(SCHOOL_PREVIEW[2])} truncate text-neutral-500`}>{row['city'] as string}</td>
                                <td className={`${cellClass(SCHOOL_PREVIEW[3])} truncate text-neutral-500`}>{row['schoolType'] as string}</td>
                                <td className={cellClass(SCHOOL_PREVIEW[4])}>
                                  {archivedStatus(combinedRefs.schools[i]) ? (
                                    archivedBadge(archivedStatus(combinedRefs.schools[i])!)
                                  ) : isDup ? (
                                    <Badge variant="warning">Exists — not changed</Badge>
                                  ) : (
                                    <Badge variant="success">New</Badge>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                      {combinedPreview.schoolRows.length > 8 && (
                        <p className="text-xs text-neutral-500 p-3 text-center bg-neutral-50">
                          Showing first 8 of {combinedPreview.schoolRows.length} schools
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {/* Contacts preview table */}
                {combinedPreview.contactRows.length > 0 && (
                  <div className="mb-6">
                    <p className="text-xs font-semibold text-neutral-500 uppercase tracking-wider mb-2">Contacts to import</p>
                    <div className="overflow-x-auto border border-neutral-100 rounded-lg">
                      <table {...tableProps(CONTACT_PREVIEW, 'divide-y divide-neutral-100 text-sm')}>
                        <ColGroup specs={CONTACT_PREVIEW} />
                        <thead className="bg-neutral-50">
                          <tr>
                            {['Name', 'Email', 'Role', 'School'].map((h, i) => (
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
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {combinedPreview.contactRows.length > 8 && (
                        <p className="text-xs text-neutral-500 p-3 text-center bg-neutral-50">
                          Showing first 8 of {combinedPreview.contactRows.length} contacts
                        </p>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex justify-end gap-3 pt-4 border-t border-neutral-100">
                  <Button variant="ghost" onClick={resetCombined} disabled={isImporting}>Cancel</Button>
                  <Button
                    onClick={() => void handleCombinedImport()}
                    disabled={
                      isImporting || !archivedLookup ||
                      (combinedPreview.schoolRows.length - combinedPreview.duplicateNames.length === 0 &&
                        combinedPreview.contactRows.length === 0)
                    }
                  >
                    {isImporting ? (
                      <>
                        <Loader2 size={16} className="animate-spin" />
                        Importing…
                      </>
                    ) : combinedPreview.schoolRows.length - combinedPreview.duplicateNames.length === 0 &&
                      combinedPreview.contactRows.length === 0 ? (
                      <>Nothing new to import</>
                    ) : (
                      <>Import {combinedPreview.schoolRows.length - combinedPreview.duplicateNames.length} Schools + {combinedPreview.contactRows.length} Contacts</>
                    )}
                  </Button>
                </div>
              </Card>
            )}

            {combinedStep === 'done' && combinedResult && (
              <Card>
                <div className="text-center py-8">
                  <CheckCircle size={48} className="mx-auto mb-4 text-success" />
                  <h2 className="text-xl font-semibold text-neutral-800 mb-2">Import Complete</h2>
                  <div className="grid grid-cols-2 gap-4 max-w-sm mx-auto mb-6 text-left">
                    <div className="p-3 bg-neutral-50 rounded-lg">
                      <p className="text-xs font-semibold text-neutral-500 uppercase tracking-wider mb-1">Schools</p>
                      <p className="text-sm text-neutral-700"><strong className="text-success">{combinedResult.schoolsCreated}</strong> new</p>
                      <p className="text-sm text-neutral-700"><strong className="text-info">{combinedResult.schoolsExisting}</strong> already existed, not changed</p>
                      {combinedResult.schoolsFailed > 0 && (
                        <p className="text-sm text-neutral-700"><strong className="text-error">{combinedResult.schoolsFailed}</strong> failed</p>
                      )}
                    </div>
                    <div className="p-3 bg-neutral-50 rounded-lg">
                      <p className="text-xs font-semibold text-neutral-500 uppercase tracking-wider mb-1">Contacts</p>
                      <p className="text-sm text-neutral-700"><strong className="text-success">{combinedResult.contactsCreated}</strong> new</p>
                      <p className="text-sm text-neutral-700"><strong className="text-info">{combinedResult.contactsUpdated}</strong> updated</p>
                      {combinedResult.contactsFailed > 0 && (
                        <p className="text-sm text-neutral-700"><strong className="text-error">{combinedResult.contactsFailed}</strong> failed</p>
                      )}
                    </div>
                  </div>
                  {(combinedResult.archivedRestored > 0 || combinedResult.archivedSkipped > 0) && (
                    <p className="text-sm text-neutral-600 mb-4">
                      Archived records: <strong>{combinedResult.archivedRestored}</strong> restored,{' '}
                      <strong>{combinedResult.archivedSkipped}</strong> row{combinedResult.archivedSkipped !== 1 ? 's' : ''} skipped.
                    </p>
                  )}
                  <p className="text-sm text-amber-700 bg-amber-50 rounded-lg px-4 py-2 inline-block mb-6">
                    New records are marked <strong>Unverified</strong> — navigate to Schools to review and verify.
                  </p>
                  <div className="flex justify-center gap-3">
                    <Button variant="secondary" onClick={resetCombined}>Import More</Button>
                  </div>
                </div>
              </Card>
            )}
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
                  className={`border-2 border-dashed rounded-lg p-12 text-center transition-colors ${
                    isParsing
                      ? 'border-neutral-200 bg-neutral-50 cursor-wait'
                      : isDragActive
                        ? 'border-siue-red bg-red-50 cursor-pointer'
                        : 'border-neutral-300 hover:border-siue-red cursor-pointer'
                  }`}
                >
                  <input {...getInputProps()} />
                  <DropzoneBody
                    isParsing={isParsing}
                    isDragActive={isDragActive}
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
                      {fileName} - {parsedData.length} rows found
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
                  <Button onClick={validateData} disabled={!archivedLookup}>Validate & Preview</Button>
                </div>
              </Card>
            )}

            {step === 'preview' && (
              <Card>
                <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
                  <div>
                    <h2 className="text-lg font-semibold text-neutral-800">Import Preview</h2>
                    <div className="flex gap-4 mt-1">
                      <span className="text-sm text-neutral-500">{parsedData.length} total rows</span>
                      {validationErrors.filter((e) => e.severity === 'error').length > 0 && (
                        <Badge variant="error">
                          <AlertCircle size={12} className="mr-1" />
                          {validationErrors.filter((e) => e.severity === 'error').length} errors
                        </Badge>
                      )}
                      {validationErrors.filter((e) => e.severity === 'warning').length > 0 && (
                        <Badge variant="warning">
                          {validationErrors.filter((e) => e.severity === 'warning').length} warnings
                        </Badge>
                      )}
                    </div>
                  </div>
                  <Button variant="ghost" size="sm" onClick={reset}>
                    <X size={16} />
                    Cancel
                  </Button>
                </div>

                <ArchivedMatchesPanel
                  matches={singleMatches}
                  decisions={archivedDecisions}
                  onChange={setArchivedDecisions}
                  disabled={isImporting}
                />

                {activeTab === 'schools' && (
                  <DistrictWarnings
                    rows={parsedData.map((r, i) => { const m = mapRow(r); return { row: i + 2, school: m.name ?? '', district: m.district ?? '', state: m.state ?? '' }; })}
                  />
                )}

                {validationErrors.length > 0 && (
                  <div className="mb-4 p-4 bg-red-50 rounded-lg border border-red-100">
                    <h4 className="text-sm font-medium text-error mb-2">Validation Issues</h4>
                    <ul className="space-y-1 max-h-40 overflow-y-auto">
                      {validationErrors.slice(0, 20).map((err, i) => (
                        <li key={i} className="text-xs flex items-center gap-2">
                          <span className={err.severity === 'error' ? 'text-error' : 'text-warning'}>
                            {err.severity === 'error' ? <AlertCircle size={12} /> : '⚠'}
                          </span>
                          <span className="text-neutral-600">
                            Row {err.row + 1}: {err.message} ({err.field})
                          </span>
                        </li>
                      ))}
                      {validationErrors.length > 20 && (
                        <li className="text-xs text-neutral-500">
                          ...and {validationErrors.length - 20} more issues
                        </li>
                      )}
                    </ul>
                  </div>
                )}

                <div className="overflow-x-auto border border-neutral-100 rounded-lg">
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
                        const rowErrors = validationErrors.filter((e) => e.row === i);
                        const hasError = rowErrors.some((e) => e.severity === 'error');
                        return (
                          <tr key={i} className={hasError ? 'bg-red-50/50' : ''}>
                            <td className={`${cellClass(previewSpecs[0])} text-neutral-400`}>{i + 1}</td>
                            {Object.entries(columnMapping)
                              .filter(([, v]) => v)
                              .map(([h], ci) => (
                                <td key={h} className={`${cellClass(previewSpecs[ci + 1])} text-neutral-700 truncate`} title={String(row[h] ?? '')}>
                                  {row[h]}
                                </td>
                              ))}
                            <td className={cellClass(previewSpecs[previewSpecs.length - 1])}>
                              {!hasError && archivedStatus(singleRefs[i]) ? (
                                archivedBadge(archivedStatus(singleRefs[i])!)
                              ) : hasError ? (
                                <Badge variant="error">Error</Badge>
                              ) : rowErrors.length > 0 ? (
                                <Badge variant="warning">Warning</Badge>
                              ) : (
                                <Badge variant="success">
                                  <CheckCircle size={12} className="mr-1" />
                                  OK
                                </Badge>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {parsedData.length > 10 && (
                    <p className="text-xs text-neutral-500 p-3 text-center bg-neutral-50">
                      Showing first 10 of {parsedData.length} rows
                    </p>
                  )}
                </div>

                <div className="flex justify-end gap-3 mt-6 pt-4 border-t border-neutral-100">
                  <Button variant="ghost" onClick={() => setStep('mapping')} disabled={isImporting}>Back to Mapping</Button>
                  <Button onClick={() => void handleImport()} disabled={isImporting || !archivedLookup}>
                    {isImporting ? (
                      <>
                        <Loader2 size={16} className="animate-spin" />
                        Importing…
                      </>
                    ) : (
                      <>Import {parsedData.length - validationErrors.filter((e) => e.severity === 'error').length - singleSkippedCount} Valid Rows</>
                    )}
                  </Button>
                </div>
              </Card>
            )}

            {step === 'done' && (
              <Card>
                <div className="text-center py-8">
                  <CheckCircle size={48} className="mx-auto mb-4 text-success" />
                  <h2 className="text-xl font-semibold text-neutral-800 mb-2">Import Complete</h2>
                  <p className="text-neutral-400 mb-6">
                    Your data has been successfully imported as <strong>Unverified</strong> records.
                  </p>
                  <Button onClick={reset}>Import More Data</Button>
                </div>
              </Card>
            )}
          </>
        )}
      </div>
    </div>
  );
}
