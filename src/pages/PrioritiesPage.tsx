import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  School, Clock, MapPin, CheckCircle2, Plus, ExternalLink, UserPlus, UserX, Download, GraduationCap, History
} from 'lucide-react';
import { Header } from '../components/layout/Header';
import { StudentsLoadError } from '../components/siueStudents/StudentsLoadError';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { ExportCsvButton } from '../components/common/ExportCsvButton';
import { Modal } from '../components/common/Modal';
import { LogContactForm } from '../components/activities/LogContactForm';
import { useAppContext } from '../context/useAppContext';
import { priorityLists, countyGaps } from '../utils/priorities';
import { dayOf, daysBetween, formatDay } from '../utils/reports';
import { activityTypeLabel } from '../utils/reportLists';
import { classNames } from '../utils/helpers';
import { useToday } from '../hooks/useToday';
import { countyGroupName, countyKey, countyLabel, countyPath } from '../utils/counties';
import { useUrlState } from '../hooks/useUrlState';
import { useRole } from '../context/useRole';
import { Pagination } from '../components/common/Pagination';
import { RowMenu } from '../components/common/RowActions';
import { Missing } from '../components/common/Missing';
import { HeaderWithInfo } from '../components/common/InfoTip';
import { COLUMN_HELP } from '../constants/columnHelp';
import { ColGroup, cellClass, headClass, tableProps, type ColumnSpec } from '../components/common/tableColumns';
import { RECENT_CONTACT_DAYS } from '../constants/reportSettings';
import { useSiueStudents } from '../context/useSiueStudents';
import { latestStudentTerm, sendsNeverReached, studentsBySchool, studentsText } from '../utils/siueStudents';
import { ScrollRegion } from '../components/common/ScrollRegion';
import { ACTIONS } from '../constants/actions';
import { formatCount } from '../utils/numbers';

/** How overdue something is, used to colour the left edge of a row.
 *  Deliberately distinct from SIUE red, which means "brand", not "urgent". */
type Urgency = 'overdue' | 'due' | 'cold';

const urgencyBar: Record<Urgency, string> = {
  overdue: 'bg-attention-high',
  due: 'bg-attention-medium',
  cold: 'bg-attention-low',
};

/** One row of a worklist. Every list shares this shape so the columns line up
 *  across sections and the eye can scan straight down a column. */
export interface WorkItem {
  id: string;
  name: string;
  county: string;
  contactCount: number;
  lastContact: string;
  /** More about the reason, on hover (e.g. the event's name). */
  reasonDetail?: string;
  /** The last contact's type, shown on a second line (Recently in touch). */
  lastContactType?: string;
  reason: string;
  urgency: Urgency;
}

const ROWS_PER_PAGE = 25;

/** School, County, Contacts, Last contact, Why it's here, Actions: the same on every list. */
const WORK_COLUMNS: ColumnSpec[] = [
  'primary',
  { kind: 'text', width: '9rem' },
  'number',
  { kind: 'date', width: '10rem' },
  { kind: 'text', width: '17rem' },
  'actions',
];

type ListKey = 'recent' | 'never' | 'nocontact' | 'older' | 'counties' | 'students';

/** One of the four equal boxes in the grid. The chosen one shows its list below. */
function ListTile({ icon, title, description, count, selected, onSelect }: {
  icon: ReactNode;
  title: string;
  description: string;
  count: number;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={classNames(
        'h-full w-full rounded-xl border bg-white px-6 py-5 text-left transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-siue-red',
        selected ? 'border-siue-red ring-1 ring-siue-red' : 'border-neutral-100 shadow-sm hover:bg-neutral-50'
      )}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <span className="mt-0.5 shrink-0 text-neutral-400">{icon}</span>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-neutral-800">{title}</h2>
            <p className="text-sm text-neutral-500 mt-0.5">{description}</p>
          </div>
        </div>
        <Badge variant={count === 0 ? 'success' : 'info'}>{formatCount(count)}</Badge>
      </div>
    </button>
  );
}

/** A worklist as a table with fixed column widths, one page at a time. Actions are
 *  the last column: Log (for people who can edit) and Open school. */
function WorkTable({
  items,
  onLog,
  page,
  onPageChange,
  recent = false,
}: {
  items: WorkItem[];
  /** Recently in touch: Last contact also shows its type, and why the school stays. */
  recent?: boolean;
  onLog?: (item: WorkItem) => void;
  /** Controlled by the page so each list's page number lives in the address. */
  page: number;
  onPageChange: (page: number) => void;
}) {
  const navigate = useNavigate();
  const pageCount = Math.max(1, Math.ceil(items.length / ROWS_PER_PAGE));
  const current = Math.min(page, pageCount);
  const start = (current - 1) * ROWS_PER_PAGE;
  const slice = items.slice(start, start + ROWS_PER_PAGE);

  return (
    <div className="pb-4">
      <ScrollRegion label="Schools to work on">
        <table {...tableProps(WORK_COLUMNS, 'text-sm')}>
          <ColGroup specs={WORK_COLUMNS} />
          <thead className="bg-neutral-50 border-b border-neutral-100">
            <tr>
              <th className={`${headClass(WORK_COLUMNS[0])} pl-6`}>School</th>
              <th className={headClass(WORK_COLUMNS[1])}>County</th>
              <th className={headClass(WORK_COLUMNS[2])}><HeaderWithInfo label="Contacts" info={COLUMN_HELP.activeContacts} /></th>
              <th className={headClass(WORK_COLUMNS[3])}><HeaderWithInfo label="Last contact" info={recent ? COLUMN_HELP.recentLastContact : COLUMN_HELP.lastContact} /></th>
              <th className={headClass(WORK_COLUMNS[4])}><HeaderWithInfo label={'Why it\u2019s here'} info={COLUMN_HELP.whyHere} /></th>
              <th className={headClass(WORK_COLUMNS[5])}>Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-50">
            {slice.map((item) => (
              <tr key={item.id} className="hover:bg-neutral-50 transition-colors" style={{ height: '4rem' }}>
                <td className={`${cellClass(WORK_COLUMNS[0])} relative pl-6`}>
                  <span className={`absolute left-0 top-0 bottom-0 w-1 ${urgencyBar[item.urgency]}`} aria-hidden="true" />
                  <Link
                    to={`/schools/${encodeURIComponent(item.id)}`}
                    className="line-clamp-2 break-words font-medium text-neutral-800 hover:text-siue-red transition-colors"
                    title={item.name}
                  >
                    {item.name}
                  </Link>
                </td>
                <td className={`${cellClass(WORK_COLUMNS[1])} truncate text-neutral-600`} title={item.county}>{item.county || <Missing label="No county" />}</td>
                <td className={`${cellClass(WORK_COLUMNS[2])} text-neutral-700`}>{item.contactCount}</td>
                {/* Date, and the type on a second line, within the 64px row: nothing runs into the next column. */}
                <td className={`${cellClass(WORK_COLUMNS[3])} text-neutral-600`}>
                  <span className="block whitespace-nowrap">{item.lastContact}</span>
                  {item.lastContactType && <span className="block truncate text-xs text-neutral-500" title={item.lastContactType}>{item.lastContactType}</span>}
                </td>
                {/* Up to two lines, the rest on hover: rows stay the same height. */}
                <td className={`${cellClass(WORK_COLUMNS[4])} text-neutral-600`}><span className="line-clamp-2" title={item.reasonDetail ? `${item.reason} ${item.reasonDetail}` : item.reason}>{item.reason}</span></td>
                <td className={cellClass(WORK_COLUMNS[5])}>
                  {/* The same Actions menu as Schools and Contacts. */}
                  <RowMenu
                    name={item.name}
                    items={[
                      ...(onLog ? [{ icon: <Plus size={14} />, label: ACTIONS.logActivity, onClick: () => onLog(item) }] : []),
                      { icon: <ExternalLink size={14} />, label: 'Open school', onClick: () => navigate(`/schools/${encodeURIComponent(item.id)}`) },
                    ]}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
      <Pagination pageIndex={current - 1} pageSize={ROWS_PER_PAGE} total={items.length} onPageChange={(i) => onPageChange(i + 1)} noun="schools" />
    </div>
  );
}

export function PrioritiesPage() {
  const { canEdit } = useRole();
  const { state } = useAppContext();
  const navigate = useNavigate();
  const today = useToday();
  // Kept in the address so the view survives leaving the tab, a refresh and Back:
  // which list is open, and each list's page number.
  const [listRaw, setList] = useUrlState('list', 'recent');
  // SIUE students (db/033): editors and admins only, once a term has been uploaded.
  const { visible: studentsVisible, data: studentData } = useSiueStudents();
  const studentTerm = studentsVisible ? latestStudentTerm(studentData) : null;
  const keys: ListKey[] = ['recent', 'never', 'nocontact', 'older', 'counties', ...(studentTerm ? ['students' as const] : [])];
  const list: ListKey = keys.includes(listRaw as ListKey) ? (listRaw as ListKey) : 'recent';
  const [recentPage, setRecentPage] = useUrlState('p_recent', '1');
  const [neverPage, setNeverPage] = useUrlState('p_never', '1');
  const [noContactPage, setNoContactPage] = useUrlState('p_nocontact', '1');
  const [olderPage, setOlderPage] = useUrlState('p_older', '1');
  const [studentsPage, setStudentsPage] = useUrlState('p_students', '1');
  const pageNum = (v: string) => Math.max(1, Number(v) || 1);
  const [logFor, setLogFor] = useState<WorkItem | null>(null);

  const lists = useMemo(
    () => priorityLists(state.schools, state.contacts, state.activities, state.events, today),
    [state.schools, state.contacts, state.activities, state.events, today]
  );

  // Not one of the lists above: a school here can also be on any of them. Counts come
  // from the newest term's current upload, all student types; under 5 reads "fewer than 5".
  const sendsNoOutreach = useMemo(
    () => studentTerm ? sendsNeverReached(state.schools, state.activities, studentsBySchool(studentData, studentTerm, state.schools), today) : [],
    [studentTerm, studentData, state.schools, state.activities, today]
  );

  // The shared columns, so rows line up across lists.
  const rows = useMemo(() => {
    const school = new Map(state.schools.map((s) => [s.id, s]));
    const event = new Map(state.events.map((e) => [e.id, e]));
    const contacts = new Map<string, number>();
    for (const c of state.contacts) if (c.isActive) contacts.set(c.schoolId, (contacts.get(c.schoolId) ?? 0) + 1);
    const lastDay = new Map<string, string>();
    for (const a of state.activities) {
      const d = dayOf(a.date);
      if (d > today) continue;
      if (!lastDay.has(a.schoolId) || d > lastDay.get(a.schoolId)!) lastDay.set(a.schoolId, d);
    }
    const item = (id: string, reason: string, urgency: Urgency, lastContact?: string, lastContactType?: string): WorkItem => {
      const s = school.get(id);
      const d = lastDay.get(id);
      return {
        id, name: s?.name ?? id, county: s?.county ?? '', contactCount: contacts.get(id) ?? 0,
        lastContact: lastContact ?? (d ? formatDay(d) : 'Never'), lastContactType, reason, urgency,
      };
    };
    const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
    return {
      recent: lists.recent.map((x) => item(x.schoolId,
        x.daysLeft === 0 ? 'Leaves the list tomorrow.' : `Leaves the list in ${plural(x.daysLeft, 'day')}.`,
        x.daysLeft <= 14 ? 'overdue' : 'due',
        formatDay(x.lastDay), activityTypeLabel(x.lastType, x.lastTypeOther))),
      // Short enough for two lines at 1280px; the event's name is on hover, and the
      // Contacts column already shows how many people are on file.
      neverReached: lists.neverReached.map((x) => ({
        ...item(x.schoolId, x.upcoming ? `On an event ${formatDay(x.upcoming.day)}. Never contacted.` : 'Never contacted.',
          x.upcoming ? 'due' : 'cold'),
        reasonDetail: x.upcoming ? `${event.get(x.upcoming.eventId)?.name ?? 'An event'}, ${formatDay(x.upcoming.day)}` : undefined,
      })),
      noContact: lists.noContact.map((x) => {
        const s = school.get(x.schoolId);
        const why = x.lastDay
          ? 'Contacted, but no contact person.'
          : s?.sourceStatus === 'working' ? 'Website works: check its staff page.'
          : s?.sourceStatus === 'broken' ? 'Website link is broken.'
          : s?.sourceStatus === 'not_found' ? 'No website found.'
          : 'No contact person on file.';
        return { ...item(x.schoolId, why, x.lastDay ? 'due' : 'cold'),
          reasonDetail: x.lastDay ? undefined : 'No contact person on file' };
      }),
      older: lists.older.map((x) => item(x.schoolId, `No contact in ${plural(daysBetween(x.lastDay, today), 'day')}.`, 'cold',
        formatDay(x.lastDay), activityTypeLabel(x.lastType, x.lastTypeOther))),
      students: sendsNoOutreach.map((x) => item(x.schoolId,
        `${studentsText(x.students)} at SIUE (${studentTerm}). No outreach logged.`, 'due')),
    };
  }, [lists, sendsNoOutreach, studentTerm, state.schools, state.events, state.contacts, state.activities, today]);

  const gaps = useMemo(
    () => countyGaps(state.schools, state.contacts, state.activities, today,
      (s) => countyKey(s.county, s.state), (s) => countyGroupName(s.county)),
    [state.schools, state.contacts, state.activities, today]
  );

  // Generate Lists, limited to these schools' contacts (for event invites). The school
  // list travels with the page change, not in the address, so the link stays short.
  const exportContacts = (schoolIds: string[], label: string) =>
    // The schools that send students are editors' and admins' to see, there too.
    navigate('/generate', { state: { schoolIds, label, editorsOnly: list === 'students' } });


  const tiles: { key: ListKey; icon: ReactNode; title: string; description: string; count: number }[] = [
    { key: 'recent', icon: <Clock size={18} />, title: 'Recently in touch: keep the connection going',
      description: `Any visit, call, email or event in the last ${RECENT_CONTACT_DAYS} days. Oldest contact first.`, count: lists.recent.length },
    { key: 'never', icon: <UserPlus size={18} />, title: 'Has contacts but never reached out',
      description: 'A contact person on file, but nothing ever logged. Schools on an upcoming event first.', count: lists.neverReached.length },
    { key: 'nocontact', icon: <UserX size={18} />, title: 'No contact person on file',
      description: 'No active contact to reach. Schools already contacted first, then those with a working website.', count: lists.noContact.length },
    { key: 'older', icon: <History size={18} />, title: 'Contacted before, but not lately',
      description: `A contact person on file, and the last contact was more than ${RECENT_CONTACT_DAYS} days ago. Longest wait first.`, count: lists.older.length },
    { key: 'counties', icon: <MapPin size={18} />, title: 'Counties with the widest gaps',
      description: 'Where the most schools have no contact person on file.', count: gaps.length },
    ...(studentTerm ? [{ key: 'students' as const, icon: <GraduationCap size={18} />, title: 'Sends us students, but we\u2019ve never reached out',
      description: `Current SIUE students came from these schools (${studentTerm}), but no outreach is logged or imported. Most students first. Editors and admins only.`,
      count: sendsNoOutreach.length }] : []),
  ];
  const chosen = tiles.find((t) => t.key === list)!;
  const exportable = list === 'recent' ? lists.recent : list === 'never' ? lists.neverReached : list === 'older' ? lists.older : list === 'students' ? sendsNoOutreach : null;

  return (
    <div>
      <Header title="Priorities" subtitle="Schools waiting on you, most urgent first" />
      <div className="p-4 sm:p-6 lg:p-8 space-y-6">
        <StudentsLoadError />

        <div className="grid grid-cols-1 md:grid-cols-2 auto-rows-fr gap-5">
          {tiles.map((t, i) => (
            // An odd last box takes the whole row, so the grid stays even.
            <div key={t.key} className={i === tiles.length - 1 && i % 2 === 0 ? 'md:col-span-2' : undefined}>
              <ListTile icon={t.icon} title={t.title} description={t.description} count={t.count}
                selected={list === t.key} onSelect={() => setList(t.key)} />
            </div>
          ))}
        </div>

        <Card padding={false}>
          <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-neutral-100">
            <div>
              <h2 className="text-base font-semibold text-neutral-800">{chosen.title}</h2>
              <p className="text-sm text-neutral-500">{formatCount(chosen.count)} {list === 'counties' ? 'counties' : 'schools'}</p>
            </div>
            <div className="flex flex-wrap gap-2 print:hidden">
              {exportable && exportable.length > 0 && (
                <Button size="sm" variant="secondary" onClick={() => exportContacts(exportable.map((x) => x.schoolId), chosen.title)}>
                  <Download size={14} />
                  Export contacts
                </Button>
              )}
              {list === 'counties' ? (
                <ExportCsvButton name="priorities-county-gaps" rows={gaps} columns={[
                  { label: 'County', value: (c) => c.county },
                  { label: 'State', value: (c) => c.state },
                  { label: 'Schools', value: (c) => c.total },
                  { label: 'With a contact person', value: (c) => c.withContact },
                  { label: 'No contact person', value: (c) => c.total - c.withContact },
                  { label: 'Never contacted', value: (c) => c.neverContacted },
                ]} />
              ) : (
                <ExportCsvButton name={`priorities-${chosen.title}`}
                  rows={list === 'recent' ? rows.recent : list === 'never' ? rows.neverReached : list === 'older' ? rows.older : list === 'students' ? rows.students : rows.noContact}
                  columns={[
                    { label: 'School', value: (r: WorkItem) => r.name },
                    { label: 'County', value: (r: WorkItem) => r.county },
                    { label: 'Contacts', value: (r: WorkItem) => r.contactCount },
                    { label: 'Last contact', value: (r: WorkItem) => r.lastContact },
                    { label: 'Last contact type', value: (r: WorkItem) => r.lastContactType ?? '' },
                    { label: 'Why it\'s here', value: (r: WorkItem) => (r.reasonDetail ? `${r.reason} ${r.reasonDetail}` : r.reason) },
                  ]} />
              )}
            </div>
          </div>
          {chosen.count === 0 ? (
            <div className="py-10 text-center">
              <CheckCircle2 size={28} className="mx-auto mb-3 text-success opacity-60" />
              <p className="text-sm font-medium text-success">Nothing here</p>
            </div>
          ) : list === 'recent' ? (
            <WorkTable recent items={rows.recent} onLog={canEdit ? setLogFor : undefined} page={pageNum(recentPage)} onPageChange={(n) => setRecentPage(String(n))} />
          ) : list === 'never' ? (
            <WorkTable items={rows.neverReached} onLog={canEdit ? setLogFor : undefined} page={pageNum(neverPage)} onPageChange={(n) => setNeverPage(String(n))} />
          ) : list === 'older' ? (
            <WorkTable items={rows.older} onLog={canEdit ? setLogFor : undefined} page={pageNum(olderPage)} onPageChange={(n) => setOlderPage(String(n))} />
          ) : list === 'students' ? (
            <WorkTable items={rows.students} onLog={canEdit ? setLogFor : undefined} page={pageNum(studentsPage)} onPageChange={(n) => setStudentsPage(String(n))} />
          ) : list === 'nocontact' ? (
            <WorkTable items={rows.noContact} onLog={canEdit ? setLogFor : undefined} page={pageNum(noContactPage)} onPageChange={(n) => setNoContactPage(String(n))} />
          ) : (
            <>
              <div className="divide-y divide-neutral-50">
                {gaps.slice(0, 12).map((c) => {
                  const rate = c.total ? c.withContact / c.total : 0;
                  const without = c.total - c.withContact;
                  return (
                    <div key={countyKey(c.county, c.state)} className="relative">
                      <span className={`absolute left-0 top-0 bottom-0 w-1 ${rate < 0.34 ? urgencyBar.overdue : urgencyBar.due}`} aria-hidden="true" />
                      <div className="px-6 py-3">
                        <div className="flex items-center justify-between gap-4 mb-1.5">
                          <Link to={countyPath(c.county, c.state)} className="text-sm font-medium text-neutral-800 hover:text-siue-red transition-colors truncate">
                            {countyLabel(c.county, c.state)}
                          </Link>
                          <span className="text-xs text-neutral-600 shrink-0">
                            <span className="font-medium text-attention-high-text">{without} with no contact person</span>
                            {' · '}{c.neverContacted} never contacted
                          </span>
                        </div>
                        <div className="flex items-center gap-3">
                          <div className="flex-1 h-1.5 bg-neutral-100 rounded-full overflow-hidden">
                            <div className="h-full bg-attention-medium rounded-full" style={{ width: `${Math.round(rate * 100)}%` }} />
                          </div>
                          <span className="text-xs text-neutral-500 shrink-0 text-right">
                            {c.withContact} of {c.total} have a contact person
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              {gaps.length > 12 && (
                <div className="px-6 py-3 text-xs text-neutral-500 border-t border-neutral-100">
                  Showing the 12 widest gaps of {formatCount(gaps.length)} counties.
                </div>
              )}
            </>
          )}
        </Card>

        <p className="text-xs text-neutral-500 flex items-center gap-1.5 pt-2">
          <School size={13} />
          Charts and totals for the whole program live on the Reports page.
        </p>
      </div>

      <Modal
        open={logFor !== null}
        onClose={() => setLogFor(null)}
        title={logFor ? `${ACTIONS.logActivity} — ${logFor.name}` : ACTIONS.logActivity}
        size="md"
      >
        {logFor && <LogContactForm schoolId={logFor.id} onClose={() => setLogFor(null)} />}
      </Modal>
    </div>
  );
}
