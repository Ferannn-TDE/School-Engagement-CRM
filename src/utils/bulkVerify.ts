// "Mark all verified" on Schools → Unverified (audit A01). It acts on exactly the rows the
// table shows, with the search box and filters applied (every page), and asks first.
import { formatCount } from './numbers';

const plural = (n: number) => `${formatCount(n)} school${n === 1 ? '' : 's'}`;

export interface BulkVerifyPlan {
  ids: string[];
  title: string;
  message: string;
}

/** What "Mark all verified" will change: the shown schools not yet verified. */
export function bulkVerifyPlan(shown: { id: string; isVerified?: boolean }[]): BulkVerifyPlan {
  const ids = shown.filter((s) => !s.isVerified).map((s) => s.id);
  return {
    ids,
    title: 'Mark schools as verified',
    message: `Mark ${plural(ids.length)} as verified? Only the schools shown, with the search and filters applied, are changed.`,
  };
}

/** The success message, from what the database actually changed. */
export function verifiedResultMessage(asked: number, changed: number): string {
  if (changed === asked) return `${plural(changed)} marked as verified`;
  const rest = asked - changed;
  return `${formatCount(changed)} of ${plural(asked)} marked as verified; the other ${formatCount(rest)} ${rest === 1 ? 'was' : 'were'} not changed (archived or changed by someone else?)`;
}

/** Requests of at most `size` ids, so a long list never makes one huge request. */
export function idChunks(ids: string[], size = 100): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
}
