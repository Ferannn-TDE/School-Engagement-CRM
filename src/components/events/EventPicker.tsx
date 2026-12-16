import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { todayDay } from '../../utils/activityDates';
import { eventDateText } from '../../utils/eventTime';
import { Check, ChevronDown, Plus, Search } from 'lucide-react';
import { useAppContext } from '../../context/useAppContext';
import { useRole } from '../../context/useRole';
import { isTestingDate, dayDistance } from '../../utils/events';
import { classNames } from '../../utils/helpers';
import { Modal } from '../common/Modal';
import { EventForm } from './EventForm';
import type { Event } from '../../types';
import { fieldClass } from '../common/Field';
import { ACTIONS } from '../../constants/actions';
import { formatCount } from '../../utils/numbers';

interface EventPickerProps {
  id: string;
  label: string;
  /** Say "(optional)" after the label. */
  optional?: boolean;
  /** The chosen event's id, or '' for none. */
  value: string;
  onChange: (eventId: string, event?: Event) => void;
  /** "yyyy-MM-dd": events nearest this day come first, past or future. Today when blank. */
  near?: string;
  /** Offer "Create new event" (opens the event form and selects the new event). */
  allowCreate?: boolean;
  /** Offer "Other: type an event name": the value becomes NEW_EVENT and the caller
   *  asks for the name (Import makes a minimal event when the batch is saved). */
  allowTypedName?: boolean;
  /** What "nothing chosen" is called: "No event" when linking, "All events" when filtering. */
  noneLabel?: string;
  /** Only events that can be linked to an activity: added in the app or scraped into the
   *  events table (ids "e_…"), testing dates left out. */
  linkableOnly?: boolean;
  /** Shown while nothing has been answered yet, so "No event" is a choice and not a default. */
  placeholder?: string;
}

const MAX_SHOWN = 60;

/** The picker's value for "Other: type an event name". */
export const NEW_EVENT = '__new__';

/**
 * A searchable event picker: the events nearest a date first (past ones included),
 * filtered as you type by name or place, with "No event" at the top and, for editors,
 * "Create new event" at the bottom.
 */
export function EventPicker({ id, label, optional, value, onChange, near, allowCreate, allowTypedName, noneLabel = 'No event', linkableOnly = true, placeholder }: EventPickerProps) {
  const { state } = useAppContext();
  const { canEdit } = useRole();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  const chosen = value && value !== NEW_EVENT ? state.events.find((e) => e.id === value) : undefined;
  const anchor = new Date(`${near || todayDay()}T12:00:00`).getTime();

  const options = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return state.events
      .filter((e) => !linkableOnly || (e.id.startsWith('e_') && !isTestingDate(e)))
      .filter((e) => {
        if (!words.length) return true;
        const text = `${e.name} ${e.location}`.toLowerCase();
        return words.every((w) => text.includes(w));
      })
      .map((e) => ({ e, distance: dayDistance(e, anchor) }))
      .sort((a, b) => a.distance - b.distance || a.e.name.localeCompare(b.e.name))
      .map((x) => x.e);
  }, [state.events, query, anchor, linkableOnly]);

  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    const onDown = (ev: MouseEvent) => { if (!box.current?.contains(ev.target as Node)) setOpen(false); };
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const pick = (eventId: string, event?: Event) => {
    onChange(eventId, event);
    setOpen(false);
    setQuery('');
  };
  const when = (e: Event) => eventDateText(e);
  const itemCls = 'flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-neutral-50 focus-visible:outline-none focus-visible:bg-neutral-100';

  return (
    <div className="w-full" ref={box}>
      <label htmlFor={id} className="block text-label text-neutral-700 mb-1">
        {label}{optional && <span className="font-normal text-supporting"> (optional)</span>}
      </label>
      <div className="relative">
        <button
          ref={trigger}
          id={id}
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className={`${fieldClass(undefined)} flex items-center justify-between gap-2 text-left`}
        >
          <span className={classNames('truncate', !chosen && 'text-neutral-500')}>
            {chosen ? `${chosen.name} (${when(chosen)})` : value === NEW_EVENT ? 'Other: a new event (type its name below)' : value ? 'An event that is no longer listed' : placeholder ?? noneLabel}
          </span>
          <ChevronDown size={16} className="shrink-0 text-neutral-400" />
        </button>
        {open && (
          <div className="absolute z-30 mt-1 w-full rounded-lg border border-neutral-200 bg-white shadow-lg">
            <div className="relative border-b border-neutral-100 p-2">
              <Search size={14} className="absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" />
              <input
                ref={search}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
                placeholder="Search events by name or place"
                aria-label="Search events"
                className="w-full rounded-md border border-neutral-200 pl-7 pr-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-siue-red/30"
              />
            </div>
            <ul role="listbox" aria-label={label} className="max-h-72 overflow-y-auto py-1">
              <li>
                <button type="button" role="option" aria-selected={!value && !placeholder} className={itemCls} onClick={() => pick('')}>
                  <span className="w-4 shrink-0">{!value && !placeholder && <Check size={14} className="text-siue-red" />}</span>
                  <span className="text-neutral-600">{noneLabel}</span>
                </button>
              </li>
              {allowTypedName && canEdit && (
                <li className="border-b border-neutral-100 pb-1 mb-1">
                  <button type="button" role="option" aria-selected={value === NEW_EVENT} className={classNames(itemCls, 'font-medium text-neutral-800')} onClick={() => pick(NEW_EVENT)}>
                    <span className="w-4 shrink-0">{value === NEW_EVENT && <Check size={14} className="text-siue-red" />}</span>
                    Other: type an event name
                  </button>
                </li>
              )}
              {options.slice(0, MAX_SHOWN).map((e) => (
                <li key={e.id}>
                  <button type="button" role="option" aria-selected={e.id === value} className={itemCls} onClick={() => pick(e.id, e)}>
                    <span className="w-4 shrink-0">{e.id === value && <Check size={14} className="text-siue-red" />}</span>
                    <span className="min-w-0 flex-1 truncate text-neutral-800">{e.name}</span>
                    <span className="shrink-0 text-xs text-neutral-500">{when(e)}</span>
                  </button>
                </li>
              ))}
              {options.length === 0 && <li className="px-3 py-2 text-sm text-neutral-500">No events match “{query.trim()}”.</li>}
              {options.length > MAX_SHOWN && (
                <li className="px-3 py-2 text-xs text-neutral-500">Showing the {MAX_SHOWN} nearest of {formatCount(options.length)}. Type to narrow it down.</li>
              )}
              {allowCreate && canEdit && (
                <li className="border-t border-neutral-100 mt-1 pt-1">
                  <button type="button" className={classNames(itemCls, 'text-siue-red font-medium')} onClick={() => { setOpen(false); trigger.current?.focus(); setCreating(true); }}>
                    <Plus size={14} className="shrink-0" /> Create new event
                  </button>
                </li>
              )}
            </ul>
          </div>
        )}
      </div>
      {/* Drawn at the end of the page, so the event form is never inside another form
          (the picker sits in the activity edit form). */}
      {creating && createPortal(
        <Modal open onClose={() => setCreating(false)} title={ACTIONS.createEvent} size="lg">
          <EventForm
            initialDate={near || undefined}
            onClose={() => setCreating(false)}
            onCreated={(e) => pick(e.id, e)}
          />
        </Modal>,
        document.body
      )}
    </div>
  );
}
