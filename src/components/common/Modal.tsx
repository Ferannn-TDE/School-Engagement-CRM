import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Button } from './Button';
import { currentOpener, isTopDialog, popDialog, pushDialog, restoreFocus, trapTab } from './dialogStack';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'wide';
  /** The id of the text that explains the dialog (a confirm's message). */
  describedBy?: string;
  /** A save is running: Escape, the backdrop and the X do nothing until it ends. */
  busy?: boolean;
  /** Close without asking about unsaved changes (the "Discard changes?" dialog itself). */
  skipDiscardCheck?: boolean;
}

const sizeClasses = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
  /** Most of the screen on desktop, for wide tables. */
  wide: 'max-w-[min(92vw,1400px)]',
};

const FIELDS = 'input:not([type="search"]):not([type="file"]):not([type="hidden"]), select, textarea';
const valueOf = (el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement) =>
  el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio') ? String(el.checked) : el.value;

/**
 * A dialog (audit E01). It is drawn over the page at the end of <body>; while open,
 * everything behind it is inert, Tab stays inside, and Escape closes it (the top one
 * only, when one dialog opens another). Focus goes in on open (to a control marked
 * data-autofocus, else the dialog itself, which reads out its title) and back to what
 * opened it on close. The title names the dialog by a unique id.
 *
 * Escape, the backdrop and the X close it; if a field has been changed and not saved,
 * they first ask "Discard changes?". A field counts as changed when its value differs
 * from what it held when first touched, so values filled in after the dialog opened
 * (an edit form loading) don't count. A form's own Cancel button closes as before.
 */
export function Modal({ open, onClose, title, children, size = 'md', describedBy, busy = false, skipDiscardCheck = false }: ModalProps) {
  const [overlay, setOverlay] = useState<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const original = useRef(new Map<Element, string>());
  const [asking, setAsking] = useState(false);

  const dirty = () => {
    for (const [el, before] of original.current) {
      if (el.isConnected && valueOf(el as HTMLInputElement) !== before) return true;
    }
    return false;
  };
  const dismiss = () => {
    if (busy) return;
    if (!skipDiscardCheck && dirty()) setAsking(true);
    else onClose();
  };
  // The keyboard listener below is set up once per opening; it calls the latest dismiss.
  const dismissRef = useRef(dismiss);
  useLayoutEffect(() => {
    dismissRef.current = dismiss;
  });

  useEffect(() => {
    if (!open || !overlay) return;
    const opener = currentOpener();
    const fields = original.current;
    fields.clear();
    pushDialog(overlay);

    const content = contentRef.current;
    const first = content?.querySelector<HTMLElement>('[data-autofocus]');
    if (!content?.contains(document.activeElement)) (first ?? content)?.focus();

    // The value a field had before it was first touched.
    const remember = (e: Event) => {
      const field = (e.target as Element | null)?.closest?.(FIELDS);
      if (field && !fields.has(field)) fields.set(field, valueOf(field as HTMLInputElement));
    };
    overlay.addEventListener('focusin', remember, true);
    overlay.addEventListener('pointerdown', remember, true);

    const onKey = (e: KeyboardEvent) => {
      if (!isTopDialog(overlay)) return;
      if (e.key === 'Tab' && content) trapTab(e, content);
      // A control inside (an open list or menu) that used Escape itself calls preventDefault.
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        dismissRef.current();
      }
    };
    document.addEventListener('keydown', onKey);

    return () => {
      document.removeEventListener('keydown', onKey);
      overlay.removeEventListener('focusin', remember, true);
      overlay.removeEventListener('pointerdown', remember, true);
      popDialog(overlay);
      restoreFocus(opener);
    };
  }, [open, overlay]);

  if (!open) return null;

  return createPortal(
    <div
      ref={setOverlay}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) dismiss();
      }}
    >
      <div
        ref={contentRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={describedBy}
        tabIndex={-1}
        className={`${sizeClasses[size]} w-full bg-white rounded-xl border border-transparent shadow-xl max-h-[90dvh] flex flex-col outline-none animate-slide-up`}
      >
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3 sm:py-4 border-b border-neutral-100">
          <h2 id={titleId} className="min-w-0 break-words text-lg font-semibold text-neutral-800">
            {title}
          </h2>
          <button
            type="button"
            onClick={dismiss}
            className="shrink-0 p-2 -mr-2 rounded-lg hover:bg-neutral-100 transition-colors text-neutral-400 hover:text-neutral-600"
            aria-label="Close dialog"
          >
            <X size={20} />
          </button>
        </div>
        <div className="px-4 sm:px-6 py-4 overflow-y-auto overscroll-contain flex-1 min-h-0">{children}</div>
      </div>
      {asking && (
        <DiscardChanges
          onKeep={() => setAsking(false)}
          onDiscard={() => { setAsking(false); onClose(); }}
        />
      )}
    </div>,
    document.body,
  );
}

function DiscardChanges({ onKeep, onDiscard }: { onKeep: () => void; onDiscard: () => void }) {
  const messageId = useId();
  return (
    <Modal open onClose={onKeep} title="Discard changes?" size="sm" describedBy={messageId} skipDiscardCheck>
      <p id={messageId} className="text-sm text-neutral-600 mb-6">
        Your changes in this form haven&rsquo;t been saved. Discarding closes the form and loses them.
      </p>
      <div className="flex justify-end gap-3">
        <Button variant="ghost" onClick={onKeep} data-autofocus>Keep editing</Button>
        <Button variant="destructive" onClick={onDiscard}>Discard changes</Button>
      </div>
    </Modal>
  );
}
