// Text we hand to a spreadsheet stays text (audit C07). Excel, Numbers and Google Sheets
// run a cell that starts with =, +, - or @ as a formula (a tab or carriage return can hide
// one), so such a cell gets a leading ' and is shown as typed. Every CSV writer and the
// copied email list go through here; scripts/verify-exports.ts checks each one.

const FORMULA_START = /^[=+\-@\t\r]/;

/** The text with a leading ' if a spreadsheet would read it as a formula. */
export function neutralizeFormula(text: string): string {
  return FORMULA_START.test(text) ? `'${text}` : text;
}

/** One CSV field: text neutralized and quoted when needed; a number stays a number. */
export function csvField(value: string | number | null | undefined): string {
  if (typeof value === 'number') return String(value);
  const s = neutralizeFormula(value ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The Generate Lists "copy emails" text: each address neutralized, comma separated. */
export function emailsForClipboard(emails: string[]): string {
  return emails.map(neutralizeFormula).join(', ');
}
