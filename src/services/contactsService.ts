import { supabase, fetchAllRows } from './supabase';
import { resolveWebsiteUpdate } from './websiteUpdates';
import type { VerificationStamp } from './schoolsService';
import type { PendingMap } from '../utils/pending';
import type { Contact } from '../types';
import { nowISO } from '../utils/helpers';
import { roleFromTitle } from '../utils/contactRoles';
import { contactPatch } from '../utils/rowPatches';

interface StaffRow {
  staff_id: number;
  name: string | null;
  phone: string | null;
  email: string | null;
  job_name: string | null;
  school_worked_at: string | null;
  is_active: boolean | null;
  notes: string | null;
  created_at: string | null;
  updated_at: string | null;
  data_source: string | null;
  is_verified: boolean | null;
  last_verified_at: string | null;
  /** db/027 */
  verified_by?: string | null;
  updated_by?: string | null;
  last_scraped_at?: string | null;
  missed_runs?: number | null;
  missing_since?: string | null;
  manual_fields?: string[] | null;
  pending_scraped?: PendingMap | null;
}

interface JunctionRow {
  school_id: string;
  staff_id: number;
}

function splitName(fullName: string | null): { firstName: string; lastName: string } {
  if (!fullName || fullName.trim() === '') return { firstName: '', lastName: '' };
  const trimmed = fullName.trim();
  const spaceIndex = trimmed.indexOf(' ');
  if (spaceIndex === -1) return { firstName: trimmed, lastName: '' };
  return {
    firstName: trimmed.slice(0, spaceIndex),
    lastName: trimmed.slice(spaceIndex + 1),
  };
}

function rowToContact(staff: StaffRow, schoolId: string): Contact {
  const { firstName, lastName } = splitName(staff.name);
  return {
    id: staff.staff_id.toString(),
    firstName,
    lastName,
    email: staff.email ?? '',
    phone: staff.phone ?? undefined,
    role: roleFromTitle(staff.job_name),
    title: staff.job_name?.trim() || undefined,
    schoolId,
    isActive: staff.is_active ?? true,
    notes: staff.notes ?? undefined,
    dataSource: (staff.data_source as Contact['dataSource']) ?? 'manual',
    isVerified: staff.is_verified ?? false,
    lastVerifiedAt: staff.last_verified_at ?? undefined,
    verifiedBy: staff.verified_by ?? undefined,
    lastUpdatedAt: staff.updated_at ?? undefined,
    updatedBy: staff.updated_by ?? undefined,
    lastScrapedAt: staff.last_scraped_at ?? undefined,
    missedRuns: staff.missed_runs ?? undefined,
    missingSince: staff.missing_since ?? undefined,
    lockedFields: staff.manual_fields ?? [],
    pendingScraped: staff.pending_scraped ?? {},
    createdAt: staff.created_at ?? nowISO(),
    updatedAt: staff.updated_at ?? nowISO(),
    lastContactDate: undefined,
  };
}

export async function fetchContacts(): Promise<Contact[]> {
  // Paged: staff and contacts both exceed PostgREST's single-response cap.
  const [staffRows, junctionRows, archivedSchools] = await Promise.all([
    // Archived people and school links (db/009) are left out.
    fetchAllRows<StaffRow>('staff', 'staff_id', '*', { archived: false }),
    fetchAllRows<JunctionRow>('contacts', ['school_id', 'staff_id'], '*', { archived: false }),
    fetchAllRows<{ facility_key: string }>('schools', 'facility_key', 'facility_key', { archived: true }),
  ]);
  // So are the contacts of an archived school, including staff the scraper adds to
  // it later: they aren't archived themselves, but their school is.
  const archivedSchoolIds = new Set(archivedSchools.map((s) => s.facility_key));

  // staff_id -> school_id from the junction table. Someone with more than one live link is
  // shown at the school their own record names (audit A03); with no link agreeing, the last one.
  const ownSchool = new Map(staffRows.map((s) => [s.staff_id, s.school_worked_at]));
  const schoolIdMap = new Map<number, string>();
  for (const j of junctionRows) {
    const current = schoolIdMap.get(j.staff_id);
    if (!current || current !== ownSchool.get(j.staff_id)) schoolIdMap.set(j.staff_id, j.school_id);
  }

  return staffRows
    .map((staff) => {
      const schoolId =
        schoolIdMap.get(staff.staff_id) ?? staff.school_worked_at ?? '';
      return rowToContact(staff, schoolId);
    })
    .filter((contact) => !archivedSchoolIds.has(contact.schoolId));
}


export async function createContact(
  contact: Omit<Contact, 'id' | 'createdAt' | 'updatedAt'>
): Promise<Contact> {
  const fullName = `${contact.firstName} ${contact.lastName}`.trim();
  const { data: staffData, error: staffError } = await supabase
    .from('staff')
    .insert({
      name: fullName,
      email: contact.email,
      phone: contact.phone ?? null,
      job_name: contact.title || null,
      school_worked_at: contact.schoolId,
      is_active: contact.isActive,
      notes: contact.notes ?? null,
      data_source: 'manual',
    })
    .select()
    .single();
  if (staffError) throw staffError;

  const staff = staffData as StaffRow;

  if (contact.schoolId) {
    const { error: junctionError } = await supabase
      .from('contacts')
      .insert({ school_id: contact.schoolId, staff_id: staff.staff_id });
    if (junctionError) console.error('Failed to link contact to school:', junctionError);
  }

  return rowToContact(staff, contact.schoolId);
}

export async function updateContact(id: string, updates: Partial<Contact>): Promise<void> {
  const staffId = parseInt(id, 10);
  // Sent and blank means cleared: saved as null (utils/rowPatches, audit A10).
  const patch: Record<string, unknown> = contactPatch(updates);

  if (updates.firstName !== undefined || updates.lastName !== undefined) {
    const { data } = await supabase
      .from('staff')
      .select('name')
      .eq('staff_id', staffId)
      .single();
    const current = splitName((data as { name: string } | null)?.name ?? null);
    const firstName = updates.firstName ?? current.firstName;
    const lastName = updates.lastName ?? current.lastName;
    patch.name = `${firstName} ${lastName}`.trim();
  }
  if (updates.schoolId !== undefined) patch.school_worked_at = updates.schoolId;

  const { error } = await supabase
    .from('staff')
    .update(patch)
    .eq('staff_id', staffId);
  if (error) throw error;

  // Re-link to the new school if schoolId changed. The old link is archived, not
  // deleted, so which schools a contact belonged to stays on record. Moving back to
  // a school they were at before brings that link back instead of adding a second.
  if (updates.schoolId !== undefined) {
    const { error: archiveError } = await supabase
      .from('contacts')
      .update({ archived: true })
      .eq('staff_id', staffId)
      .neq('school_id', updates.schoolId)
      .eq('archived', false);
    if (archiveError) throw archiveError;
    const { error: linkError } = await supabase
      .from('contacts')
      .upsert({ school_id: updates.schoolId, staff_id: staffId, archived: false }, { onConflict: 'school_id,staff_id' });
    if (linkError) throw linkError;
  }
}

/** Turns Verified on or off for a contact; returns what the database stamped (db/027). */
export async function setContactVerified(id: string, verified: boolean): Promise<VerificationStamp> {
  const { data, error } = await supabase
    .from('staff')
    .update({ is_verified: verified })
    .eq('staff_id', parseInt(id, 10))
    .select('is_verified, last_verified_at, verified_by')
    .single();
  if (error) throw error;
  const r = data as { is_verified: boolean | null; last_verified_at: string | null; verified_by: string | null };
  return { id, isVerified: !!r.is_verified, lastVerifiedAt: r.last_verified_at ?? undefined, verifiedBy: r.verified_by ?? undefined };
}

/** Archives a contact and their school links with one timestamp (db/009 archive_contact). */
export async function archiveContact(id: string): Promise<void> {
  const { error } = await supabase.rpc('archive_contact', { p_staff_id: parseInt(id, 10) });
  if (error) throw error;
}

/** Answers "The website now says X — keep yours or use this?" for a contact field. Returns the contact. */
export async function resolveContactPending(contact: Contact, column: string, choice: 'use' | 'keep', seen: unknown): Promise<Contact> {
  const row = await resolveWebsiteUpdate<StaffRow>('staff', contact.id, column, choice, seen);
  // Accepting a new school moves the contact there (their link too, db/043).
  return rowToContact(row, column === 'school_worked_at' ? row.school_worked_at ?? '' : contact.schoolId);
}

/** The "last updated" stamp the database recorded for a contact (db/027), read after an edit. */
export async function fetchContactUpdateStamp(id: string): Promise<{ lastUpdatedAt?: string; updatedBy?: string }> {
  const { data, error } = await supabase.from('staff').select('updated_at, updated_by').eq('staff_id', parseInt(id, 10)).single();
  if (error) throw error;
  const r = data as { updated_at: string | null; updated_by: string | null };
  return { lastUpdatedAt: r.updated_at ?? undefined, updatedBy: r.updated_by ?? undefined };
}
