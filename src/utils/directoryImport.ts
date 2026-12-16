// School and contact uploads: what each file row will do, decided before anything is saved.
// The whole upload is then saved in one step (db/042 import_directory), and every result
// comes back under its row's own key, so nothing depends on the order rows finish in (A04).
//
// Schools are matched by name, city and state (A03): same-named schools in different towns
// stay separate. A school already in the list is used, never changed (A02). Contacts are
// matched by email, or by name plus school when the file gives no email.
import type { ArchivedDecision, ArchivedMatch } from './archivedMatches';
import { isValidEmail } from './helpers';
import { formatCount } from './numbers';

export interface DirectorySchool { id: string; name: string; city: string; state: string }
export interface DirectoryContact { id: string; name: string; email: string; schoolId: string }
export interface Directory { schools: DirectorySchool[]; contacts: DirectoryContact[] }

export interface FileSchool {
  name: string; city: string; state: string;
  county?: string; address?: string; zipCode?: string; schoolType?: string; notes?: string;
  districtId?: number;
}
export interface FileContact {
  firstName: string; lastName: string; email: string;
  phone?: string; title?: string; notes?: string;
  schoolName: string; schoolCity?: string; schoolState?: string;
}

export type RowStatus = 'new' | 'update' | 'existing' | 'restore' | 'skip' | 'problem';
export interface RowPlan { key: string; status: RowStatus; /** Why, for a problem or a skip. */ note?: string }

export interface SchoolPayload {
  key: string; name: string; district_id: number | null; county: string; address: string; city: string;
  state: string; zip: string; type: string; notes: string;
}
export interface ContactPayload {
  key: string; name: string; email: string; phone: string; title: string; notes: string;
  school_id?: string; school_key?: string;
}

export interface DirectoryPlan {
  schoolRows: RowPlan[];
  contactRows: RowPlan[];
  schools: SchoolPayload[];
  contacts: ContactPayload[];
  restoreSchools: string[];
  restoreContacts: number[];
  /** Archived records the rows match, for the restore-or-skip panel. */
  archived: ArchivedMatch[];
}

const norm = (s: string | undefined) => (s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const place = (s: { city: string; state: string }) => [s.city, s.state].filter(Boolean).join(', ');

type Found<T> = { kind: 'none' } | { kind: 'one'; school: T } | { kind: 'many'; schools: T[] };

/**
 * The school a row names. A city or state that is given must not disagree; one left blank,
 * in the file or on the record, doesn't rule a school out. An exact match wins over a
 * blank one, and two that fit equally are reported, never guessed.
 */
export function findSchool<T extends { name: string; city: string; state: string }>(
  row: { name: string; city?: string; state?: string }, schools: T[],
): Found<T> {
  const agrees = (a: string | undefined, b: string | undefined) => !norm(a) || !norm(b) || norm(a) === norm(b);
  const fits = schools.filter((s) => norm(s.name) === norm(row.name) && agrees(row.city, s.city) && agrees(row.state, s.state));
  if (fits.length === 0) return { kind: 'none' };
  if (fits.length === 1) return { kind: 'one', school: fits[0] };
  const exact = fits.filter((s) => norm(s.city) === norm(row.city) && norm(s.state) === norm(row.state));
  return exact.length === 1 ? { kind: 'one', school: exact[0] } : { kind: 'many', schools: fits };
}

const manyNote = (name: string, schools: { city: string; state: string }[]) => {
  const places = [...new Set(schools.map(place))].filter(Boolean);
  return places.length > 1
    ? `More than one school is called “${name.trim()}” (${places.slice(0, 4).join('; ')}). Add its city and state to the file.`
    : `More than one school is called “${name.trim()}” in the same place. Fix the duplicate schools first.`;
};

export function planDirectoryImport(input: {
  schools: FileSchool[];
  contacts: FileContact[];
  live: Directory;
  archived: Directory;
  decisions: Record<string, ArchivedDecision>;
  /** One sheet only: also needs a school's county and a contact's last name, and refuses a
   *  contact whose school isn't in the list (the two-sheet file saves it with no school). */
  oneSheet: boolean;
  /** How rows are named in the archived panel, e.g. "Contacts row 2". */
  label: (kind: 'school' | 'contact', index: number) => string;
}): DirectoryPlan {
  const { live, archived, decisions } = input;
  const matches = new Map<string, ArchivedMatch>();
  /** Notes the match and returns whether the person chose to restore the record. */
  const archivedMatch = (kind: 'school' | 'contact', id: string, label: string, row: string): boolean => {
    const key = `${kind}:${id}`;
    const m = matches.get(key) ?? { key, kind, id, label, rows: [] };
    if (!m.rows.includes(row)) m.rows.push(row);
    matches.set(key, m);
    return decisions[key] === 'restore';
  };

  // Every school a contact can go to: the listed ones, the file's new ones, and restored ones.
  type Target = DirectorySchool & { key?: string };
  const targets: Target[] = [...live.schools];
  const skipped: Target[] = [];
  const plan: DirectoryPlan = { schoolRows: [], contactRows: [], schools: [], contacts: [], restoreSchools: [], restoreContacts: [], archived: [] };

  const archivedSchool = (row: { name: string; city?: string; state?: string }, label: string): { target?: Target; note?: string } | null => {
    const found = findSchool(row, archived.schools);
    if (found.kind === 'none') return null;
    if (found.kind === 'many') return { note: manyNote(row.name, found.schools) };
    const s = found.school;
    if (!archivedMatch('school', s.id, `${s.name}${place(s) ? ` (${place(s)})` : ''}`, label)) return { note: 'Matches an archived school' };
    if (!plan.restoreSchools.includes(s.id)) {
      plan.restoreSchools.push(s.id);
      targets.push(s);
    }
    return { target: s };
  };

  input.schools.forEach((row, i) => {
    const key = `s${i}`;
    const add = (status: RowStatus, note?: string) => plan.schoolRows.push({ key, status, note });
    if (!norm(row.name)) return add('problem', 'Missing school name');
    const found = findSchool(row, targets);
    if (found.kind === 'many') return add('problem', manyNote(row.name, found.schools));
    if (found.kind === 'one') return add('existing', found.school.key ? 'Listed more than once in the file' : undefined);
    const old = archivedSchool(row, input.label('school', i));
    if (old) {
      if (old.target) return add('restore');
      skipped.push({ id: '', name: row.name, city: row.city, state: row.state });
      return add(old.note === 'Matches an archived school' ? 'skip' : 'problem', old.note);
    }
    if (!norm(row.state)) return add('problem', 'Missing state');
    if (input.oneSheet && !norm(row.county)) return add('problem', 'Missing county');
    targets.push({ id: '', key, name: row.name, city: row.city, state: row.state });
    plan.schools.push({
      key, name: row.name.trim(), district_id: row.districtId ?? null, county: row.county ?? '', address: row.address ?? '',
      city: row.city, state: row.state, zip: row.zipCode ?? '', type: row.schoolType ?? '', notes: row.notes ?? '',
    });
    add('new');
  });

  input.contacts.forEach((row, i) => {
    const key = `c${i}`;
    const label = input.label('contact', i);
    const add = (status: RowStatus, note?: string) => plan.contactRows.push({ key, status, note });
    const name = `${row.firstName} ${row.lastName}`.trim().replace(/\s+/g, ' ');
    const email = row.email.trim();
    if (!norm(row.firstName)) return add('problem', 'Missing first name');
    if (input.oneSheet && !norm(row.lastName)) return add('problem', 'Missing last name');
    if (email && !isValidEmail(email)) return add('problem', `“${email}” isn’t a valid email`);

    let school: Target | undefined;
    if (norm(row.schoolName)) {
      const where = { name: row.schoolName, city: row.schoolCity, state: row.schoolState };
      const found = findSchool(where, targets);
      if (found.kind === 'many') return add('problem', manyNote(row.schoolName, found.schools));
      if (found.kind === 'one') school = found.school;
      else {
        const old = archivedSchool(where, label);
        if (old && !old.target) return add(old.note === 'Matches an archived school' ? 'skip' : 'problem', old.note);
        school = old?.target;
        if (!school && findSchool(where, skipped).kind !== 'none') return add('skip', 'Its school’s row is left out');
        if (!school && input.oneSheet) return add('problem', `School “${row.schoolName.trim()}” isn’t in the list`);
      }
    }
    if (!email && !school) {
      return add('problem', norm(row.schoolName)
        ? `No email, and school “${row.schoolName.trim()}” isn’t in the list, so it can’t be matched`
        : 'No email and no school, so it can’t be matched');
    }

    const same = (c: DirectoryContact) => (email
      ? norm(c.email) === norm(email)
      : norm(c.name) === norm(name) && !!school?.id && c.schoolId === school.id);
    const current = live.contacts.filter(same);
    if (!email && current.length > 1) return add('problem', `No email, and ${formatCount(current.length)} contacts at that school are called ${name}`);
    let restoring = false;
    if (!current.length) {
      const old = archived.contacts.find(same);
      if (old) {
        if (!archivedMatch('contact', old.id, `${old.name}${old.email ? ` (${old.email})` : ''}`, label)) return add('skip', 'Matches an archived contact');
        if (!plan.restoreContacts.includes(Number(old.id))) plan.restoreContacts.push(Number(old.id));
        restoring = true;
      }
    }
    plan.contacts.push({
      key, name, email, phone: row.phone?.trim() ?? '', title: row.title?.trim() ?? '', notes: row.notes?.trim() ?? '',
      ...(school?.key ? { school_key: school.key } : school ? { school_id: school.id } : {}),
    });
    add(restoring ? 'restore' : current.length ? 'update' : 'new');
  });

  plan.archived = [...matches.values()];
  return plan;
}

/** One saved row's result, as import_directory returns it. */
export interface DirectoryRowResult { outcome: 'created' | 'updated' | 'existing' | 'failed'; id?: string | number; error?: string }
export interface DirectoryResult {
  importId: string;
  schools: Record<string, DirectoryRowResult>;
  contacts: Record<string, DirectoryRowResult>;
}

export interface DirectorySummary {
  schoolsCreated: number; schoolsExisting: number; contactsCreated: number; contactsUpdated: number; contactsUnchanged: number;
  restored: number; skipped: number;
  /** Every row that wasn't saved, with the reason: refused in the preview or by the database. */
  problems: { label: string; reason: string }[];
}

export function summarizeDirectoryImport(plan: DirectoryPlan, result: DirectoryResult, label: (kind: 'school' | 'contact', index: number) => string): DirectorySummary {
  const count = (rows: Record<string, DirectoryRowResult>, outcome: string) => Object.values(rows).filter((r) => r.outcome === outcome).length;
  const problems: DirectorySummary['problems'] = [];
  for (const [kind, rows, results] of [['school', plan.schoolRows, result.schools], ['contact', plan.contactRows, result.contacts]] as const) {
    rows.forEach((r, i) => {
      const reason = r.status === 'problem' ? r.note : results[r.key]?.outcome === 'failed' ? results[r.key].error : undefined;
      if (reason) problems.push({ label: label(kind, i), reason });
    });
  }
  return {
    schoolsCreated: count(result.schools, 'created'),
    schoolsExisting: plan.schoolRows.filter((r) => r.status === 'existing').length + count(result.schools, 'existing'),
    contactsCreated: count(result.contacts, 'created'),
    contactsUpdated: count(result.contacts, 'updated'),
    contactsUnchanged: count(result.contacts, 'existing'),
    restored: plan.restoreSchools.length + plan.restoreContacts.length,
    skipped: [...plan.schoolRows, ...plan.contactRows].filter((r) => r.status === 'skip').length,
    problems,
  };
}
