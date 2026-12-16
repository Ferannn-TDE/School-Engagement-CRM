import { useToday } from '../hooks/useToday';
import { useState, useMemo } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { type ColumnDef } from '@tanstack/react-table';
import { Plus, School, MapPin, ShieldCheck, ShieldOff, CheckCircle } from 'lucide-react';
import { Header } from '../components/layout/Header';
import { StudentsLoadError } from '../components/siueStudents/StudentsLoadError';
import { RowAction, RowActions } from '../components/common/RowActions';
import { Missing } from '../components/common/Missing';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { FilterBar } from '../components/common/FilterBar';
import type { FilterConfig } from '../components/common/FilterBar';
import { Badge } from '../components/common/Badge';
import { DataTable } from '../components/common/DataTable';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { bulkVerifyPlan, type BulkVerifyPlan } from '../utils/bulkVerify';
import { Modal } from '../components/common/Modal';
import { EmptyState } from '../components/common/EmptyState';
import { SchoolForm } from '../components/schools/SchoolForm';
import { useAppContext } from '../context/useAppContext';
import { useUrlState } from '../hooks/useUrlState';
import { countyOptions, inCounty } from '../utils/counties';
import type { School as SchoolType } from '../types';
import { formatSchoolType } from '../utils/helpers';
import { FreshnessIcon, FreshnessLegend } from '../components/common/FreshnessIcon';
import { OneLine } from '../components/common/OneLine';
import { lastUpdatedText, schoolFreshness } from '../utils/freshness';
import { useRole } from '../context/useRole';
import { happenedActivities } from '../utils/activityDates';
import { COLUMN_HELP } from '../constants/columnHelp';
import { contactCountsBySchool, contactCountsOf, hasNoContact } from '../utils/schoolCounts';
import { useSiueStudents } from '../context/useSiueStudents';
import { latestStudentTerm, sortableCount, studentCountText, studentsBySchool } from '../utils/siueStudents';
import { ACTIONS } from '../constants/actions';
import { formatDate } from '../utils/dates';
import { countNoun, formatCount } from '../utils/numbers';

type VerifiedTab = 'all' | 'verified' | 'unverified';

export function SchoolsPage() {
  const { state, verifySchool, verifySchoolsBulk } = useAppContext();
  const today = useToday();
  // Each school's non-archived activities that have happened (upcoming ones aren't
  // counted), and the day of the latest. state.activities already leaves out archived.
  const activityStats = useMemo(() => {
    const m = new Map<string, { count: number; last: string }>();
    for (const a of happenedActivities(state.activities, today)) {
      const day = a.date.slice(0, 10);
      const s = m.get(a.schoolId);
      if (!s) m.set(a.schoolId, { count: 1, last: day });
      else {
        s.count++;
        if (day > s.last) s.last = day;
      }
    }
    return m;
  }, [state.activities, today]);
  const { canEdit } = useRole();
  // SIUE students from each school, newest term with an upload (db/033): editors and admins only.
  const { visible: studentsVisible, data: studentData } = useSiueStudents();
  const studentTerm = studentsVisible ? latestStudentTerm(studentData) : null;
  const studentTotals = useMemo(() => studentsBySchool(studentData, studentTerm, state.schools), [studentData, studentTerm, state.schools]);
  const navigate = useNavigate();
  // Kept in the address so the view survives leaving the tab, a refresh and Back.
  const [search, setSearch] = useUrlState('q');
  const [countyFilter, setCountyFilter] = useUrlState('county');
  const [typeFilter, setTypeFilter] = useUrlState('type');
  const [contactsRaw, setContactsFilter] = useUrlState('contacts');
  const contactsFilter = (contactsRaw === 'has' || contactsRaw === 'none' ? contactsRaw : '') as '' | 'has' | 'none';
  const [tabRaw, setVerifiedTab] = useUrlState('tab', 'all');
  // A filter (not the search) is set: an empty list means "nothing matches", not "none yet".
  const filtered = !!(countyFilter || typeFilter || contactsRaw);
  const clearFilters = () => {
    setCountyFilter('');
    setTypeFilter('');
    setContactsFilter('');
    setSearch('');
  };
  const verifiedTab = (['all', 'verified', 'unverified'].includes(tabRaw) ? tabRaw : 'all') as VerifiedTab;
  const [showAddModal, setShowAddModal] = useState(false);
  // The rows the table shows (search and filters applied, every page): what bulk Verify changes.
  const [shownSchools, setShownSchools] = useState<SchoolType[]>([]);
  const shownPlan = useMemo(() => bulkVerifyPlan(shownSchools), [shownSchools]);
  // Fixed when the confirmation opens, so the count asked about is the count changed.
  const [verifyPlan, setVerifyPlan] = useState<BulkVerifyPlan | null>(null);

  const unverifiedCount = useMemo(
    () => state.schools.filter((s) => !s.isVerified).length,
    [state.schools]
  );

  // One rule on every page: a school has a contact when an ACTIVE person is on file (utils/schoolCounts).
  const contactCounts = useMemo(() => contactCountsBySchool(state.contacts), [state.contacts]);

  const filteredSchools = useMemo(() => {
    let schools = state.schools;
    if (verifiedTab === 'verified') schools = schools.filter((s) => s.isVerified);
    else if (verifiedTab === 'unverified') schools = schools.filter((s) => !s.isVerified);
    if (countyFilter) schools = schools.filter((s) => inCounty(s, countyFilter));
    if (typeFilter) schools = schools.filter((s) => s.schoolType === typeFilter);
    if (contactsFilter === 'has') {
      schools = schools.filter((s) => !hasNoContact(contactCounts, s.id));
    } else if (contactsFilter === 'none') {
      schools = schools.filter((s) => hasNoContact(contactCounts, s.id));
    }
    return schools;
  }, [state.schools, verifiedTab, countyFilter, typeFilter, contactsFilter, contactCounts]);

  // Each county tied to its state: 40 names exist in both Illinois and Missouri.
  const uniqueCounties = useMemo(() => countyOptions(state.schools), [state.schools]);

  const schoolFilters = useMemo((): FilterConfig[] => [
    {
      label: 'County',
      value: countyFilter,
      onChange: setCountyFilter,
      options: uniqueCounties,
      placeholder: 'All counties',
      className: 'w-48',
    },
    {
      label: 'Type',
      value: typeFilter,
      onChange: setTypeFilter,
      options: [
        { value: 'high_school', label: 'High School' },
        { value: 'middle_school', label: 'Middle School' },
      ],
      placeholder: 'All types',
      className: 'w-48',
    },
    {
      label: 'Contacts',
      value: contactsFilter,
      onChange: (v) => setContactsFilter(v as '' | 'has' | 'none'),
      options: [
        { value: 'has', label: 'Has an active contact' },
        { value: 'none', label: 'No active contact' },
      ],
      placeholder: 'Any contacts',
      className: 'w-44',
    },
  ], [uniqueCounties, countyFilter, typeFilter, contactsFilter, setCountyFilter, setTypeFilter, setContactsFilter]);

  const baseColumns: ColumnDef<SchoolType, unknown>[] = useMemo(
    () => [
      {
        accessorKey: 'name',
        header: 'School Name',
        meta: { kind: 'primary' },
        // Two lines at most: the name (with the amber icon when something needs
        // attention) and the district, each cut to fit.
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <Link
                to={`/schools/${encodeURIComponent(row.original.id)}`}
                className="block min-w-0 truncate font-medium text-neutral-800 hover:text-siue-red transition-colors"
                // Type and last update live on the school page; here they're on hover.
                title={`${row.original.name}\n${formatSchoolType(row.original.schoolType)} · ${lastUpdatedText(row.original.lastUpdatedAt, row.original.updatedBy)}`}
                onClick={(e) => e.stopPropagation()}
              >
                {row.original.name}
              </Link>
              <FreshnessIcon flags={schoolFreshness(row.original)} name={row.original.name} />
              {/* Only the exception is marked: nearly every school starts unverified, so the
                  badge is on the verified ones. The Verified and Unverified tabs filter by it. */}
              {row.original.isVerified && <Badge variant="success" className="shrink-0">Verified</Badge>}
            </div>
            {row.original.districtName && (
              <OneLine className="text-xs text-neutral-500">{row.original.districtName}</OneLine>
            )}
          </div>
        ),
      },
      {
        accessorKey: 'county',
        header: 'County',
        meta: { kind: 'text' },
        cell: ({ getValue }) => (getValue() as string)?.trim() ? (
          <div className="flex items-center gap-1 text-neutral-600 break-words">
            <MapPin size={14} className="shrink-0" />
            {getValue() as string}
          </div>
        ) : <Missing label="No county" />,
      },
      {
        id: 'contacts',
        header: 'Contacts',
        meta: { kind: 'number', info: COLUMN_HELP.schoolContacts },
        accessorFn: (s) => contactCountsOf(contactCounts, s.id).active,
        sortDescFirst: true,
        cell: ({ row, getValue }) => {
          const { onFile } = contactCountsOf(contactCounts, row.original.id);
          return (
            <span className="tabular-nums" title={`${formatCount(onFile)} on file, active or not`}>
              {getValue() as number}
            </span>
          );
        },
      },
      {
        // One cell for both: "3 activities", then "last Oct 24, 2026". Sorts by the last date, then the count;
        // schools with none go last.
        id: 'activity',
        header: 'Activity',
        meta: { kind: 'text', width: '13rem', info: COLUMN_HELP.schoolActivity, sortLabels: ['oldest first', 'most recent first'] },
        accessorFn: (s) => {
          const a = activityStats.get(s.id);
          return a ? `${a.last}|${String(a.count).padStart(5, '0')}` : undefined;
        },
        sortUndefined: 'last',
        sortDescFirst: true,
        cell: ({ row }) => {
          const a = activityStats.get(row.original.id);
          if (!a) return <span className="text-neutral-400">None</span>;
          // Two lines, like the name and district: the count, then the last date whole.
          return (
            <div className="min-w-0">
              <div className="text-neutral-700">{countNoun(a.count, 'activity', 'activities')}</div>
              <div className="text-xs text-neutral-500 whitespace-nowrap">last {formatDate(a.last)}</div>
            </div>
          );
        },
      },
      {
        accessorKey: 'isActive',
        header: 'Status',
        meta: { kind: 'badge', card: 'corner', sortLabels: ['inactive first', 'active first'] },
        cell: ({ getValue }) => (
          <Badge variant={getValue() ? 'success' : 'default'}>
            {getValue() ? 'Active' : 'Inactive'}
          </Badge>
        ),
      },
    ],
    [contactCounts, activityStats]
  );

  const verifyColumn: ColumnDef<SchoolType, unknown> = useMemo(
    () => ({
      id: 'verify',
      header: 'Actions',
      meta: { kind: 'actions' },
      cell: ({ row }) => (
        <RowActions>
          <RowAction icon={<CheckCircle size={13} />} label={ACTIONS.verify} onClick={() => verifySchool(row.original.id)} />
        </RowActions>
      ),
    }),
    [verifySchool]
  );

  // Sorts with every count under 5 tied, so the order never gives a hidden count away;
  // schools with none go last.
  const studentsColumn: ColumnDef<SchoolType, unknown> | null = useMemo(
    () => studentTerm ? {
      id: 'siueStudents',
      header: 'SIUE students',
      meta: { kind: 'number', info: `${COLUMN_HELP.siueStudents} Showing ${studentTerm}.` },
      accessorFn: (s) => {
        const n = studentTotals.get(s.id)?.total ?? 0;
        return n ? sortableCount(n) : undefined;
      },
      sortUndefined: 'last',
      sortDescFirst: true,
      cell: ({ row }) => {
        const n = studentTotals.get(row.original.id)?.total ?? 0;
        return n ? <span className="tabular-nums whitespace-nowrap">{studentCountText(n)}</span> : <span className="text-neutral-400">None</span>;
      },
    } : null,
    [studentTerm, studentTotals]
  );

  const columns = useMemo(() => {
    const cols = [...baseColumns];
    if (studentsColumn) cols.splice(cols.findIndex((c) => c.id === 'activity') + 1, 0, studentsColumn);
    return verifiedTab === 'unverified' && canEdit ? [...cols, verifyColumn] : cols;
  }, [verifiedTab, baseColumns, verifyColumn, canEdit, studentsColumn]);

  return (
    <div>
<Header
        title="Schools"
        subtitle={`${formatCount(state.schools.length)} schools in directory`}
        actions={
          canEdit && (
            <Button size="sm" onClick={() => setShowAddModal(true)}>
              <Plus size={16} />
              {ACTIONS.addSchool}
            </Button>
          )
        }
      />
      <div className="p-4 sm:p-6 lg:p-8 space-y-6">
        <StudentsLoadError />

        {/* Verified / Unverified tabs */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex gap-1 bg-neutral-100 p-1 rounded-lg">
            {([
              { key: 'all', label: 'All', icon: <School size={14} /> },
              { key: 'verified', label: 'Verified', icon: <ShieldCheck size={14} /> },
              { key: 'unverified', label: 'Unverified', icon: <ShieldOff size={14} /> },
            ] as const).map(({ key, label, icon }) => (
              <button
                key={key}
                onClick={() => setVerifiedTab(key)}
                className={
                  'flex items-center gap-1.5 px-3 py-1.5 pointer-coarse:min-h-10 rounded-md text-xs font-medium transition-colors ' +
                  (verifiedTab === key
                    ? 'bg-white text-neutral-800 shadow-sm'
                    : 'text-neutral-500 hover:text-neutral-700')
                }
              >
                {icon}
                {label}
                {key === 'unverified' && unverifiedCount > 0 && (
                  <span className="ml-0.5 bg-warning/20 text-warning rounded-full px-1.5 py-0.5 text-xs font-semibold leading-none">
                    {unverifiedCount}
                  </span>
                )}
              </button>
            ))}
          </div>
          {canEdit && verifiedTab === 'unverified' && filteredSchools.length > 0 && shownPlan.ids.length > 0 && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setVerifyPlan(shownPlan)}
              title="Marks the schools shown below, with the search and filters applied"
            >
              <CheckCircle size={14} />
              {ACTIONS.verifyAll} ({formatCount(shownPlan.ids.length)})
            </Button>
          )}
          {verifyPlan && (
            <ConfirmDialog
              open
              onClose={() => setVerifyPlan(null)}
              onConfirm={() => verifySchoolsBulk(verifyPlan.ids)}
              title={verifyPlan.title}
              message={verifyPlan.message}
              confirmLabel={ACTIONS.verify}
              variant="primary"
            />
          )}
        </div>

        {/* Filters */}
        <FilterBar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search schools..."
          filters={schoolFilters}
          onClear={clearFilters}
        />

        {/* Table */}
        {state.schools.length === 0 ? (
          <EmptyState
            icon={<School size={32} />}
            title="No schools yet"
            description="Add your first school to start tracking engagement."
            action={canEdit &&
              <Button onClick={() => setShowAddModal(true)}>
                <Plus size={16} />
                {ACTIONS.addSchool}
              </Button>
            }
          />
        ) : verifiedTab === 'verified' && filteredSchools.length === 0 && !filtered ? (
          <EmptyState
            icon={<ShieldCheck size={32} />}
            title="No verified schools yet"
            description="Switch to the Unverified tab to review and verify school records."
          />
        ) : verifiedTab === 'unverified' && filteredSchools.length === 0 && !filtered ? (
          <EmptyState
            icon={<ShieldCheck size={32} />}
            title="All schools are verified"
            description="Great work — every school record has been verified."
          />
        ) : (
          <>
          <Card padding={false}>
            <DataTable label="Schools" cardsOnPhone exportCount={['school', 'schools']}
              data={filteredSchools}
              exportCsv={{
                name: 'schools',
                columns: [
                  { label: 'School', value: (s) => s.name },
                  { label: 'District', value: (s) => s.districtName },
                  { label: 'County', value: (s) => s.county },
                  { label: 'State', value: (s) => s.state },
                  { label: 'City', value: (s) => s.city },
                  { label: 'Type', value: (s) => formatSchoolType(s.schoolType) },
                  { label: 'Active contacts', value: (s) => contactCountsOf(contactCounts, s.id).active },
                  { label: 'On file', value: (s) => contactCountsOf(contactCounts, s.id).onFile },
                  { label: 'Activities', value: (s) => activityStats.get(s.id)?.count ?? 0 },
                  { label: 'Last activity', value: (s) => activityStats.get(s.id)?.last },
                  // Counts only, with "fewer than 5" for small ones; editors and admins only.
                  ...(studentTerm ? [{
                    label: `SIUE students (${studentTerm})`,
                    value: (s: SchoolType) => { const n = studentTotals.get(s.id)?.total ?? 0; return n ? studentCountText(n) : ''; },
                  }] : []),
                  { label: 'Status', value: (s) => (s.isActive ? 'Active' : 'Inactive') },
                  { label: 'Verified', value: (s) => (s.isVerified ? 'Yes' : 'No') },
                  { label: 'Last updated', value: (s) => s.lastUpdatedAt?.slice(0, 10) },
                  { label: 'Needs attention', value: (s) => schoolFreshness(s).map((f) => f.label).join('; ') },
                ],
              }}
              columns={columns}
              searchValue={search}
              onRowsShownChange={setShownSchools}
              urlState
              resetKey={[verifiedTab, countyFilter, typeFilter, contactsFilter].join('|')}
              onRowClick={(school) => navigate(`/schools/${encodeURIComponent(school.id)}`)}
              emptyMessage="No schools match your filters."
              emptyAction={(filtered || search) && <Button variant="secondary" onClick={clearFilters}>Clear filters</Button>}
            />
          </Card>
          <FreshnessLegend />
          </>
        )}
      </div>

      {/* Add School Modal */}
      <Modal
        open={showAddModal}
        onClose={() => setShowAddModal(false)}
        title={ACTIONS.addSchool}
        size="lg"
      >
        <SchoolForm onClose={() => setShowAddModal(false)} />
      </Modal>
    </div>
  );
}
