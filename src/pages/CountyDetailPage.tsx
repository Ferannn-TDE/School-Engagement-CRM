import { useState, useMemo, useEffect, type ReactNode } from 'react';
import { usePendingLoad } from '../hooks/useLoadedMark';
import { useParams, Link, Navigate } from 'react-router-dom';
import { MapPin, School, Users, Calendar, BookOpen, ChevronUp, ChevronDown, ChevronsUpDown, ArrowLeft } from 'lucide-react';
import { Header } from '../components/layout/Header';
import { Breadcrumb } from '../components/common/Breadcrumb';
import { Card, MetricCard } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { EmptyState } from '../components/common/EmptyState';
import { LoadingSpinner } from '../components/common/LoadingSpinner';
import { Modal } from '../components/common/Modal';
import { EventDetails } from '../components/events/EventDetails';
import { fetchImportBatch } from '../services/importBatchesService';
import { LoadError } from '../components/common/ErrorBanner';
import { loadErrorReason } from '../utils/writeErrors';
import { CountyStudentsCard } from '../components/siueStudents/CountyStudents';
import { useAppContext } from '../context/useAppContext';
import { ProgramCategory, ProgramCategoryLabels } from '../types';
import type { ActivityRecord, Contact, Event, Program } from '../types';
import { computeEngagementScore } from '../utils/engagementScore';
import { countySummaryFromData, engagementRateFromData } from '../services/analyticsService';
import { classNames, formatSchoolType } from '../utils/helpers';
import { OneLine } from '../components/common/OneLine';
import { HeaderWithInfo, InfoTip } from '../components/common/InfoTip';
import { COLUMN_HELP } from '../constants/columnHelp';
import { ColGroup, cellClass, headClass, tableProps, type ColumnSpec } from '../components/common/tableColumns';
import { countyLabel, countyPath, mergeCountyRows, sameCounty } from '../utils/counties';
import { attendanceByEvent, eventSourceLabel, outreachEvents, schoolsAtEvent, schoolsWithAttendance, isAttendance } from '../utils/events';
import { eventDateText, newestEventFirst } from '../utils/eventTime';
import { programCoverage as programCoverageOf } from '../utils/programCoverage';
import { useToday } from '../hooks/useToday';
import { ScrollRegion } from '../components/common/ScrollRegion';
import { scrollBehavior } from '../hooks/useReducedMotion';
import { formatDate } from '../utils/dates';
import { formatCount } from '../utils/numbers';

/** School, Type, Contacts, Score, Engagement (the score's band, not the priority tier). */
const SCHOOL_COLUMNS: ColumnSpec[] = ['primary', { kind: 'badge', width: '9.5rem' }, 'number', 'number', 'badge'];

type SortField = 'name' | 'contacts' | 'score';
type SortDir = 'asc' | 'desc';

/** A sortable header: a button, with the cell saying how it is sorted (audit E02). */
function SortHeader({ field, label, current, dir, onSort, spec, children }: {
  field: SortField; label: string; current: SortField; dir: SortDir; onSort: (f: SortField) => void; spec: ColumnSpec; children?: ReactNode;
}) {
  return (
    <th className={headClass(spec)} aria-sort={field === current ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}>
      <span className="flex flex-wrap items-center gap-x-1">
        <button type="button" onClick={() => onSort(field)} className="-mx-1 inline-flex items-center gap-1 rounded px-1 uppercase tracking-wider hover:text-neutral-700">
          {label}
          <span aria-hidden="true"><SortIcon field={field} current={current} dir={dir} /></span>
        </button>
        {children}
      </span>
    </th>
  );
}

function SortIcon({ field, current, dir }: { field: SortField; current: SortField; dir: SortDir }) {
  if (field !== current) return <ChevronsUpDown size={13} className="text-neutral-300" />;
  return dir === 'asc'
    ? <ChevronUp size={13} className="text-siue-red" />
    : <ChevronDown size={13} className="text-siue-red" />;
}

export function CountyDetailPage() {
  const { state: rawState, countyName: rawCounty } = useParams<{ state?: string; countyName: string }>();
  const countyName = rawCounty ? decodeURIComponent(rawCounty) : '';
  // Absent only on older /counties/:name links, which are resolved below.
  const countyState = rawState ? decodeURIComponent(rawState) : undefined;
  const title = countyLabel(countyName, countyState);

  const { state, loading } = useAppContext();
  const today = useToday();
  // Testing dates are busy dates, not outreach: never counted (db/007).
  const countedEvents = useMemo(() => outreachEvents(state.events), [state.events]);
  // The county's figures, from the data already loaded (countySummaryFromData), so they
  // match the schools table below and every other page. The county_school_summary view
  // gives different numbers and isn't used for counts (db/README.md).
  const isThis = (r: { county_name: string | null; state_code: string | null }) =>
    !!r.county_name && sameCounty(r.county_name, countyName) && (!countyState || r.state_code === countyState);
  const summaryRow = useMemo(() => {
    const rows = countySummaryFromData(state.schools, state.contacts, state.events, state.activities, state.programs, today);
    return mergeCountyRows(rows.filter(isThis))[0] ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.schools, state.contacts, state.events, state.activities, state.programs, countyName, countyState, today]);
  const engagementPct = useMemo(
    () => mergeCountyRows(engagementRateFromData(state.schools, state.events, schoolsWithAttendance(state.activities, today, state.events)).filter(isThis))[0]?.engagement_pct ?? 0,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.schools, state.events, state.activities, countyName, countyState, today]
  );
  const [sortField, setSortField] = useState<SortField>('score');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  // ── Per-county derived data ──────────────────────────────────────────────────
  const countySchools = useMemo(
    () =>
      state.schools.filter(
        (s) => sameCounty(s.county, countyName) && (!countyState || s.state === countyState)
      ),
    [state.schools, countyName, countyState]
  );

  const countySchoolIds = useMemo(
    () => new Set(countySchools.map((s) => s.id)),
    [countySchools]
  );

  // Build lookup maps for engagement score computation
  const contactsBySchool = useMemo(() => {
    const map = new Map<string, Contact[]>();
    for (const c of state.contacts) {
      const list = map.get(c.schoolId) ?? [];
      list.push(c);
      map.set(c.schoolId, list);
    }
    return map;
  }, [state.contacts]);

  const activitiesBySchool = useMemo(() => {
    const map = new Map<string, ActivityRecord[]>();
    for (const a of state.activities) {
      const list = map.get(a.schoolId) ?? [];
      list.push(a);
      map.set(a.schoolId, list);
    }
    return map;
  }, [state.activities]);

  // Who was at each event: listed on it, or attendance for it.
  const attendance = useMemo(() => attendanceByEvent(state.activities, today), [state.activities, today]);

  const eventsBySchool = useMemo(() => {
    const map = new Map<string, typeof countedEvents>();
    for (const e of countedEvents) {
      for (const sid of schoolsAtEvent(e, attendance)) {
        const list = map.get(sid) ?? [];
        list.push(e);
        map.set(sid, list);
      }
    }
    return map;
  }, [countedEvents, attendance]);

  const programsBySchool = useMemo(() => {
    const map = new Map<string, Program[]>();
    for (const p of state.programs) {
      const list = map.get(p.schoolId) ?? [];
      list.push(p);
      map.set(p.schoolId, list);
    }
    return map;
  }, [state.programs]);

  // Scored school rows
  const scoredSchools = useMemo(() => {
    return countySchools.map((school) => {
      const contacts = contactsBySchool.get(school.id) ?? [];
      const activities = activitiesBySchool.get(school.id) ?? [];
      const events = eventsBySchool.get(school.id) ?? [];
      const programs = programsBySchool.get(school.id) ?? [];
      const result = computeEngagementScore(contacts, activities, events, programs, today);
      return {
        school,
        contacts: contacts.filter((c) => c.isActive).length,
        score: result.score,
        tier: result.tier,
      };
    });
  }, [countySchools, contactsBySchool, activitiesBySchool, eventsBySchool, programsBySchool, today]);

  const sortedSchools = useMemo(() => {
    return [...scoredSchools].sort((a, b) => {
      let cmp = 0;
      if (sortField === 'name') cmp = a.school.name.localeCompare(b.school.name);
      else if (sortField === 'contacts') cmp = a.contacts - b.contacts;
      else cmp = a.score - b.score;
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [scoredSchools, sortField, sortDir]);

  // County events: any event where at least one school in this county was listed or attended
  const countyEvents = useMemo(
    () =>
      countedEvents
        .filter((e) => schoolsAtEvent(e, attendance).some((sid) => countySchoolIds.has(sid)))
        .sort(newestEventFirst),
    [countedEvents, countySchoolIds, attendance]
  );

  // Imported attendance with no event linked (an import saved without choosing one), one
  // item per import, so the list counts the same things as the Events card
  // (countySummaryFromData: events listed or attended, plus these).
  const countyImports = useMemo(() => {
    const byKey = new Map<string, { key: string; batchId?: string; day: string; description: string; schoolIds: Set<string> }>();
    for (const a of state.activities) {
      if (!isAttendance(a) || a.eventId || !countySchoolIds.has(a.schoolId)) continue;
      const day = a.date.slice(0, 10);
      if (day > today) continue;
      const key = a.importBatchId ?? a.id;
      const item = byKey.get(key) ?? { key, batchId: a.importBatchId, day, description: a.description, schoolIds: new Set<string>() };
      item.schoolIds.add(a.schoolId);
      byKey.set(key, item);
    }
    return [...byKey.values()];
  }, [state.activities, countySchoolIds, today]);
  // File names for those imports (one small read each).
  const [batchNames, setBatchNames] = useState<Record<string, string>>({});
  const [namesError, setNamesError] = useState<string | null>(null);
  const [namesTry, setNamesTry] = useState(0);
  // Marks the page loaded for automated checks once this data is in (hooks/useLoadedMark).
  usePendingLoad(namesError === null && countyImports.some((i) => !!i.batchId && !(i.batchId in batchNames)));
  useEffect(() => {
    const missing = countyImports.map((i) => i.batchId).filter((id): id is string => !!id && !(id in batchNames));
    if (!missing.length) return;
    let live = true;
    Promise.allSettled(missing.map((id) => fetchImportBatch(id).then((b) => [id, b?.fileName ?? ''] as const)))
      .then((results) => {
        if (!live) return;
        const read = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
        const failure = results.find((r) => r.status === 'rejected');
        setNamesError(failure ? loadErrorReason(failure.reason) : null);
        if (read.length) setBatchNames((m) => ({ ...m, ...Object.fromEntries(read) }));
      });
    return () => { live = false; };
  }, [countyImports, batchNames, namesTry]);
  const [viewingEvent, setViewingEvent] = useState<Event | null>(null);
  const eventItems = useMemo(
    () => [
      ...countyEvents.map((e) => ({ kind: 'event' as const, day: e.date?.slice(0, 10) ?? '', event: e })),
      ...countyImports.map((i) => ({ kind: 'import' as const, day: i.day, imp: i })),
    ].sort((x, y) => (x.day < y.day ? 1 : x.day > y.day ? -1 : 0)),
    [countyEvents, countyImports]
  );

  // Program coverage: the county's schools with an active program of each kind
  const programCoverage = useMemo(() => {
    const counts = programCoverageOf(state.programs, countySchoolIds);
    return Object.values(ProgramCategory)
      .map((cat) => ({ category: cat, label: ProgramCategoryLabels[cat], count: counts.get(cat) ?? 0 }))
      .filter((c) => c.count > 0)
      .sort((a, b) => b.count - a.count);
  }, [state.programs, countySchoolIds]);

  function handleSort(field: SortField) {
    if (field === sortField) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('desc');
    }
  }

  if (loading) return <LoadingSpinner />;

  // An older link with no state: go straight to the county if only one state has
  // it, or ask which one when both do (40 names exist in Illinois and Missouri).
  if (!countyState) {
    const states = [...new Set(countySchools.map((s) => s.state).filter(Boolean))].sort();
    if (states.length === 1) return <Navigate to={countyPath(countyName, states[0])} replace />;
    if (states.length > 1) {
      return (
        <EmptyState
          icon={<MapPin size={32} />}
          title={`There is a ${countyName} County in more than one state`}
          description="Choose which one you meant."
          action={
            <div className="flex flex-col gap-2">
              {states.map((st) => (
                <Link
                  key={st}
                  to={countyPath(countyName, st)}
                  className="text-sm font-medium text-siue-red hover:text-siue-maroon"
                >
                  {countyLabel(countyName, st)}
                </Link>
              ))}
            </div>
          }
        />
      );
    }
  }

  if (countySchools.length === 0) {
    return (
      <EmptyState
        icon={<MapPin size={32} />}
        title={`No schools found in ${title}`}
        description="This county may not exist in the database, or schools haven't been added yet."
        action={
          <Link
            to="/counties"
            className="inline-flex items-center gap-2 text-sm font-medium text-siue-red hover:text-siue-maroon"
          >
            <ArrowLeft size={14} />
            Back to Counties
          </Link>
        }
      />
    );
  }

  const tierVariant = (tier: 'high' | 'medium' | 'low'): 'success' | 'warning' | 'error' =>
    tier === 'high' ? 'success' : tier === 'medium' ? 'warning' : 'error';

  return (
    <div>
      <Breadcrumb
        crumbs={[
          { label: 'Counties', href: '/counties' },
          { label: title },
        ]}
      />
      <Header
        title={title}
        subtitle={`${formatCount(countySchools.length)} schools · ${engagementPct}% engagement rate`}
      />

      <div className="p-4 sm:p-6 lg:p-8 space-y-6">
        {/* ── Section 1: Summary metrics ───────────────────────────────────────── */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
          <MetricCard
            title="Total Schools"
            value={summaryRow?.total_schools ?? countySchools.length}
            subtitle="in this county"
            icon={<School size={20} />}
          />
          <MetricCard
            title="Verified Schools"
            value={summaryRow?.verified_schools ?? countySchools.filter((s) => s.isVerified).length}
            subtitle={`of ${summaryRow?.total_schools ?? countySchools.length} total`}
            icon={<School size={20} />}
          />
          <MetricCard
            title="Contacts"
            value={summaryRow?.total_contacts ?? 0}
            subtitle={summaryRow && summaryRow.contacts_on_file !== summaryRow.total_contacts
              ? `active, of ${summaryRow.contacts_on_file} on file`
              : 'active people at these schools'}
            icon={<Users size={20} />}
          />
          <MetricCard
            title="Events"
            value={eventItems.length}
            subtitle="attended or listed"
            onClick={() => document.getElementById('county-events')?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' })}
            actionLabel="Show the events list"
            icon={<Calendar size={20} />}
          />
          <MetricCard
            title="Programs"
            value={summaryRow?.total_programs ?? state.programs.filter((p) => countySchoolIds.has(p.schoolId)).length}
            subtitle="STEM programs at these schools"
            icon={<BookOpen size={20} />}
          />
        </div>

        {/* SIUE students from this county's schools (db/033; editors and admins only) */}
        <CountyStudentsCard schools={countySchools} title={title} />

        {/* ── Section 2: Schools table ─────────────────────────────────────────── */}
        <Card padding={false}>
          <div className="px-5 py-4 border-b border-neutral-100 flex items-center gap-3">
            <div className="p-2 rounded-lg bg-siue-red/10">
              <School size={18} className="text-siue-red" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-neutral-800">Schools</h2>
              <p className="text-xs text-neutral-500">{formatCount(countySchools.length)} schools in {title}</p>
            </div>
          </div>
          <ScrollRegion label="Schools in this county">
            <table {...tableProps(SCHOOL_COLUMNS, 'divide-y divide-neutral-100')}>
              <ColGroup specs={SCHOOL_COLUMNS} />
              <thead className="bg-neutral-50">
                <tr>
                  <SortHeader field="name" label="School" current={sortField} dir={sortDir} onSort={handleSort} spec={SCHOOL_COLUMNS[0]} />
                  <th className={headClass(SCHOOL_COLUMNS[1])}>Type</th>
                  <SortHeader field="contacts" label="Contacts" current={sortField} dir={sortDir} onSort={handleSort} spec={SCHOOL_COLUMNS[2]}>
                    <InfoTip label="Contacts" text={COLUMN_HELP.activeContacts} />
                  </SortHeader>
                  <SortHeader field="score" label="Score" current={sortField} dir={sortDir} onSort={handleSort} spec={SCHOOL_COLUMNS[3]}>
                    <InfoTip label="Score" text={COLUMN_HELP.score} />
                  </SortHeader>
                  <th className={headClass(SCHOOL_COLUMNS[4])}><HeaderWithInfo label="Engagement" info={COLUMN_HELP.engagement} /></th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-neutral-50">
                {sortedSchools.map(({ school, contacts, score, tier }) => (
                  <tr key={school.id} className="hover:bg-neutral-50 transition-colors" style={{ height: '4rem' }}>
                    <td className={classNames(cellClass(SCHOOL_COLUMNS[0]), 'text-sm')}>
                      <Link
                        to={`/schools/${encodeURIComponent(school.id)}`}
                        className="block truncate font-medium text-neutral-800 hover:text-siue-red transition-colors"
                        title={school.name}
                      >
                        {school.name}
                      </Link>
                      {school.districtName && (
                        <OneLine className="text-xs text-neutral-500 mt-0.5">{school.districtName}</OneLine>
                      )}
                    </td>
                    <td className={cellClass(SCHOOL_COLUMNS[1])}>
                      <Badge variant="default">{formatSchoolType(school.schoolType)}</Badge>
                    </td>
                    <td className={classNames(cellClass(SCHOOL_COLUMNS[2]), 'text-sm text-neutral-700')}>{contacts}</td>
                    <td className={classNames(cellClass(SCHOOL_COLUMNS[3]), 'text-sm font-medium text-neutral-800')}>{score}</td>
                    <td className={cellClass(SCHOOL_COLUMNS[4])}>
                      <Badge variant={tierVariant(tier)}>
                        {tier.charAt(0).toUpperCase() + tier.slice(1)}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        </Card>

        {/* ── Section 3: Events ────────────────────────────────────────────────── */}
        <Card>
          <div id="county-events" className="flex items-center gap-3 mb-4 scroll-mt-6">
            <div className="p-2 rounded-lg bg-siue-red/10">
              <Calendar size={18} className="text-siue-red" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-neutral-800">Events</h2>
              <p className="text-xs text-neutral-500">
                Events a {title} school was listed on or attended, and attendance imports with no event linked
              </p>
            </div>
          </div>
          {namesError && (
            <div className="mb-3">
              <LoadError title="The imports’ file names couldn’t be loaded" message={namesError} onRetry={() => setNamesTry((n) => n + 1)} />
            </div>
          )}
          {eventItems.length > 0 ? (
            <div className="divide-y divide-neutral-50">
              {eventItems.slice(0, 20).map((item) => {
                if (item.kind === 'event') {
                  const event = item.event;
                  const n = schoolsAtEvent(event, attendance).filter((sid) => countySchoolIds.has(sid)).length;
                  return (
                    <button key={event.id} type="button" onClick={() => setViewingEvent(event)}
                      className="w-full flex items-center justify-between gap-4 py-3 text-left hover:bg-neutral-50 rounded-lg px-2 -mx-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-siue-red">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-neutral-700 truncate">{event.name}</p>
                        <p className="text-xs text-neutral-500 mt-0.5">
                          {eventDateText(event)} · {n} school{n !== 1 ? 's' : ''} from this county
                        </p>
                      </div>
                      <span className="shrink-0 text-xs text-neutral-500">{eventSourceLabel(event)}</span>
                    </button>
                  );
                }
                const imp = item.imp;
                const n = imp.schoolIds.size;
                const name = imp.batchId ? batchNames[imp.batchId] : '';
                const label = imp.description || name || 'Attendance import';
                const body = (
                  <>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-neutral-700 truncate">{label}</p>
                      <p className="text-xs text-neutral-500 mt-0.5">
                        {formatDate(imp.day)} · {n} school{n !== 1 ? 's' : ''} from this county
                        {name && name !== label ? ` · ${name}` : ''}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs text-neutral-500">Attendance, no event linked</span>
                  </>
                );
                const cls = 'w-full flex items-center justify-between gap-4 py-3 text-left rounded-lg px-2 -mx-2';
                return imp.batchId ? (
                  <Link key={imp.key} to={`/imports/${encodeURIComponent(imp.batchId)}`}
                    className={`${cls} hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-siue-red`}>
                    {body}
                  </Link>
                ) : (
                  <div key={imp.key} className={cls}>{body}</div>
                );
              })}
              {eventItems.length > 20 && (
                <p className="text-xs text-neutral-500 pt-3 text-center">
                  Showing 20 of {formatCount(eventItems.length)}
                </p>
              )}
            </div>
          ) : (
            <p className="text-sm text-neutral-500 py-4 text-center">
              No events recorded for schools in this county yet.
            </p>
          )}
        </Card>
        <Modal open={viewingEvent !== null} onClose={() => setViewingEvent(null)} title="Event" size="md">
          {viewingEvent && <EventDetails event={viewingEvent} />}
        </Modal>

        {/* ── Section 4: Program coverage ──────────────────────────────────────── */}
        <Card>
          <div className="flex items-center gap-3 mb-4">
            <div className="p-2 rounded-lg bg-siue-red/10">
              <BookOpen size={18} className="text-siue-red" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-neutral-800">Program Coverage</h2>
              <p className="text-xs text-neutral-500">
                Schools in {title} with an active program of each kind
              </p>
            </div>
          </div>
          {programCoverage.length > 0 ? (
            <div className="space-y-3">
              {programCoverage.map(({ label, count }) => {
                const pct = countySchools.length > 0 ? (count / countySchools.length) * 100 : 0;
                return (
                  <div key={label}>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-sm text-neutral-700">{label}</span>
                      <span className="text-xs font-medium text-neutral-500">
                        {count} school{count !== 1 ? 's' : ''}
                      </span>
                    </div>
                    <div className="h-1.5 bg-neutral-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-siue-red rounded-full"
                        style={{ width: `${Math.min(pct, 100)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-neutral-500 py-4 text-center">
              No programs recorded for schools in this county. Add programs from each school's detail page.
            </p>
          )}
        </Card>
      </div>
    </div>
  );
}
