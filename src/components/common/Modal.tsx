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
  /** The dialog's buttons: below the body, always in view while the body scrolls. */
  footer?: ReactNode;
}

// Design system "Dialog": 440 px for a confirmation, 640 for a form, 960 for a review,
// never over 92% of the screen. Below 640 px wide, every dialog but a confirmation
// fills the screen.
const FILL_PHONE = 'h-dvh max-h-dvh rounded-none sm:h-auto sm:max-h-[90dvh] sm:rounded-card';
const sizeClasses = {
  sm: 'max-w-[min(440px,92vw)] max-h-[90dvh] rounded-card',
  md: `sm:max-w-[min(640px,92vw)] ${FILL_PHONE}`,
  lg: `sm:max-w-[min(640px,92vw)] ${FILL_PHONE}`,
  xl: `sm:max-w-[min(960px,92vw)] ${FILL_PHONE}`,
  /** Most of the screen on desktop, for wide tables. */
  wide: `sm:max-w-[min(92vw,1400px)] ${FILL_PHONE}`,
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
export function Modal({ open, onClose, title, children, size = 'md', describedBy, busy = false, skipDiscardCheck = false, footer }: ModalProps) {
  const [overlay, setOverlay] = useState<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  // The body, when it is taller than its space: a keyboard user must be able to reach
  // it to scroll it (the buttons sit in the footer, outside it).
  const [body, setBody] = useState<HTMLDivElement | null>(null);
  const [bodyScrolls, setBodyScrolls] = useState(false);
  useEffect(() => {
    if (!body) return;
    const measure = () => setBodyScrolls(body.scrollHeight > body.clientHeight + 1);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(body);
    for (const child of body.children) watch.observe(child);
    return () => watch.disconnect();
  }, [body]);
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
      className={`fixed inset-0 z-50 flex items-center justify-center bg-scrim animate-fade-in ${size === 'sm' ? 'p-4' : 'p-0 sm:p-4'}`}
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
        className={`${sizeClasses[size]} w-full bg-white border border-transparent shadow-dialog flex flex-col outline-none animate-slide-up`}
      >
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3 sm:py-4 border-b border-neutral-100">
          <h2 id={titleId} className="min-w-0 break-words text-section text-ink">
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
        <div
          ref={setBody}
          className="px-4 sm:px-6 py-4 overflow-y-auto overscroll-contain flex-1 min-h-0"
          {...(bodyScrolls ? { tabIndex: 0, role: 'region', 'aria-labelledby': titleId } : {})}
        >
          {children}
        </div>
        {footer && (
          <div className="shrink-0 flex flex-wrap justify-end gap-3 px-4 sm:px-6 py-3 border-t border-neutral-100">{footer}</div>
        )}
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
    <Modal
      open
      onClose={onKeep}
      title="Discard changes?"
      size="sm"
      describedBy={messageId}
      skipDiscardCheck
      footer={<>
        <Button variant="ghost" onClick={onKeep} data-autofocus>Keep editing</Button>
        <Button variant="destructive" onClick={onDiscard}>Discard changes</Button>
      </>}
    >
      <p id={messageId} className="text-sm text-neutral-600">
        Your changes in this form haven&rsquo;t been saved. Discarding closes the form and loses them.
      </p>
    </Modal>
  );
}

/**
 * A form's buttons at the foot of its dialog: they stay in view while the form scrolls,
 * and stay inside the <form>, so Enter and the submit button still work.
 */
export function DialogFooter({ children }: { children: ReactNode }) {
  return (
    <div className="sticky -bottom-4 z-10 -mx-4 sm:-mx-6 -mb-4 mt-6 flex flex-wrap justify-end gap-3 border-t border-neutral-100 bg-white px-4 sm:px-6 py-3">
      {children}
    </div>
  );
}
