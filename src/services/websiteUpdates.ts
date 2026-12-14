import { supabase } from './supabase';

/**
 * Sends one answer to "The website now says X — keep yours or use this?" (db/043). The
 * database changes that one field while it holds the record, so other fields' locks and
 * answers can't be overwritten by what this browser had read earlier. `seen` is the
 * website value the person was shown: refused if the website has changed since. Returns
 * the saved row.
 */
export async function resolveWebsiteUpdate<Row>(
  table: 'schools' | 'staff',
  id: string,
  column: string,
  choice: 'use' | 'keep',
  seen: unknown
): Promise<Row> {
  const { data, error } = await supabase.rpc('resolve_website_update', {
    p_table: table, p_id: id, p_column: column, p_choice: choice, p_expected: seen ?? null,
  });
  if (error) throw error;
  return data as Row;
}
