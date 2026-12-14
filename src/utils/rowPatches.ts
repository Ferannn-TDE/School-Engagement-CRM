// The database update for an edit (audit A10). A form sends only the fields that
// changed. For an optional field, being sent means it changed: a blank value (undefined,
// null or only spaces) clears it to null. A field not sent is left out of the update.
// Zero is a value. Required fields are written only when they have one.
import type { Contact, Event, School } from '../types';
import { chicagoParts } from './eventTime';

type Patch = Record<string, string | number | boolean | null>;

/** The value to store for a sent optional field: blank text becomes null. */
function optional(value: unknown): string | number | boolean | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string') return value.trim() === '' ? null : value;
  return value as number | boolean;
}

/** Copies each sent optional field to its column. */
function copyOptional<T extends object>(updates: Partial<T>, columns: Partial<Record<keyof T, string>>, patch: Patch): void {
  for (const [key, column] of Object.entries(columns) as [keyof T, string][]) {
    if (key in updates) patch[column] = optional(updates[key]);
  }
}

export function schoolPatch(updates: Partial<School>): Patch {
  const patch: Patch = {};
  if (updates.name?.trim()) patch.name = updates.name;
  // The district chosen in the school form's picker (never free text). The scraper keeps
  // district_id as it is on its runs, so the choice sticks.
  if ('districtId' in updates) patch.district_id = updates.districtId ?? null;
  if (updates.state) patch.state_code = updates.state;
  if (updates.schoolType !== undefined) {
    patch.type_of_school = updates.schoolType === 'high_school' ? 'High School' : 'Middle School';
  }
  if (updates.isActive !== undefined) patch.is_active = updates.isActive;
  copyOptional<School>(updates, {
    county: 'county_name', address: 'address', city: 'city', zipCode: 'zipcode', phone: 'phone',
    notes: 'notes', enrollment: 'enrollment', gradeRange: 'grade_range', priorityTier: 'priority_tier',
  }, patch);
  return patch;
}

/** The staff row's update; the name and the school link are handled by the service. */
export function contactPatch(updates: Partial<Contact>): Patch {
  const patch: Patch = {};
  if (updates.isActive !== undefined) patch.is_active = updates.isActive;
  // The real job title, never the derived category key.
  copyOptional<Contact>(updates, { email: 'email', phone: 'phone', title: 'job_name', notes: 'notes' }, patch);
  return patch;
}

export function eventPatch(updates: Partial<Event>): Patch {
  const patch: Patch = {};
  if (updates.name?.trim()) patch.fair_name = updates.name;
  if (updates.type !== undefined) {
    patch.event_type = updates.type;
    patch.event_type_other = updates.type === 'other' ? updates.typeOther ?? null : null;
  }
  if (updates.date) {
    const parts = chicagoParts(updates.date);
    patch.date = parts.date;
    patch.time = parts.time;
  }
  copyOptional<Event>(updates, { location: 'location', attendeeCount: 'attendance', endTime: 'end_time', notes: 'notes' }, patch);
  return patch;
}
