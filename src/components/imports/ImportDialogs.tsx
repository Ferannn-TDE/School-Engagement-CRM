import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Button } from '../common/Button';
import { Input } from '../common/Input';
import { DialogFooter, Modal } from '../common/Modal';
import { Select } from '../common/Select';
import { EventPicker, NEW_EVENT } from '../events/EventPicker';
import { SchoolSearch } from './SchoolSearch';
import { useAppContext } from '../../context/useAppContext';
import { IMPORT_ACTIVITY_TYPES } from '../../constants';
import { activityDateError, EARLIEST_DAY, futureDateNote, latestActivityDay, todayDay } from '../../utils/activityDates';
import { eventDateText } from '../../utils/eventTime';
import { eventSourceLabel, similarEvents } from '../../utils/events';
import { MAX, textProblem } from '../../utils/formRules';
import { importEdit, overwrittenCount, type ImportDetails, type ImportEdit } from '../../utils/importChanges';
import { specifyError } from '../../utils/labels';
import { parseVisitors } from '../../utils/visitors';
import { writeErrorMessage } from '../../utils/writeErrors';
import { changeImportBatch, type ImportBatch, type ImportedActivity } from '../../services/importBatchesService';

/** Events with a name like the one being typed, so the same event isn't made twice. */
export function SimilarEvents({ name, day, onUse }: { name: string; day: string; onUse: (id: string) => void }) {
  const { state } = useAppContext();
  const alike = useMemo(
    () => (name.trim().length >= 3 ? similarEvents(name, state.events.filter((e) => e.id.startsWith('e_')), day) : []),
    [name, day, state.events],
  );
  if (!alike.length) return null;
  return (
    <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-neutral-800">
      <p className="font-medium">Is it one of these? {alike.length === 1 ? 'An event' : 'Events'} with a similar name already {alike.length === 1 ? 'exists' : 'exist'}:</p>
      <ul className="mt-1 space-y-1">
        {alike.map((e) => (
          <li key={e.id} className="flex flex-wrap items-center justify-between gap-2">
            <span>{e.name} <span className="text-neutral-500">· {eventDateText(e)} · {eventSourceLabel(e)}</span></span>
            <button
              type="button"
              className="text-siue-red font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-siue-red rounded"
              onClick={() => onUse(e.id)}
            >
              Use this event
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs text-neutral-600">If none of them is it, carry on: a new event is made when you save.</p>
    </div>
  );
}

const detailsOf = (b: ImportBatch): ImportDetails => ({
  activityDate: b.activityDate, activityType: b.activityType, activityTypeOther: b.activityTypeOther ?? '', description: b.description, eventId: b.eventId ?? '',
});

/** How many activities edited on their own this would overwrite, said before saving. */
function OverwriteNote({ activities, batch, edit }: { activities: ImportedActivity[]; batch: ImportBatch; edit: ImportEdit }) {
  const live = activities.filter((a) => !a.archived).length;
  const n = overwrittenCount(activities, detailsOf(batch), edit);
  if (!Object.keys(edit).length) return null;
  return (
    <p role="status" className={`text-sm ${n ? 'rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-neutral-800' : 'text-neutral-600'}`}>
      This changes {live === 1 ? 'the import’s 1 activity' : `all ${live} activities`}.
      {n > 0 && ` ${n} of them ${n === 1 ? 'was' : 'were'} edited separately and will be overwritten. Undo puts each one back.`}
    </p>
  );
}

/** Edits a whole import: its date, type, description and event, on every activity at once. */
export function EditImportModal({ batch, activities, onClose, onSaved }: { batch: ImportBatch; activities: ImportedActivity[]; onClose: () => void; onSaved: () => void }) {
  const before = detailsOf(batch);
  const [form, setForm] = useState(before);
  const [saving, setSaving] = useState(false);
  const set = (change: Partial<ImportDetails>) => setForm((f) => ({ ...f, ...change }));

  const dateError = activityDateError(form.activityDate);
  const otherError = form.activityType === 'other'
    ? specifyError(form.activityType, form.activityTypeOther) || textProblem(form.activityTypeOther, '"Please specify"', { max: MAX.other }) : '';
  const descriptionError = textProblem(form.description, 'Description', { max: MAX.description });
  const edit = importEdit(before, form);
  const ready = !dateError && !otherError && !descriptionError && Object.keys(edit).length > 0;
  // A type the import already has stays choosable, even if the list here doesn't offer it.
  const types = { ...IMPORT_ACTIVITY_TYPES, ...(before.activityType in IMPORT_ACTIVITY_TYPES ? {} : { [before.activityType]: before.activityType }) };

  const save = async () => {
    setSaving(true);
    try {
      await changeImportBatch(batch, edit);
      toast.success('Import updated');
      onSaved();
      onClose();
    } catch (err) {
      toast.error(writeErrorMessage(err, 'Nothing was changed'), { duration: 6000 });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open busy={saving} onClose={saving ? () => {} : onClose} title="Edit this import" size="lg">
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 items-start">
          <Select id="import-type" label="Activity type" required value={form.activityType} onChange={(e) => set({ activityType: e.target.value })}
            options={Object.entries(types).map(([value, label]) => ({ value, label }))} />
          <Input id="import-date" label="Date" type="date" required min={EARLIEST_DAY} max={latestActivityDay()} value={form.activityDate}
            error={dateError || undefined} helpText={!dateError && form.activityDate > todayDay() ? futureDateNote(form.activityDate) : undefined}
            onChange={(e) => set({ activityDate: e.target.value })} />
        </div>
        {form.activityType === 'other' && (
          <Input id="import-type-other" label="Please specify" required value={form.activityTypeOther} error={otherError || undefined}
            onChange={(e) => set({ activityTypeOther: e.target.value })} />
        )}
        <EventPicker id="import-event" label="Linked event" optional value={form.eventId} near={form.activityDate} linkableOnly onChange={(eventId) => set({ eventId })} />
        <Input id="import-description" label="Description" optional value={form.description} error={descriptionError || undefined}
          onChange={(e) => set({ description: e.target.value })} />
        <OverwriteNote activities={activities} batch={batch} edit={edit} />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={() => void save()} loading={saving} pendingLabel="Saving…" disabled={!ready}>Save changes</Button>
        </DialogFooter>
      </div>
    </Modal>
  );
}

/** Links a whole import to an event, or makes one from it: the import and its activities together. */
export function LinkEventModal({ batch, activities, startNew = false, onClose, onSaved }: {
  batch: ImportBatch; activities?: ImportedActivity[]; startNew?: boolean; onClose: () => void; onSaved: () => void;
}) {
  const { state } = useAppContext();
  const [eventId, setEventId] = useState(startNew ? NEW_EVENT : batch.eventId ?? '');
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const making = eventId === NEW_EVENT;
  const nameError = making ? textProblem(name, 'The event name', { required: true, max: MAX.name }) : '';
  const edit: ImportEdit = making ? { new_event_name: name.trim() } : importEdit(detailsOf(batch), { ...detailsOf(batch), eventId });
  const ready = making ? !nameError : Object.keys(edit).length > 0;

  const save = async () => {
    setSaving(true);
    try {
      await changeImportBatch(batch, edit);
      toast.success(making ? `Made “${name.trim()}” and linked the list to it` : eventId ? 'Linked to the event' : 'Link removed');
      onSaved();
      onClose();
    } catch (err) {
      toast.error(writeErrorMessage(err, 'Nothing was changed'), { duration: 6000 });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open busy={saving} onClose={saving ? () => {} : onClose} title={startNew ? 'Create an event from this list' : 'Which event is this list from?'} size="lg">
      {/* Room for the picker's list to open inside the dialog. */}
      <div className={startNew ? 'space-y-4' : 'space-y-4 min-h-80 flex flex-col'}>
        <p className="text-sm text-neutral-600">{batch.fileName}, dated {eventDateText({ date: batch.activityDate })}. The link is set on the import and all its activities, and can be undone.</p>
        {!startNew && (
          <EventPicker id="link-event" label="Event" value={eventId} near={batch.activityDate} linkableOnly
            allowTypedName={!batch.createdEventId} onChange={setEventId} />
        )}
        {making && (
          <>
            <Input id="link-new-event" label="New event name" required placeholder="e.g. Engineering Day" value={name} error={name ? nameError || undefined : undefined}
              helpText={`Made on ${eventDateText({ date: batch.activityDate })}, the list’s date. Marked “Added from an import”.`} onChange={(e) => setName(e.target.value)} />
            <SimilarEvents name={name} day={batch.activityDate} onUse={setEventId} />
          </>
        )}
        {startNew && !making && <p className="text-sm text-neutral-800">Linking to <strong>{state.events.find((e) => e.id === eventId)?.name}</strong>.</p>}
        {activities && <OverwriteNote activities={activities} batch={batch} edit={edit} />}
        <div className="mt-auto" />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={() => void save()} loading={saving} pendingLabel="Saving…" disabled={!ready}>{making ? 'Create and link' : eventId ? 'Link' : 'Remove the link'}</Button>
        </DialogFooter>
      </div>
    </Modal>
  );
}

/** Changes one row's school and visitor count (or one activity's, for imports saved before rows were kept). */
export function EditRowModal({ title, schoolId, visitors, blankAllowed, onClose, onSave }: {
  title: string; schoolId: string | null; visitors: number | null;
  /** A row may leave visitors blank (it counts as one); an activity's own count may not. */
  blankAllowed: boolean;
  onClose: () => void; onSave: (schoolId: string, visitors: number | null) => Promise<void>;
}) {
  const { state, getSchoolById } = useAppContext();
  const [school, setSchool] = useState(schoolId);
  const [count, setCount] = useState(visitors === null ? '' : String(visitors));
  const [saving, setSaving] = useState(false);
  const parsed = parseVisitors(count);
  const error = parsed.error || (!blankAllowed && parsed.value === null ? 'Enter a whole number from 1' : '');
  const chosen = school ? getSchoolById(school) : undefined;
  const changed = school !== schoolId || parsed.value !== visitors;

  const save = async () => {
    if (!school) return;
    setSaving(true);
    try {
      await onSave(school, parsed.value);
      toast.success('Saved');
      onClose();
    } catch (err) {
      toast.error(writeErrorMessage(err, 'Nothing was changed'), { duration: 6000 });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open busy={saving} onClose={saving ? () => {} : onClose} title={title} size="lg">
      <div className="space-y-4">
        <div>
          <p className="text-sm font-medium text-neutral-700">School</p>
          <p className="text-sm text-neutral-800 mt-1">{chosen ? `${chosen.name} (${[chosen.city, chosen.state].filter(Boolean).join(', ')})` : school ? 'An archived school' : 'Not matched'}</p>
          <SchoolSearch schools={state.schools} preferState={chosen?.state ?? ''} onPick={(s) => setSchool(s.id)} />
        </div>
        <Input id="row-visitors" label="Visitors" inputMode="numeric" value={count} error={error || undefined}
          helpText={blankAllowed ? 'Blank counts as one visitor.' : undefined} onChange={(e) => setCount(e.target.value)} />
        <p className="text-sm text-neutral-600">
          {school !== schoolId ? 'The visitors move to the chosen school’s activity. The old school’s activity is archived if nothing else is left in it.' : 'The school’s activity is updated to match.'}
        </p>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={() => void save()} loading={saving} pendingLabel="Saving…" disabled={!changed || !!error || !chosen}>Save</Button>
        </DialogFooter>
      </div>
    </Modal>
  );
}
