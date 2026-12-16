import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useMemo } from 'react';
import { Copy, Download, MapPin, X } from 'lucide-react';
import { Header } from '../components/layout/Header';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Select } from '../components/common/Select';
import { Badge } from '../components/common/Badge';
import { OneLine } from '../components/common/OneLine';
import { useAppContext } from '../context/useAppContext';
import { useRole } from '../context/useRole';
import { EventPicker } from '../components/events/EventPicker';
import { useUrlState } from '../hooks/useUrlState';
import { ACTIONS } from '../constants/actions';
import { countyChoiceLabel, countyOptions } from '../utils/counties';
import { ContactRole, ContactRoleLabels } from '../types';
import { contactRoleLabel } from '../utils/contactRoles';
import { contactsToCsv, downloadFile } from '../utils/helpers';
import { emailsForClipboard } from '../utils/spreadsheetSafe';
import toast from 'react-hot-toast';
import { type ColumnDef } from '@tanstack/react-table';
import { DataTable } from '../components/common/DataTable';
import { Missing } from '../components/common/Missing';
import type { Contact, School } from '../types';
import { buildContactList } from '../utils/generateList';
import { buildEmailList } from '../utils/emailList';
import { useToday } from '../hooks/useToday';
import { formatCount } from '../utils/numbers';

// Three columns so the preview fits its card at 1440 (design gap D3): the person with their
// role beneath, the school with its county beneath, and the email. The files are unchanged.
function previewColumnsFor(getSchoolById: (id: string) => School | undefined): ColumnDef<Contact, unknown>[] {
  return [
    {
      id: 'name',
      header: 'Person',
      enableSorting: false,
      meta: { kind: 'primary', width: '9rem' },
      accessorFn: (c) => `${c.firstName} ${c.lastName}`.trim(),
      cell: ({ row, getValue }) => (
        <div className="min-w-0">
          <OneLine className="font-medium text-neutral-800">{getValue() as string}</OneLine>
          <OneLine className="text-xs text-neutral-500">{contactRoleLabel(row.original)}</OneLine>
        </div>
      ),
    },
    {
      id: 'school',
      header: 'School',
      enableSorting: false,
      meta: { kind: 'text', width: '12rem' },
      accessorFn: (c) => getSchoolById(c.schoolId)?.name ?? '',
      cell: ({ row, getValue }) => {
        const county = getSchoolById(row.original.schoolId)?.county;
        return (getValue() as string) ? (
          <div className="min-w-0">
            <OneLine className="text-neutral-700">{getValue() as string}</OneLine>
            {county && <OneLine className="text-xs text-neutral-500">{county}</OneLine>}
          </div>
        ) : <Missing label="No school" />;
      },
    },
    {
      accessorKey: 'email',
      header: 'Email',
      enableSorting: false,
      meta: { kind: 'text', width: '14rem' },
      cell: ({ row }) => row.original.email
        ? <OneLine className="text-neutral-700">{row.original.email}</OneLine>
        : <Missing label="No email" />,
    },
  ];
}

/**
 * The preview's one sort control (design gap D3): role and county sit under the name and
 * school, so they can't be column headers. Blanks go last either way. Only the preview's
 * order changes: the copied text and files come from the list itself.
 */
const PREVIEW_SORTS = [
  { value: 'person', label: 'Person' },
  { value: 'school', label: 'School' },
  { value: 'role', label: 'Role' },
  { value: 'county', label: 'County' },
] as const;
const SORT_OPTIONS = PREVIEW_SORTS.flatMap(({ value, label }) => [
  { value: `${value}-asc`, label: `${label}, A to Z` },
  { value: `${value}-desc`, label: `${label}, Z to A` },
]);

const NATURAL: Intl.CollatorOptions = { numeric: true, sensitivity: 'base' };

function sortPreview(contacts: Contact[], sort: string, getSchoolById: (id: string) => School | undefined): Contact[] {
  const [key, dir] = sort.split('-');
  const person = (c: Contact) => `${c.firstName} ${c.lastName}`.trim();
  const valueOf: Record<string, (c: Contact) => string> = {
    person,
    school: (c) => getSchoolById(c.schoolId)?.name ?? '',
    role: (c) => contactRoleLabel(c),
    county: (c) => getSchoolById(c.schoolId)?.county ?? '',
  };
  const get = valueOf[key] ?? person;
  const sign = dir === 'desc' ? -1 : 1;
  return [...contacts].sort((a, b) => {
    const x = get(a).trim();
    const y = get(b).trim();
    if (!x !== !y) return x ? -1 : 1;
    // Natural order: "Person 2" before "Person 11", as the column headers sorted.
    return sign * x.localeCompare(y, 'en', NATURAL) || person(a).localeCompare(person(b), 'en', NATURAL);
  });
}

export function GenerateListsPage() {
  const { state, loadErrors, getSchoolById } = useAppContext();
  const previewColumns = useMemo(() => previewColumnsFor(getSchoolById), [getSchoolById]);
  // Kept in the address so a list's settings survive leaving the tab, a refresh and
  // Back, and a link to a list can be shared.
  const [countyFilter, setCountyFilter] = useUrlState('county');
  const [roleFilter, setRoleFilter] = useUrlState('role');
  const [schoolTypeFilter, setSchoolTypeFilter] = useUrlState('type');
  const [eventFilter, setEventFilter] = useUrlState('event');
  const filtered = !!(countyFilter || roleFilter || schoolTypeFilter || eventFilter);
  // The same four filters the side panel's button always cleared; the checkboxes stay.
  const clearFilters = () => {
    setCountyFilter('');
    setRoleFilter('');
    setSchoolTypeFilter('');
    setEventFilter('');
  };
  const [activeRaw, setActiveRaw] = useUrlState('active', '1');
  const activeOnly = activeRaw !== '0';
  const setActiveOnly = (on: boolean) => setActiveRaw(on ? '1' : '0');
  // On by default: every scraped contact starts unverified, so leaving them out
  // produced an empty list. The export's Verified column still tells them apart.
  const [unverifiedRaw, setUnverifiedRaw] = useUrlState('unverified', '1');
  const includeUnverified = unverifiedRaw !== '0';
  const setIncludeUnverified = (on: boolean) => setUnverifiedRaw(on ? '1' : '0');
  const [formatRaw, setFormatRaw] = useUrlState('format', 'email');
  const exportFormat = (['email', 'csv', 'mailing'].includes(formatRaw) ? formatRaw : 'email') as 'email' | 'csv' | 'mailing';
  const setExportFormat = (f: 'email' | 'csv' | 'mailing') => setFormatRaw(f);

  // Limited to a set of schools, e.g. "Export contacts" on Priorities. The list comes with
  // the page change (location.state), not the address, so the link stays short; it's
  // dropped with the chip's ×, or by opening Generate Lists again from the menu.
  const location = useLocation();
  const navigate = useNavigate();
  const today = useToday();
  const { canEdit } = useRole();
  const sent = location.state as { schoolIds?: string[]; label?: string; editorsOnly?: boolean } | null;
  // The schools that send SIUE students are for editors and admins only (audit C05).
  const limit = sent && (!sent.editorsOnly || canEdit) ? sent : null;
  const limitIds = useMemo(() => (limit?.schoolIds?.length ? new Set(limit.schoolIds) : null), [limit]);
  const clearLimit = () => navigate(`${location.pathname}${location.search}`, { replace: true, state: null });

  // Each county tied to its state: 40 names exist in both Illinois and Missouri.
  const uniqueCounties = useMemo(() => countyOptions(state.schools), [state.schools]);

  const list = useMemo(
    () => buildContactList(
      { ...state, activitiesFailed: loadErrors.activities !== undefined },
      {
        county: countyFilter, role: roleFilter, schoolType: schoolTypeFilter, eventId: eventFilter,
        activeOnly, includeUnverified, limitIds,
      },
      today,
    ),
    [state, loadErrors.activities, countyFilter, roleFilter, schoolTypeFilter, eventFilter, activeOnly, includeUnverified, limitIds, today]
  );
  const filteredContacts = list.contacts;
  // The copy and the CSV count addresses, not people (audit B11): no blank, repeated or
  // malformed address. Mailing labels are postal and keep every contact.
  const emailList = useMemo(() => buildEmailList(filteredContacts), [filteredContacts]);
  const [sortRaw, setSort] = useUrlState('sort', 'person-asc');
  const sort = SORT_OPTIONS.some((o) => o.value === sortRaw) ? sortRaw : 'person-asc';
  const previewRows = useMemo(() => sortPreview(filteredContacts, sort, getSchoolById), [filteredContacts, sort, getSchoolById]);
  const byEmail = exportFormat !== 'mailing';

  const handleCopyEmails = () => {
    const emails = emailsForClipboard(emailList.addresses);
    navigator.clipboard.writeText(emails).then(
      () => toast.success(`Copied ${emailList.summary}`),
    ).catch(() => toast.error('Couldn’t copy to the clipboard. Allow clipboard access for this site and try again.'));
  };

  const handleExportCsv = () => {
    const rows = emailList.contacts.map((c) => {
      const school = getSchoolById(c.schoolId);
      return {
        firstName: c.firstName,
        lastName: c.lastName,
        email: c.email.trim(),
        phone: c.phone || '',
        role: contactRoleLabel(c),
        school: school?.name || '',
        county: school?.county || '',
        address: school?.address || '',
        city: school?.city || '',
        state: school?.state || '',
        zipCode: school?.zipCode || '',
        verified: c.isVerified ? 'Yes' : 'No',
      };
    });
    const csv = contactsToCsv(
      rows,
      ['firstName', 'lastName', 'email', 'phone', 'role', 'school', 'county', 'address', 'city', 'state', 'zipCode', 'verified']
    );
    downloadFile(csv, 'contacts-export.csv');
    toast.success(`Exported ${emailList.summary}`);
  };

  const handleExportMailing = () => {
    const labels = filteredContacts.map((c) => {
      const school = getSchoolById(c.schoolId);
      return [
        `${c.firstName} ${c.lastName}`,
        school?.name || '',
        school?.address || '',
        `${school?.city || ''}, ${school?.state || ''} ${school?.zipCode || ''}`,
      ].join('\n');
    });
    downloadFile(labels.join('\n\n---\n\n'), 'mailing-labels.txt');
    toast.success(`Generated ${formatCount(labels.length)} mailing labels`);
  };

  const handleExport = () => {
    if (exportFormat === 'email') handleCopyEmails();
    else if (exportFormat === 'csv') handleExportCsv();
    else handleExportMailing();
  };

  const roleOptions = Object.values(ContactRole).map((role) => ({
    value: role,
    label: ContactRoleLabels[role],
  }));

  return (
    <div>
<Header
        title="Generate Lists"
        subtitle="Build filtered mailing and email lists"
      />
      <div className="p-4 sm:p-6 lg:p-8 space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Filter Builder */}
          <Card className="lg:col-span-1">
            <h3 className="text-base font-semibold text-neutral-800 mb-4">Filter Contacts</h3>
            <div className="space-y-4">
              <Select
                label="County"
                options={uniqueCounties}
                placeholder="All Counties"
                value={countyFilter}
                onChange={(e) => setCountyFilter(e.target.value)}
              />
              <Select
                label="Contact Role"
                options={roleOptions}
                placeholder="All Roles"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
              />
              <Select
                label="School Type"
                options={[
                  { value: 'high_school', label: 'High School' },
                  { value: 'middle_school', label: 'Middle School' },
                ]}
                placeholder="All Types"
                value={schoolTypeFilter}
                onChange={(e) => setSchoolTypeFilter(e.target.value)}
              />
              <EventPicker
                id="lists-event"
                label="Event Participation"
                value={eventFilter}
                noneLabel="All events"
                linkableOnly={false}
                onChange={(id) => setEventFilter(id)}
              />
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={activeOnly}
                  onChange={(e) => setActiveOnly(e.target.checked)}
                  className="rounded border-neutral-300 text-siue-red focus:ring-siue-red"
                />
                <span className="text-sm text-neutral-700">Active contacts only</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeUnverified}
                  onChange={(e) => setIncludeUnverified(e.target.checked)}
                  className="rounded border-neutral-300 text-siue-red focus:ring-siue-red"
                />
                <span className="text-sm text-neutral-700">Include unverified contacts</span>
              </label>

              <div className="pt-4 border-t border-neutral-100">
                <Select
                  label="Export Format"
                  options={[
                    { value: 'email', label: 'Email List (clipboard)' },
                    { value: 'csv', label: 'Full CSV Export' },
                    { value: 'mailing', label: 'Mailing Labels' },
                  ]}
                  value={exportFormat}
                  onChange={(e) => setExportFormat(e.target.value as 'email' | 'csv' | 'mailing')}
                />
              </div>

              {list.blocked && (
                <p role="alert" className="text-sm text-error">{list.blocked}</p>
              )}
              <Button className="w-full" onClick={handleExport} disabled={!!list.blocked || filteredContacts.length === 0 || (byEmail && emailList.addresses.length === 0)}>
                {exportFormat === 'email' ? <Copy size={16} /> : <Download size={16} />}
                {exportFormat === 'email'
                  ? ACTIONS.copyEmails
                  : exportFormat === 'csv'
                  ? ACTIONS.downloadCsv
                  : ACTIONS.downloadLabels}
              </Button>

              {filtered && (
                <Button variant="ghost" size="sm" className="w-full" onClick={clearFilters}>
                  Clear filters
                </Button>
              )}
            </div>
          </Card>

          {/* Preview */}
          <Card className="lg:col-span-2" padding={false}>
            <div className="px-6 py-4 border-b border-neutral-100">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-neutral-800">
                  Preview ({formatCount(filteredContacts.length)} contacts)
                </h3>
                <div className="flex flex-wrap gap-2">
                  {limitIds && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-siue-red/10 pl-2.5 pr-1 py-0.5 text-xs font-medium text-siue-red">
                      From Priorities: {limit?.label} ({formatCount(limitIds.size)} schools)
                      <button type="button" onClick={clearLimit} aria-label="Remove the Priorities limit" className="rounded-full p-0.5 hover:bg-siue-red/20">
                        <X size={12} />
                      </button>
                    </span>
                  )}
                  {countyFilter && <Badge><MapPin size={12} className="mr-1" />{countyChoiceLabel(countyFilter)}</Badge>}
                  {roleFilter && <Badge variant="info">{ContactRoleLabels[roleFilter as ContactRole]}</Badge>}
                </div>
              </div>
              {byEmail && filteredContacts.length > 0 && !list.blocked && (
                <p className="mt-1 text-sm text-neutral-600" aria-live="polite">
                  {exportFormat === 'email' ? 'Copies' : 'Exports'} {emailList.summary}
                </p>
              )}
              <div className="mt-3 max-w-xs">
                <Select label="Sort by" options={SORT_OPTIONS} value={sort} onChange={(e) => setSort(e.target.value)} />
              </div>
              {byEmail && emailList.invalid.length > 0 && !list.blocked && (
                <div role="status" className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  <p>{emailList.invalidSummary} They’re left out.</p>
                  <ul className="mt-1 space-y-0.5">
                    {emailList.invalid.map((c) => (
                      <li key={c.id}>
                        <Link to={`/contacts?q=${encodeURIComponent(c.email.trim())}`} className="underline hover:text-amber-700">
                          {`${c.firstName} ${c.lastName}`.trim() || 'Unnamed contact'}
                        </Link>
                        {' '}<span className="text-amber-800">{c.email.trim()}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
            <DataTable label="List preview" noun="contacts"
              data={previewRows}
              columns={previewColumns}
              emptyMessage="No contacts match your filters. Adjust them to find contacts."
              emptyAction={filtered && <Button variant="secondary" onClick={clearFilters}>Clear filters</Button>}
            />
          </Card>
        </div>
      </div>
    </div>
  );
}
