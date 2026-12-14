import { format } from 'date-fns';
import { downloadFile } from '../utils/helpers';
import { buildDatabaseExport } from '../utils/databaseExport';
import { fetchMyRole } from './rolesService';

/**
 * Export database (Settings), admins only. The card is shown only to admins; this asks
 * the database for the account's role again at the moment of export, so a role changed
 * in another tab, or a card shown by mistake, can't produce the file.
 */
export async function exportDatabase(data: Record<string, unknown>): Promise<void> {
  const role = await fetchMyRole();
  const json = buildDatabaseExport(data, role);
  downloadFile(json, `siue-crm-backup-${format(new Date(), 'yyyy-MM-dd')}.json`, 'application/json');
}
