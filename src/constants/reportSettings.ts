/**
 * Settings for the Reports page. Every date range and threshold the page uses is
 * here, so a change of term dates or a rule is one edit.
 */

export interface Term {
  name: string;
  /** First and last day, "YYYY-MM-DD", both included. */
  start: string;
  end: string;
}

/**
 * SIUE's official terms, from the registrar's key dates (checked 27 Oct 2026):
 * the official start of the semester to the end of the term. Days between terms
 * (winter break, August) belong to no semester; "This semester" then shows the
 * term that just ended. Add each new term when the registrar publishes it.
 */
export const SIUE_TERMS: Term[] = [
  { name: 'Summer 2026', start: '2026-06-01', end: '2026-08-08' },
  { name: 'Fall 2026', start: '2026-08-24', end: '2026-12-18' },
  { name: 'Spring 2027', start: '2027-01-11', end: '2027-05-07' },
];

/**
 * The day the team started logging outreach in the app. Activities dated earlier come
 * only from imported lists, so a comparison with an earlier period carries a note.
 */
export const IN_APP_LOGGING_START = '2026-09-28';

/** The school year runs Aug 1 – Jul 31. */
export const SCHOOL_YEAR_START = { month: 8, day: 1 };

/** A call, email, visit or other this many days after an event counts as its follow-up. */
export const FOLLOW_UP_DAYS = 60;

/** A school with no activity for this many months has gone quiet. */
export const QUIET_MONTHS = 6;

/** Priorities: a school contacted within this many days is "Recently in touch". */
export const RECENT_CONTACT_DAYS = 60;

/** A record updated within this many months is current; older ones get the amber flag. */
export const UPDATED_RECENT_MONTHS = 12;

/** Month-by-month charts appear once this many months have activity. */
export const MIN_MONTHS_FOR_TREND = 3;

/** The activity type of event attendance, imported (db/022) or logged by hand. */
export const EVENT_ATTENDANCE_TYPE = 'event_participation';
