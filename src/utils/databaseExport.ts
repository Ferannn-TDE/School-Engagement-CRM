import type { Role } from '../services/rolesService';

/** The Export database file: every school, contact, event and activity loaded. Admins only. */
export function buildDatabaseExport(data: Record<string, unknown>, role: Role): string {
  if (role !== 'admin') throw new Error('Only admins can export the database.');
  return JSON.stringify(data, null, 2);
}
