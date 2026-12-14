// The Dashboard's figures (docs/numbers.md, section 2), kept out of the page so
// scripts/verify-numbers.ts can check them against Reports on the same rows. Each figure
// Reports also shows comes from the same function there.
import type { ActivityRecord, Contact, Event, School } from '../types';
import { isAfter, subMonths } from 'date-fns';
import { happenedActivities } from './activityDates';
import { outreachEvents } from './events';
import { contactCoverage, eventSummary, type Day } from './reports';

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
  const done = happenedActivities(data.activities, today);
  const { upcomingIds } = eventSummary(events, { start: today, end: today }, today);
  const byId = new Map(events.map((e) => [e.id, e]));
  const now = new Date();
  const recent = new Set(done.filter((a) => isAfter(new Date(a.date), subMonths(now, 6))).map((a) => a.schoolId));
  return {
    activeSchools: schools.filter((s) => s.isActive).length,
    totalSchools: schools.length,
    activeContacts: contacts.filter((c) => c.isActive).length,
    totalContacts: contacts.length,
    upcomingEvents: upcomingIds.length,
    totalEvents: outreachEvents(events).length,
    nextEvents: upcomingIds.slice(0, NEXT_EVENTS).map((id) => byId.get(id)!),
    activities12: done.filter((a) => isAfter(new Date(a.date), subMonths(now, 12))).length,
    activitiesAllTime: done.length,
    withContacts: contactCoverage(schools, contacts).withIds.length,
    withRecentActivity: schools.filter((s) => recent.has(s.id)).length,
  };
}
