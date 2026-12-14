// The Dashboard's figures (docs/numbers.md, section 2), kept out of the page so
// scripts/verify-numbers.ts can check them against Reports on the same rows. Each figure
// Reports also shows comes from the same function there.
import type { ActivityRecord, Contact, Event, School } from '../types';
import { outreachEvents } from './events';
import { activitySummary, contactCoverage, countedActivities, eventSummary, gaps, monthsBack, type Day } from './reports';

export interface DashboardFigures {
  activeSchools: number;
  totalSchools: number;
  activeContacts: number;
  totalContacts: number;
  upcomingEvents: number;
  totalEvents: number;
  /** The soonest upcoming events. */
  nextEvents: Event[];
  activities12: number;
  activitiesAllTime: number;
  withContacts: number;
  withRecentActivity: number;
}

const NEXT_EVENTS = 8;

export function dashboardFigures(
  data: { schools: School[]; contacts: Contact[]; events: Event[]; activities: ActivityRecord[] }, today: Day
): DashboardFigures {
  const { schools, contacts, events } = data;
  const done = countedActivities(data.activities, schools, today);
  const { upcomingIds } = eventSummary(events, { start: today, end: today }, today);
  const byId = new Map(events.map((e) => [e.id, e]));
  const g = gaps(schools, done, today);
  return {
    activeSchools: schools.filter((s) => s.isActive).length,
    totalSchools: schools.length,
    activeContacts: contacts.filter((c) => c.isActive).length,
    totalContacts: contacts.length,
    upcomingEvents: upcomingIds.length,
    totalEvents: outreachEvents(events).length,
    nextEvents: upcomingIds.slice(0, NEXT_EVENTS).map((id) => byId.get(id)!),
    activities12: activitySummary(done, schools, { start: monthsBack(today, 12), end: today }).ids.length,
    activitiesAllTime: done.length,
    withContacts: contactCoverage(schools, contacts).withIds.length,
    withRecentActivity: schools.length - g.neverIds.length - g.quietIds.length,
  };
}
