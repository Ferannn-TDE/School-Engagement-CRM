import { useState, useMemo } from 'react';
import { type ColumnDef } from '@tanstack/react-table';
import { Plus, Calendar, CalendarDays, CalendarX, List, MapPin, Users, Pencil, Archive, Eye } from 'lucide-react';
import { RowMenu } from '../components/common/RowActions';
import { startOfMonth, endOfMonth, eachDayOfInterval, getDay, addMonths, subMonths } from 'date-fns';
import { useToday } from '../hooks/useToday';
import { eventDateText, newestEventFirst } from '../utils/eventTime';
import { countText } from '../utils/reportLists';
import { Header } from '../components/layout/Header';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { FilterBar } from '../components/common/FilterBar';
import { Badge } from '../components/common/Badge';
import { DataTable } from '../components/common/DataTable';
import { OneLine } from '../components/common/OneLine';
import { Modal } from '../components/common/Modal';
import { EmptyState } from '../components/common/EmptyState';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { EventForm } from '../components/events/EventForm';
import { EventDetails } from '../components/events/EventDetails';
import { useAppContext } from '../context/useAppContext';
import { useUrlState } from '../hooks/useUrlState';
import type { Event } from '../types';
import { classNames } from '../utils/helpers';
import { EVENT_SOURCE_OPTIONS, eventSchoolIds, eventSourceLabel, isTestingDate, eventTiming } from '../utils/events';
import { eventTypeLabel } from '../utils/labels';
import toast from 'react-hot-toast';
import { useRole } from '../context/useRole';
import { COLUMN_HELP } from '../constants/columnHelp';
import { ScrollRegion } from '../components/common/ScrollRegion';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { formatMonth, localDayKey, localMonthKey } from '../utils/dates';
import { ACTIONS } from '../constants/actions';
import { formatCount } from '../utils/numbers';

export function EventsPage() {
  const { state, archiveEvent } = useAppContext();
  const { canEdit } = useRole();
  const today = useToday();
  // Kept in the address so the view survives leaving the tab, a refresh and Back.
  const [viewRaw, setView] = useUrlState('view', 'list');
  const view: 'calendar' | 'list' = viewRaw === 'calendar' ? 'calendar' : 'list';
  const [sourceFilter, setSourceFilter] = useUrlState('source');
  // SAT/ACT/PSAT/AP exam days (db/007) are busy dates, not outreach: hidden unless asked for.
  const [testingRaw, setTestingRaw] = useUrlState('testing');
  const showTesting = testingRaw === '1';
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingEvent, setEditingEvent] = useState<Event | null>(null);
  const [viewingEvent, setViewingEvent] = useState<Event | null>(null);
  const [archivingEvent, setArchivingEvent] = useState<Event | null>(null);
  const [monthRaw, setMonthRaw] = useUrlState('month');
  const calendarMonth = useMemo(() => {
    const parsed = /^\d{4}-\d{2}$/.test(monthRaw) ? new Date(`${monthRaw}-01T12:00:00`) : null;
    return parsed && !Number.isNaN(parsed.getTime()) ? parsed : new Date(`${today}T12:00:00`);
  }, [monthRaw, today]);
  const setCalendarMonth = (d: Date) => setMonthRaw(localMonthKey(d));

  const visibleEvents = useMemo(
    () => (showTesting ? state.events : state.events.filter((e) => !isTestingDate(e))),
    [state.events, showTesting]
  );
  const testingCount = useMemo(() => state.events.filter(isTestingDate).length, [state.events]);
  const outreachCount = state.events.length - testingCount;

  const filteredEvents = useMemo(() => {
    let events = visibleEvents;
    if (sourceFilter) events = events.filter((e) => (e.source ?? 'manual') === sourceFilter);
    return [...events].sort(newestEventFirst);
  }, [visibleEvents, sourceFilter]);


  const columns: ColumnDef<Event, unknown>[] = useMemo(
    () => [
      {
        accessorKey: 'name',
        header: 'Event Name',
        meta: { kind: 'primary' },
        cell: ({ row }) => (
          // Name and place, one line each, cut to fit, so every row is the same height.
          // The name is the row's own button (audit E02): Tab and Enter open the event,
          // as clicking the row does.
          <div className="min-w-0">
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); setViewingEvent(row.original); }}
              className="block max-w-full rounded text-left hover:underline"
            >
              <OneLine className={classNames('font-medium', isTestingDate(row.original) ? 'text-neutral-500' : 'text-neutral-800')}>
                {row.original.name}
              </OneLine>
            </button>
            {row.original.location && (
              <span className="mt-0.5 flex min-w-0 items-center gap-1 text-xs text-neutral-500">
                <MapPin size={12} className="shrink-0" />
                <OneLine>{row.original.location}</OneLine>
              </span>
            )}
          </div>
        ),
      },
      {
        id: 'source',
        accessorFn: (row) => eventSourceLabel(row),
        header: 'Source',
        meta: { kind: 'text', info: COLUMN_HELP.eventSource },
        cell: ({ row }) =>
          isTestingDate(row.original) ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium border border-dashed border-neutral-400 text-neutral-600">
              <CalendarX size={12} />
              Testing date
            </span>
          ) : (
            <OneLine className="text-sm text-neutral-600">{eventSourceLabel(row.original)}</OneLine>
          ),
      },
      {
        id: 'date',
        // No date stays last whichever way the column is sorted.
        accessorFn: (e) => e.date ?? undefined,
        sortUndefined: 'last',
        header: 'Date',
        meta: { kind: 'date', width: '11rem' },
        cell: ({ row }) => {
          const isPast = eventTiming(row.original, today) === 'past';
          return (
            <div className="flex items-center gap-2">
              <span className={classNames('text-sm', isPast || !row.original.date ? 'text-neutral-400' : 'text-neutral-700')}>
                {eventDateText(row.original)}
              </span>
              {isPast && <Badge variant="default">Past</Badge>}
            </div>
          );
        },
      },
      {
        id: 'schools',
        header: 'Schools',
        meta: { kind: 'number', info: COLUMN_HELP.eventSchools },
        cell: ({ row }) => (
          <div className="flex items-center gap-1">
            <Users size={14} className="text-neutral-400" />
            <span>{formatCount(eventSchoolIds(row.original).length)}</span>
          </div>
        ),
      },
      {
        accessorKey: 'attendeeCount',
        header: 'Attendees',
        meta: { kind: 'number', width: '8rem', info: COLUMN_HELP.eventAttendees },
        cell: ({ getValue }) => {
          return countText(getValue() as number | undefined);
        },
      },
      {
        id: 'actions',
        header: 'Actions',
        meta: { kind: 'actions' },
        enableSorting: false,
        // The same Actions menu as Contacts: one fixed-width button, choices in a list.
        cell: ({ row }) => (
          <RowMenu
            name={row.original.name || 'this event'}
            items={[
              { icon: <Pencil size={14} />, label: ACTIONS.edit, onClick: () => setEditingEvent(row.original) },
              { icon: <Eye size={14} />, label: ACTIONS.viewDetails, onClick: () => setViewingEvent(row.original) },
              { icon: <Archive size={14} />, label: ACTIONS.archive, tone: 'danger', onClick: () => setArchivingEvent(row.original) },
            ]}
          />
        ),
      },
    ],
    [today]
  );

  // Calendar view helpers
  const monthStart = startOfMonth(calendarMonth);
  const monthEnd = endOfMonth(calendarMonth);
  const calendarDays = eachDayOfInterval({ start: monthStart, end: monthEnd });
  const startPadding = getDay(monthStart);

  const eventsInMonth = useMemo(
    () =>
      visibleEvents.filter((e) => e.date?.slice(0, 7) === localMonthKey(calendarMonth)),
    [visibleEvents, calendarMonth]
  );


  // Viewers (db/023) get no edit, verify or archive buttons; the database refuses those writes anyway.
  const shownColumns = useMemo(
    () => (canEdit ? columns : columns.filter((c) => c.id !== 'actions')),
    [columns, canEdit]
  );
  // The testing-dates switch and list/calendar choice: beside the title on a wide screen,
  // at the top of the page on a phone, so the sticky header stays short.
  const narrow = useMediaQuery('(max-width: 639px)');
  const viewControls = (
    <>
              <label className="flex items-center gap-2 px-3 py-1.5 pointer-coarse:min-h-11 text-sm text-neutral-600 border border-neutral-200 rounded-lg bg-white cursor-pointer select-none whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={showTesting}
                  onChange={(e) => setTestingRaw(e.target.checked ? '1' : '')}
                  className="accent-siue-red"
                />
                Show testing dates
              </label>
              <div className="flex rounded-lg border border-neutral-200 overflow-hidden">
                <button
                  onClick={() => setView('list')}
                  aria-label="List view"
                  title="List view"
                  aria-pressed={view === 'list'}
                  className={classNames(
                    'px-3 py-1.5 pointer-coarse:min-h-11 text-sm',
                    view === 'list' ? 'bg-siue-red text-white' : 'bg-white text-neutral-600 hover:bg-neutral-50'
                  )}
                >
                  <List size={16} />
                </button>
                <button
                  onClick={() => setView('calendar')}
                  aria-label="Calendar view"
                  title="Calendar view"
                  aria-pressed={view === 'calendar'}
                  className={classNames(
                    'px-3 py-1.5 pointer-coarse:min-h-11 text-sm',
                    view === 'calendar' ? 'bg-siue-red text-white' : 'bg-white text-neutral-600 hover:bg-neutral-50'
                  )}
                >
                  <CalendarDays size={16} />
                </button>
              </div>
    </>
  );

  return (
    <div>
<Header
        title="Events"
        subtitle={
          showTesting
            ? `${outreachCount} events · ${testingCount} testing dates shown`
            : `${outreachCount} events`
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {!narrow && viewControls}
            {canEdit && (
              <Button size="sm" onClick={() => setShowAddModal(true)}>
                <Plus size={16} />
                {ACTIONS.createEvent}
              </Button>
            )}
          </div>
        }
      />
      <div className="p-4 sm:p-6 lg:p-8 space-y-6">
        {narrow && <div className="flex flex-wrap gap-2">{viewControls}</div>}
        {view === 'list' ? (
          <>
            <FilterBar
              filters={[
                { label: 'Source', value: sourceFilter, onChange: setSourceFilter, options: EVENT_SOURCE_OPTIONS, placeholder: 'All sources' },
              ]}
              onClear={() => setSourceFilter('')}
            />
            {state.events.length === 0 ? (
              <EmptyState
                icon={<Calendar size={32} />}
                title="No events yet"
                description="Create your first event to start tracking engagement activities."
                action={canEdit &&
                  <Button onClick={() => setShowAddModal(true)}>
                    <Plus size={16} />
                    {ACTIONS.createEvent}
                  </Button>
                }
              />
            ) : (
              <Card padding={false}>
                <DataTable label="Events"
                  data={filteredEvents}
                  exportCsv={{
                    name: 'events',
                    columns: [
                      { label: 'Event', value: (e) => e.name },
                      { label: 'Type', value: (e) => eventTypeLabel(e) },
                      { label: 'Source', value: (e) => eventSourceLabel(e) },
                      { label: 'Date', value: (e) => e.date?.slice(0, 10) ?? '' },
                      { label: 'Time', value: (e) => (e.hasTime && e.date ? e.date.slice(11, 16) : '') },
                      { label: 'Location', value: (e) => e.location },
                      { label: 'Schools listed', value: (e) => eventSchoolIds(e).length },
                      { label: 'Attendees', value: (e) => e.attendeeCount ?? '' },
                    ],
                  }}
                  columns={shownColumns}
                  urlState
                  resetKey={`${sourceFilter}|${showTesting}`}
                  onRowClick={(event) => setViewingEvent(event)}
                  emptyMessage="No events match your filter."
                  emptyAction={sourceFilter && <Button variant="secondary" onClick={() => setSourceFilter('')}>Clear filters</Button>}
                />
              </Card>
            )}
          </>
        ) : (
          /* Calendar View */
          <Card>
            <div className="flex items-center justify-between mb-6">
              <Button variant="ghost" size="sm" onClick={() => setCalendarMonth(subMonths(calendarMonth, 1))}>
                Previous
              </Button>
              <h3 className="text-lg font-semibold text-neutral-800">
                {formatMonth(localMonthKey(calendarMonth))}
              </h3>
              <Button variant="ghost" size="sm" onClick={() => setCalendarMonth(addMonths(calendarMonth, 1))}>
                Next
              </Button>
            </div>
            {/* Seven columns need about 42rem: narrower screens scroll the calendar, not the page. */}
            <ScrollRegion label="Calendar">
            <div className="grid min-w-[42rem] grid-cols-7 gap-px bg-neutral-100 rounded-lg overflow-hidden">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
                <div key={day} className="bg-neutral-50 p-2 text-center text-xs font-semibold text-neutral-500">
                  {day}
                </div>
              ))}
              {Array.from({ length: startPadding }).map((_, i) => (
                <div key={`pad-${i}`} className="bg-white p-2 min-h-[100px]" />
              ))}
              {calendarDays.map((day) => {
                const dayEvents = eventsInMonth.filter(
                  (e) => e.date?.slice(0, 10) === localDayKey(day)
                );
                const isToday = localDayKey(day) === today;
                return (
                  <div
                    key={day.toISOString()}
                    className={classNames(
                      'p-2 min-h-[100px]',
                      isToday ? 'bg-blue-50 ring-2 ring-inset ring-blue-200' : 'bg-white'
                    )}
                  >
                    <span
                      className={classNames(
                        'text-sm leading-none',
                        isToday ? 'font-bold text-info' : 'text-neutral-500'
                      )}
                    >
                      {day.getDate()}
                    </span>
                    {isToday && (
                      <span className="block text-xs text-info leading-none mt-0.5">Today</span>
                    )}
                    {dayEvents.map((event) => (
                      <div
                        key={event.id}
                        className={classNames(
                          'mt-1 px-1.5 py-0.5 text-xs rounded truncate cursor-pointer',
                          isTestingDate(event)
                            ? 'border border-dashed border-neutral-400 text-neutral-500 bg-neutral-50 hover:bg-neutral-100'
                            : 'bg-siue-red/10 text-siue-red hover:bg-siue-red/20'
                        )}
                        title={isTestingDate(event) ? `Testing date: ${event.name}` : event.name}
                        onClick={() => setViewingEvent(event)}
                      >
                        {event.name}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
            </ScrollRegion>
          </Card>
        )}
      </div>

      <Modal open={showAddModal} onClose={() => setShowAddModal(false)} title={ACTIONS.createEvent} size="lg">
        <EventForm onClose={() => setShowAddModal(false)} />
      </Modal>

      <Modal open={!!viewingEvent} onClose={() => setViewingEvent(null)} title="Event" size="md">
        {viewingEvent && (
          <EventDetails
            event={viewingEvent}
            onEdit={canEdit ? () => {
              setEditingEvent(viewingEvent);
              setViewingEvent(null);
            } : undefined}
          />
        )}
      </Modal>

      <Modal open={!!editingEvent} onClose={() => setEditingEvent(null)} title={ACTIONS.editEvent} size="lg">
        {editingEvent && <EventForm event={editingEvent} onClose={() => setEditingEvent(null)} />}
      </Modal>

      <ConfirmDialog
        open={!!archivingEvent}
        onClose={() => setArchivingEvent(null)}
        onConfirm={async () => {
          if (!archivingEvent) return;
          if (!(await archiveEvent(archivingEvent.id))) return false;
          toast.success('Event archived');
        }}
        title={ACTIONS.archiveEvent}
        message={archivingEvent ? `Archive "${archivingEvent.name}"? It will be hidden everywhere. You can restore it from Settings → Archived.` : ''}
        confirmLabel={ACTIONS.archiveEvent}
      />
    </div>
  );
}
