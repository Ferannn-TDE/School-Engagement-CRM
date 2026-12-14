/**
 * The dialogs that are open, bottom to top (audit E01). Only the top one is usable:
 * the app behind it (#root) and every dialog under it are `inert`, so neither the
 * mouse, Tab nor a screen reader can reach them, and only the top one answers Escape.
 * Toasts are drawn outside #root, so a message shown while a dialog is open is still
 * seen and announced.
 */
const stack: HTMLElement[] = [];

function apply() {
  const top = stack[stack.length - 1];
  document.getElementById('root')?.toggleAttribute('inert', stack.length > 0);
  for (const el of stack) el.toggleAttribute('inert', el !== top);
  document.body.style.overflow = stack.length > 0 ? 'hidden' : '';
}

export function pushDialog(el: HTMLElement) {
  stack.push(el);
  apply();
}

export function popDialog(el: HTMLElement) {
  const i = stack.indexOf(el);
  if (i >= 0) stack.splice(i, 1);
  apply();
}

export const isTopDialog = (el: HTMLElement) => stack[stack.length - 1] === el;

const FOCUSABLE = [
  'a[href]', 'button:not([disabled])', 'input:not([disabled]):not([type="hidden"])', 'select:not([disabled])',
  'textarea:not([disabled])', '[tabindex]:not([tabindex="-1"])', '[contenteditable="true"]',
].join(',');

/** The elements Tab can reach inside `container`, in order, leaving out hidden ones. */
export function focusables(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => el.getClientRects().length > 0 && !el.closest('[inert]') && getComputedStyle(el).visibility !== 'hidden',
  );
}

/**
 * Keep Tab and Shift+Tab inside `container`: from the last control Tab goes to the
 * first, and from the first (or the container itself) Shift+Tab goes to the last.
 */
export function trapTab(e: KeyboardEvent, container: HTMLElement) {
  if (e.key !== 'Tab') return;
  const items = focusables(container);
  if (items.length === 0) { e.preventDefault(); container.focus(); return; }
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement as HTMLElement | null;
  const inside = !!active && container.contains(active);
  if (e.shiftKey && (!inside || active === first || active === container)) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && (!inside || active === last)) { e.preventDefault(); first.focus(); }
}

// The last control that had focus. A dialog opened from a menu or a row that redraws
// may open after its button has lost focus; this is what was focused just before.
let lastFocused: HTMLElement | null = null;
if (typeof document !== 'undefined') {
  document.addEventListener('focusin', (e) => {
    if (e.target instanceof HTMLElement && e.target !== document.body) lastFocused = e.target;
  }, true);
}

/** What opened a dialog: the focused control, else the last one focused. */
export function currentOpener(): HTMLElement | null {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body) return active;
  return lastFocused;
}

/** The same control after a redraw replaced it: same id, else same tag and accessible label. */
function replacementFor(el: HTMLElement): HTMLElement | null {
  if (el.id) return document.getElementById(el.id);
  const label = el.getAttribute('aria-label');
  if (!label) return null;
  const matches = document.querySelectorAll<HTMLElement>(`${el.tagName.toLowerCase()}[aria-label="${CSS.escape(label)}"]`);
  return matches.length === 1 ? matches[0] : null;
}

/**
 * Give focus back to what opened a dialog, or to its replacement if the page redrew it.
 * If neither is there (a row that was archived), focus the page's heading so keyboard
 * users keep their place.
 */
export function restoreFocus(opener: HTMLElement | null) {
  // After the dialog has left the page (two dialogs can close together).
  queueMicrotask(() => {
    const target = opener && (opener.isConnected ? opener : replacementFor(opener));
    if (target && target.isConnected && !target.closest('[inert]')) {
      target.focus();
      if (document.activeElement === target) return;
    }
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) return;
    // Still inside another dialog (one opened this one): back into that dialog.
    const top = stack[stack.length - 1];
    const dialog = top?.querySelector<HTMLElement>('[role="dialog"]');
    if (dialog) { dialog.focus(); return; }
    const heading = document.querySelector<HTMLElement>('#main-content h1');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus();
    }
  });
}
