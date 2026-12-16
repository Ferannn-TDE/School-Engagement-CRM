import { useState, useMemo } from 'react';
import { createSaveGuard } from '../utils/saveGuard';
import { useParams, useNavigate } from 'react-router-dom';
import { Edit, MapPin, Users, Calendar, CalendarX, Archive, School, ArrowLeft, Plus, BookOpen, TrendingUp, ShieldCheck, ShieldOff, Phone, Globe } from 'lucide-react';
import { Header } from '../components/layout/Header';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { IconButton } from '../components/common/IconButton';
import { Badge } from '../components/common/Badge';
import { Modal } from '../components/common/Modal';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { SchoolForm } from '../components/schools/SchoolForm';
import { WebsiteUpdates } from '../components/schools/WebsiteUpdates';
import { SchoolLinks } from '../components/schools/SchoolLinks';
import { websiteInUse } from '../utils/links';
import { ProgramForm } from '../components/programs/ProgramForm';
import { LogContactForm } from '../components/activities/LogContactForm';
import { ActivityDetails } from '../components/activities/ActivityDetails';
import { ContactDetails } from '../components/contacts/ContactDetails';
import { EmptyState } from '../components/common/EmptyState';
import { LoadingSpinner } from '../components/common/LoadingSpinner';
import { Breadcrumb } from '../components/common/Breadcrumb';
import type { BreadcrumbTag } from '../components/common/Breadcrumb';
import { useAppContext } from '../context/useAppContext';
import { ProgramCategoryLabels, ProgramCategory } from '../types';
import { activityTypeLabel } from '../utils/reportLists';
import { visitorsLabel } from '../utils/visitors';
import { hasHappened } from '../utils/activityDates';
import { useToday } from '../hooks/useToday';
import { eventDateText, newestEventFirst } from '../utils/eventTime';
import type { Contact, Program } from '../types';
import { formatSchoolType } from '../utils/helpers';
import { computeEngagementScore } from '../utils/engagementScore';
import { isTestingDate, eventTiming, isAttendance } from '../utils/events';
import { lastUpdatedText, schoolFreshness, verificationText } from '../utils/freshness';
import { contactRoleLabel } from '../utils/contactRoles';
import { countyLabel } from '../utils/counties';
import { formatPhone, websiteHref, websiteLabel } from '../utils/helpers';
import toast from 'react-hot-toast';
import { useRole } from '../context/useRole';
import { RowMenu } from '../components/common/RowActions';
import { useContactActions } from '../components/contacts/useContactActions';
import { SchoolStudentsCard } from '../components/siueStudents/SchoolStudentsCard';
import { ACTIONS } from '../constants/actions';
import { formatDate } from '../utils/dates';
import { formatCount } from '../utils/numbers';

export function SchoolDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const {
    getSchoolById, getContactsBySchool, getActivitiesBySchool, getEventsBySchool,
    archiveSchool, archiveActivity, verifySchool, unverifySchool,
    addProgram, archiveProgram, getProgramsBySchool,
    loading,
  } = useAppContext();
  const { canEdit } = useRole();
  const { menuItems: contactMenuItems, dialogs: contactDialogs } = useContactActions();
  const [showEditModal, setShowEditModal] = useState(false);
  // One program save at a time; the form closes only once it is saved (audit A08).
  const [programGuard] = useState(createSaveGuard);
  const [showArchiveConfirm, setShowArchiveConfirm] = useState(false);
  const [showUnverifyConfirm, setShowUnverifyConfirm] = useState(false);
  const [showAddProgramModal, setShowAddProgramModal] = useState(false);
  const [programToArchive, setProgramToArchive] = useState<Program | null>(null);
  const [activityToArchive, setActivityToArchive] = useState<string | null>(null);
  // The activity open in the details panel, by id, so an edit shows straight away.
  const [openActivityId, setOpenActivityId] = useState<string | null>(null);
  const [showLogContact, setShowLogContact] = useState(false);
  const [openContact, setOpenContact] = useState<Contact | null>(null);

  const decodedId = id ? decodeURIComponent(id) : undefined;
  const school = decodedId ? getSchoolById(decodedId) : undefined;
  const contacts = useMemo(() => (decodedId ? getContactsBySchool(decodedId) : []), [decodedId, getContactsBySchool]);
  const activities = useMemo(() => (decodedId ? getActivitiesBySchool(decodedId) : []), [decodedId, getActivitiesBySchool]);
  const today = useToday();
  // Upcoming (future-dated) activities are listed but not counted.
  const doneActivities = useMemo(() => activities.filter((a) => hasHappened(a, today)), [activities, today]);
  // Imported attendance with no event linked still means the school attended an event.
  const unlinkedAttended = doneActivities.filter((a) => isAttendance(a) && !a.eventId).length;
  const openActivity = openActivityId ? activities.find((a) => a.id === openActivityId) ?? null : null;
  const schoolEvents = useMemo(() => (decodedId ? getEventsBySchool(decodedId) : []), [decodedId, getEventsBySchool]);
  // Testing dates are busy dates, not outreach: they never count as events here (db/007).
  const events = useMemo(() => schoolEvents.filter((e) => !isTestingDate(e)), [schoolEvents]);
  const busyDates = useMemo(() => {
    return schoolEvents
      .filter((e) => isTestingDate(e) && eventTiming(e, today) === 'upcoming')
      .sort((a, b) => newestEventFirst(b, a));
  }, [schoolEvents, today]);
  const programs = useMemo(() => (decodedId ? getProgramsBySchool(decodedId) : []), [decodedId, getProgramsBySchool]);

  const programsByCategory = useMemo(() => {
    const map = new Map<ProgramCategory, Program[]>();
    for (const p of programs) {
      const existing = map.get(p.category) ?? [];
      existing.push(p);
      map.set(p.category, existing);
    }
    return map;
  }, [programs]);

  const engagementResult = useMemo(
    () => computeEngagementScore(contacts, activities, events, programs, today),
    [contacts, activities, events, programs, today]
  );

  if (loading) {
    return <LoadingSpinner />;
  }

  if (!school) {
    return (
      <EmptyState
        icon={<School size={32} />}
        title="School not found"
        description="This school doesn't exist or may have been archived."
        action={
          <Button variant="secondary" onClick={() => navigate('/schools')}>
            <ArrowLeft size={16} />
            Back to Schools
          </Button>
        }
      />
    );
  }

  const schoolTags: BreadcrumbTag[] = [
    { label: formatSchoolType(school.schoolType), variant: 'default', className: 'border border-neutral-200' },
    ...(school.priorityTier === 'high'
      ? [{ label: 'High Priority', variant: 'warning' as const, className: 'border border-amber-200' }]
      : school.priorityTier === 'low'
      ? [{ label: 'Low Priority', variant: 'default' as const, className: 'border border-neutral-200' }]
      : []),
    {
      label: school.isVerified ? 'Verified' : 'Unverified',
      variant: school.isVerified ? 'success' as const : 'warning' as const,
      className: school.isVerified ? 'border border-green-200' : 'border border-amber-200',
    },
    // Freshness (db/011, db/027): "Not updated in over 12 months", "Website link broken", ...
    ...schoolFreshness(school).map((f) => ({
      label: f.label,
      variant: f.variant,
      className: f.variant === 'error' ? 'border border-red-200' : f.variant === 'warning' ? 'border border-amber-200' : 'border border-neutral-300',
    })),
  ];

  return (
    <div>
      <Breadcrumb
        crumbs={[{ label: 'Schools', href: '/schools' }, { label: school.name }]}
        tags={schoolTags}
      />
      <Header
        title={school.name}
        subtitle={school.districtName || countyLabel(school.county, undefined)}
        actions={
          canEdit &&
          <div className="flex gap-2">
            {school.isVerified ? (
              <Button size="sm" variant="secondary" onClick={() => setShowUnverifyConfirm(true)}>
                <ShieldOff size={16} />
                Unverify
              </Button>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => verifySchool(school.id)}>
                <ShieldCheck size={16} />
                Verify
              </Button>
            )}
            <Button size="sm" variant="secondary" onClick={() => setShowEditModal(true)}>
              <Edit size={16} />
              {ACTIONS.edit}
            </Button>
            <Button size="sm" variant="destructive" onClick={() => setShowArchiveConfirm(true)}>
              <Archive size={16} />
              {ACTIONS.archive}
            </Button>
          </div>
        }
      />
      <div className="p-4 sm:p-6 lg:p-8 space-y-6">
        {/* Who verified it, and who last changed it (db/027). */}
        <p className="text-xs text-neutral-500 flex flex-wrap items-center gap-x-3 gap-y-1">
          {verificationText(school.isVerified, school.lastVerifiedAt, school.verifiedBy) && (
            <span>{verificationText(school.isVerified, school.lastVerifiedAt, school.verifiedBy)}</span>
          )}
          <span>{lastUpdatedText(school.lastUpdatedAt, school.updatedBy)}</span>
        </p>
        {/* Info Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <Card>
            <div className="flex items-center gap-2 text-neutral-500 mb-2">
              <MapPin size={16} />
              <span className="text-sm font-medium">Location</span>
            </div>
            <p className="text-sm text-neutral-700">{school.address}</p>
            <p className="text-sm text-neutral-700">
              {school.city}, {school.state} {school.zipCode}
            </p>
            <p className="text-sm text-neutral-500 mt-1">{countyLabel(school.county, undefined)}</p>
            {/* Shown even when the school has no contacts: often the only way in. */}
            {(school.phone || websiteInUse(school).url) && (
              <div className="mt-2 space-y-1">
                {school.phone && (
                  <a
                    href={`tel:${school.phone.replace(/[^\d+]/g, '')}`}
                    className="flex items-center gap-1.5 text-sm text-neutral-700 hover:text-siue-red"
                  >
                    <Phone size={14} className="text-neutral-400 shrink-0" />
                    {formatPhone(school.phone)}
                  </a>
                )}
                {websiteInUse(school).url && (
                  <a
                    href={websiteHref(websiteInUse(school).url!)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1.5 text-sm text-neutral-700 hover:text-siue-red min-w-0"
                  >
                    <Globe size={14} className="text-neutral-400 shrink-0" />
                    <span className="truncate">{websiteLabel(websiteInUse(school).url!)}</span>
                  </a>
                )}
              </div>
            )}
            {(school.enrollment != null || school.gradeRange) && (
              <div className="mt-2 pt-2 border-t border-neutral-50 flex gap-4">
                {school.enrollment != null && (
                  <div>
                    <p className="text-xs text-neutral-500">Enrollment</p>
                    <p className="text-sm font-medium text-neutral-700">
                      {formatCount(school.enrollment)}
                    </p>
                  </div>
                )}
                {school.gradeRange && (
                  <div>
                    <p className="text-xs text-neutral-500">Grades</p>
                    <p className="text-sm font-medium text-neutral-700">{school.gradeRange}</p>
                  </div>
                )}
              </div>
            )}
          </Card>
          <Card>
            <div className="flex items-center gap-2 text-neutral-500 mb-2">
              <Users size={16} />
              <span className="text-sm font-medium">Contacts</span>
            </div>
            <p className="text-2xl font-bold text-neutral-800">{formatCount(contacts.length)}</p>
            <p className="text-sm text-neutral-500">{contacts.filter((c) => c.isActive).length} active</p>
          </Card>
          <Card>
            <div className="flex items-center gap-2 text-neutral-500 mb-2">
              <Calendar size={16} />
              <span className="text-sm font-medium">Events</span>
            </div>
            <p className="text-2xl font-bold text-neutral-800">{events.length + unlinkedAttended}</p>
            {unlinkedAttended > 0 && (
              <p className="text-xs text-neutral-500">
                Includes {unlinkedAttended} attendance {unlinkedAttended === 1 ? 'record' : 'records'} with no event linked
              </p>
            )}
            <p className="text-sm text-neutral-500">
              {formatCount(doneActivities.length)} total activit{doneActivities.length === 1 ? 'y' : 'ies'}
              {activities.length > doneActivities.length && ` · ${activities.length - doneActivities.length} upcoming`}
            </p>
          </Card>
        </div>

        {/* Website and staff-page links: the client's own or the scraper's (db/013) */}
        <SchoolLinks school={school} />

        {/* Locked fields where the website now says something else (db/012) */}
        <WebsiteUpdates school={school} contacts={contacts} />

        {/* SIUE students from this school, by term (db/033; editors and admins only) */}
        <SchoolStudentsCard schoolId={school.id} />

        {/* Upcoming testing dates: busy dates, not outreach */}
        {busyDates.length > 0 && (
          <section className="rounded-xl border border-dashed border-neutral-300 bg-neutral-50 p-6" aria-label="Busy dates">
            <div className="flex items-center gap-2 mb-1">
              <CalendarX size={18} className="text-neutral-500" />
              <h3 className="text-base font-semibold text-neutral-800">Busy dates — avoid scheduling visits</h3>
            </div>
            <p className="text-xs text-neutral-500 mb-3">Upcoming testing dates from the school's calendar (SAT, ACT, PSAT, AP exams).</p>
            <ul className="divide-y divide-neutral-200">
              {busyDates.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-4 py-2 text-sm">
                  <span className="text-neutral-700">{e.name}</span>
                  <span className="text-neutral-500 whitespace-nowrap">{eventDateText(e)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Engagement Overview */}
        <Card>
          <div className="flex items-center gap-3 mb-5">
            <div className="p-2 rounded-lg bg-siue-red/10">
              <TrendingUp size={20} className="text-siue-red" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-neutral-800">Engagement Overview</h3>
              <p className="text-xs text-neutral-500">
                Computed from contacts, activities, events, and programs
              </p>
            </div>
          </div>
          <div className="flex gap-6">
            <div className="text-center shrink-0 w-20">
              <p className="text-3xl font-bold text-neutral-800">{engagementResult.score}</p>
              <p className="text-xs text-neutral-500 mb-2">/ 100</p>
              <Badge
                variant={
                  engagementResult.tier === 'high'
                    ? 'success'
                    : engagementResult.tier === 'medium'
                    ? 'warning'
                    : 'error'
                }
              >
                {engagementResult.tier === 'high'
                  ? 'High'
                  : engagementResult.tier === 'medium'
                  ? 'Medium'
                  : 'Low'}
              </Badge>
            </div>
            <div className="flex-1 border-l border-neutral-100 pl-6">
              <p className="text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-3">
                Recommendations
              </p>
              <ul className="space-y-2">
                {engagementResult.recommendations.map((rec, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-neutral-700">
                    <span className="text-neutral-300 mt-0.5 shrink-0">•</span>
                    <span>{rec}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Card>

        {/* Contacts List */}
        <Card>
          <h3 className="text-base font-semibold text-neutral-800 mb-4">Contact Roster</h3>
          {contacts.length > 0 ? (
            <div className="divide-y divide-neutral-50">
              {contacts.map((contact) => {
                const name = `${contact.firstName} ${contact.lastName}`.trim();
                return (
                  <div key={contact.id} className="flex items-center gap-2 py-1">
                    <button
                      type="button"
                      onClick={() => setOpenContact(contact)}
                      className="flex-1 min-w-0 flex flex-col items-start gap-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3 py-2 px-2 -ml-2 rounded-lg text-left hover:bg-neutral-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-siue-red/30"
                    >
                      <div className="min-w-0 max-w-full">
                        <p className="text-sm font-medium text-neutral-700">
                          {contact.firstName} {contact.lastName}
                        </p>
                        <p className="text-xs text-neutral-500 truncate">
                          {contact.email || (contact.phone ? formatPhone(contact.phone) : 'No email or phone')}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full sm:justify-end sm:shrink-0">
                        <Badge>{contactRoleLabel(contact)}</Badge>
                        <Badge variant={contact.isActive ? 'success' : 'default'}>
                          {contact.isActive ? 'Active' : 'Inactive'}
                        </Badge>
                      </div>
                      {/* The button's name is what it shows, then what it does (audit E03). */}
                      <span className="sr-only">: show phone and email for {name}</span>
                    </button>
                    {/* The same menu as Contacts; viewers don't see it. */}
                    {canEdit && <RowMenu name={name || 'this contact'} items={contactMenuItems(contact)} />}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-neutral-500 py-4 text-center">No contacts for this school.</p>
          )}
        </Card>

        {/* STEM programs the school itself runs (not events) */}
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-siue-red/10">
                <BookOpen size={20} className="text-siue-red" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-neutral-800">STEM programs at this school</h3>
                <p className="text-xs text-neutral-500">
                  Clubs, courses and teams the school runs, like robotics or computer science. Events are listed separately.
                  {' '}{formatCount(programs.length)} recorded.
                </p>
              </div>
            </div>
            {canEdit && (
              <Button size="sm" variant="secondary" onClick={() => setShowAddProgramModal(true)}>
                <Plus size={14} />
                {ACTIONS.addProgram}
              </Button>
            )}
          </div>
          {programs.length > 0 ? (
            <div className="space-y-5">
              {Object.values(ProgramCategory).map((category) => {
                const categoryPrograms = programsByCategory.get(category) ?? [];
                if (categoryPrograms.length === 0) return null;
                return (
                  <div key={category}>
                    <p className="text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-2">
                      {ProgramCategoryLabels[category]}
                    </p>
                    <div className="divide-y divide-neutral-50">
                      {categoryPrograms.map((program) => (
                        <div
                          key={program.id}
                          className="flex items-start justify-between py-2.5"
                        >
                          <div>
                            <p className="text-sm font-medium text-neutral-700">
                              {program.name}
                              {program.category === 'other' && program.categoryOther && (
                                <span className="ml-2 text-xs font-normal text-neutral-500">{program.categoryOther}</span>
                              )}
                            </p>
                            {program.description && (
                              <p className="text-xs text-neutral-500 mt-0.5">{program.description}</p>
                            )}
                          </div>
                          {canEdit && (
                            <IconButton
                              icon={<Archive size={16} />}
                              label={`Archive program: ${program.name}`}
                              tone="danger"
                              className="shrink-0 ml-4"
                              onClick={() => setProgramToArchive(program)}
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-neutral-500 py-4 text-center">
              No STEM programs recorded yet. Use “Add STEM program” for a club, course or team the school runs.
            </p>
          )}
        </Card>

        {/* Activity Timeline */}
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
            <h3 className="text-base font-semibold text-neutral-800">Activity history</h3>
            {canEdit && (
              <Button size="sm" onClick={() => setShowLogContact(true)}>
                <Plus size={14} />
                {ACTIONS.logActivity}
              </Button>
            )}
          </div>
          {activities.length > 0 ? (
            // Each activity: a button for its details and, for editors, its own Archive
            // button beside it, never inside it (audit E03).
            <ul className="space-y-3">
              {activities
                .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
                .map((activity) => {
                  const person = contacts.find((c) => c.id === activity.contactId);
                  const upcoming = !hasHappened(activity, today);
                  const typeLabel = activityTypeLabel(activity.activityType, activity.activityTypeOther);
                  const day = formatDate(activity.date);
                  return (
                  <li key={activity.id} className="flex items-start gap-2 border-b border-neutral-50 last:border-0">
                    <button
                      type="button"
                      onClick={() => setOpenActivityId(activity.id)}
                      className="flex flex-1 min-w-0 items-start gap-3 py-2 px-2 -mx-2 rounded-lg text-left hover:bg-neutral-50"
                    >
                      <span aria-hidden="true" className="w-2 h-2 rounded-full bg-siue-red mt-2 shrink-0" />
                      <span className="block flex-1 min-w-0">
                        <span className="block text-sm font-medium text-neutral-800">
                          {typeLabel}
                          {upcoming && (
                            <Badge variant="info" className="ml-2 align-middle">
                              Upcoming
                            </Badge>
                          )}
                          {person && (
                            <span className="font-normal text-neutral-500">
                              {' '}with {`${person.firstName} ${person.lastName}`.trim()}
                            </span>
                          )}
                        </span>
                        {activity.description && (
                          <span className="block text-sm text-neutral-700 whitespace-pre-wrap">{activity.description}</span>
                        )}
                        {activity.outcome && (
                          <span className="block text-xs text-neutral-500 mt-0.5">{activity.outcome}</span>
                        )}
                        <span className="block text-xs text-neutral-500 mt-1">
                          {day}
                          {activity.attendeeCount != null && (
                            <span className="ml-2 inline-flex items-center gap-1 text-neutral-600">
                              <Users size={12} aria-hidden="true" />
                              {visitorsLabel(activity.attendeeCount)}
                            </span>
                          )}
                        </span>
                      </span>
                    </button>
                    {canEdit && (
                      <IconButton
                        icon={<Archive size={16} />}
                        label={`Archive activity: ${typeLabel} on ${day}`}
                        tone="danger"
                        className="mt-1 shrink-0"
                        onClick={() => setActivityToArchive(activity.id)}
                      />
                    )}
                  </li>
                  );
                })}
            </ul>
          ) : (
            <p className="text-sm text-neutral-500 py-4 text-center">
              No activity logged yet. Use “{ACTIONS.logActivity}” after a call, email or visit.
            </p>
          )}
        </Card>

        {school.notes && (
          <Card>
            <h3 className="text-base font-semibold text-neutral-800 mb-2">Notes</h3>
            <p className="text-sm text-neutral-600 whitespace-pre-wrap">{school.notes}</p>
          </Card>
        )}
      </div>

      <Modal open={showEditModal} onClose={() => setShowEditModal(false)} title={ACTIONS.editSchool} size="lg">
        <SchoolForm school={school} onClose={() => setShowEditModal(false)} />
      </Modal>

      {contactDialogs}
      <Modal open={openContact !== null} onClose={() => setOpenContact(null)} title="Contact" size="sm">
        {openContact && <ContactDetails contact={openContact} schoolName={school.name} />}
      </Modal>

      <Modal
        open={openActivity !== null}
        onClose={() => setOpenActivityId(null)}
        title={canEdit ? 'Activity details' : 'Activity details (read-only)'}
        size="lg"
      >
        {openActivity && (
          <ActivityDetails
            key={openActivity.id}
            activity={openActivity}
            onClose={() => setOpenActivityId(null)}
            onArchive={(id) => { setOpenActivityId(null); setActivityToArchive(id); }}
          />
        )}
      </Modal>
      <Modal open={showLogContact} onClose={() => setShowLogContact(false)} title={`${ACTIONS.logActivity} — ${school.name}`} size="md">
        <LogContactForm schoolId={school.id} onClose={() => setShowLogContact(false)} />
      </Modal>

      <Modal
        open={showAddProgramModal}
        onClose={() => setShowAddProgramModal(false)}
        title={ACTIONS.addProgram}
        size="md"
      >
        <ProgramForm
          onSubmit={(data) => programGuard(() => addProgram({ ...data, schoolId: school.id }), () => {
            toast.success('STEM program added');
            setShowAddProgramModal(false);
          })}
          onCancel={() => setShowAddProgramModal(false)}
        />
      </Modal>

      <ConfirmDialog
        open={programToArchive !== null}
        onClose={() => setProgramToArchive(null)}
        onConfirm={async () => {
          if (!programToArchive) return;
          if (!(await archiveProgram(programToArchive.id))) return false;
          toast.success('STEM program archived');
          setProgramToArchive(null);
        }}
        title={ACTIONS.archiveProgram}
        message={`Archive "${programToArchive?.name}"? It will be hidden from this school. You can restore it from Settings → Archived.`}
        confirmLabel="Archive"
        variant="destructive"
      />

      <ConfirmDialog
        open={activityToArchive !== null}
        onClose={() => setActivityToArchive(null)}
        onConfirm={async () => {
          if (!activityToArchive) return;
          if (!(await archiveActivity(activityToArchive))) return false;
          toast.success('Activity archived');
          setActivityToArchive(null);
        }}
        title={ACTIONS.archiveActivity}
        message="Archive this activity? It will be hidden from the school's history and counts. You can restore it from Settings → Archived."
        confirmLabel="Archive"
        variant="destructive"
      />

      <ConfirmDialog
        open={showUnverifyConfirm}
        onClose={() => setShowUnverifyConfirm(false)}
        onConfirm={() => {
          unverifySchool(school.id);
          setShowUnverifyConfirm(false);
        }}
        title="Unverify school"
        message={`Mark "${school.name}" as unverified? Its details stay as they are; it just goes back to the Unverified list. Your name and the time are recorded.`}
        confirmLabel="Unverify"
      />

      <ConfirmDialog
        open={showArchiveConfirm}
        onClose={() => setShowArchiveConfirm(false)}
        onConfirm={async () => {
          if (!(await archiveSchool(school.id))) return false;
          toast.success('School archived');
          navigate('/schools');
        }}
        title={ACTIONS.archiveSchool}
        message={
          contacts.length > 0
            ? `Archive "${school.name}" and its ${formatCount(contacts.length)} contact${contacts.length !== 1 ? 's' : ''}? They'll be hidden everywhere. Restoring the school from Settings → Archived brings them all back.`
            : `Archive "${school.name}"? It will be hidden everywhere. You can restore it from Settings → Archived.`
        }
        confirmLabel={ACTIONS.archiveSchool}
      />

    </div>
  );
}
