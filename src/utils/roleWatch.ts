import type { Role } from '../services/rolesService';

// Keeping an open tab's role right (audit C05). An admin can change a role at any time,
// so the role is read again every 15 seconds and whenever the tab regains focus; what
// the role may no longer see then goes from the screen without a reload. The database
// refuses the reads and writes themselves from the moment the role changes.

export const ROLE_CHECK_MS = 15_000;

export interface RoleAnswer {
  role: Role;
  /** False before db/023, when there are no roles yet. */
  enabled: boolean;
}

/**
 * Returns a function that reads the role and passes it on.
 * - Answers can arrive out of order: one older than the last used is dropped, so a slow
 *   "admin" can't undo a newer "viewer".
 * - A read that fails (no connection) keeps the role already known: it says nothing about
 *   the role, and treating it as a demotion would close what the person is working on.
 *   With no role known yet, the account counts as a viewer until a check succeeds.
 */
export function createRoleReader(
  read: () => Promise<Role>,
  rolesMissing: (err: unknown) => boolean,
  use: (answer: RoleAnswer) => void
): () => Promise<void> {
  let sent = 0;
  let used = 0;
  return async () => {
    const mine = ++sent;
    let answer: RoleAnswer;
    try {
      answer = { role: await read(), enabled: true };
    } catch (err) {
      // Before 023 every account can edit, so show the controls as before.
      if (rolesMissing(err)) answer = { role: 'editor', enabled: false };
      else {
        console.error('fetchMyRole failed:', err);
        if (used) return;
        answer = { role: 'viewer', enabled: true };
      }
    }
    if (mine < used) return;
    used = mine;
    use(answer);
  };
}

/** Calls `check` every 15 seconds and when the tab regains focus. Returns a stop function. */
export function startRoleChecks(
  check: () => void,
  win: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> = window,
  doc: Pick<Document, 'visibilityState'> & Pick<EventTarget, 'addEventListener' | 'removeEventListener'> = document
): () => void {
  const onFocus = () => check();
  // Switching back to the tab doesn't always send focus; this does.
  const onShown = () => { if (doc.visibilityState === 'visible') check(); };
  const timer = setInterval(check, ROLE_CHECK_MS);
  win.addEventListener('focus', onFocus);
  doc.addEventListener('visibilitychange', onShown);
  return () => {
    clearInterval(timer);
    win.removeEventListener('focus', onFocus);
    doc.removeEventListener('visibilitychange', onShown);
  };
}
