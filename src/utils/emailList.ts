/**
 * The addresses a Generate Lists copy or CSV gets (audit B11). Counted as addresses,
 * not people: contacts with no email are left out, the same address (any case, extra
 * spaces) is kept once, the first contact's, and an address that fails a basic format
 * check is left out and listed to fix on the contact. Contact data is never changed.
 */
import { formatCount } from './numbers';

// A basic format check, not proof the mailbox exists. The part before @ is dot-separated
// words with no leading, trailing or doubled dot; the domain is two or more labels, each
// letters, digits or inner hyphens, ending in a top-level domain of 2+ letters. Typos
// such as a ".ord" domain pass and have to be fixed by hand (db/README.md).
const LOCAL_WORD = "[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+";
const LABEL = '[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?';
const EMAIL = new RegExp(`^${LOCAL_WORD}(?:\\.${LOCAL_WORD})*@(?:${LABEL}\\.)+[A-Za-z]{2,}$`);

export function looksLikeEmail(address: string): boolean {
  return EMAIL.test(address);
}

export interface EmailList<T> {
  /** Distinct, valid addresses, trimmed, in list order: what is copied. */
  addresses: string[];
  /** One contact per address in `addresses`: what the CSV gets. */
  contacts: T[];
  noEmail: number;
  duplicates: number;
  /** Contacts whose address failed the format check, once per address. */
  invalid: T[];
  /** "412 addresses (38 contacts without email skipped, 21 duplicates removed)" */
  summary: string;
  /** "3 addresses look invalid. Fix them on the contact." or '' */
  invalidSummary: string;
}

const count = (n: number, one: string, many: string) => `${formatCount(n)} ${n === 1 ? one : many}`;

export function buildEmailList<T extends { email?: string | null }>(list: T[]): EmailList<T> {
  const seen = new Set<string>();
  const addresses: string[] = [];
  const contacts: T[] = [];
  const invalid: T[] = [];
  let noEmail = 0;
  let duplicates = 0;
  for (const contact of list) {
    const address = (contact.email ?? '').trim();
    if (!address) { noEmail++; continue; }
    const key = address.toLowerCase();
    if (seen.has(key)) { duplicates++; continue; }
    seen.add(key);
    if (!looksLikeEmail(address)) { invalid.push(contact); continue; }
    addresses.push(address);
    contacts.push(contact);
  }
  const left = [
    noEmail ? `${count(noEmail, 'contact', 'contacts')} without email skipped` : '',
    duplicates ? `${count(duplicates, 'duplicate', 'duplicates')} removed` : '',
  ].filter(Boolean);
  const summary = `${count(addresses.length, 'address', 'addresses')}${left.length ? ` (${left.join(', ')})` : ''}`;
  const invalidSummary = invalid.length === 0 ? ''
    : invalid.length === 1 ? '1 address looks invalid. Fix it on the contact.'
    : `${formatCount(invalid.length)} addresses look invalid. Fix them on the contact.`;
  return { addresses, contacts, noEmail, duplicates, invalid, summary, invalidSummary };
}
