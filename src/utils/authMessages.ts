// What the sign-in and sign-up pages say when Supabase refuses. Neither page may tell
// someone whether an email has an account, so the server's own text (which does: "Email
// not confirmed", "User already registered") is never shown. verify:auth-messages checks it.

export interface AuthFailure {
  code?: string;
  message?: string;
  status?: number;
}

const RATE_LIMITED = new Set(['over_request_rate_limit', 'over_email_send_rate_limit']);
const ACCOUNT_EXISTS = new Set(['user_already_exists', 'email_exists']);

function rateLimited(e: AuthFailure): boolean {
  return e.status === 429 || RATE_LIMITED.has(e.code ?? '');
}

function offline(e: AuthFailure): boolean {
  return e.status === 0 || /failed to fetch|network/i.test(e.message ?? '');
}

/** One message for every account problem: no account, wrong password, unconfirmed, blocked. */
export function signInErrorMessage(e: AuthFailure): string {
  if (rateLimited(e)) return 'Too many sign-in attempts. Wait a few minutes and try again.';
  if (offline(e)) return 'Couldn’t reach the server. Check your connection and try again.';
  return 'That email and password didn’t work. Check them and try again. A new account must be confirmed from its email first.';
}

export type SignUpOutcome = { kind: 'sent' } | { kind: 'error'; message: string };

/**
 * After signUp: "sent" shows the check-your-email screen. An email that already has an
 * account gets that same screen, so the page can't be used to find out who has one.
 */
export function signUpOutcome(e: AuthFailure | null): SignUpOutcome {
  if (!e) return { kind: 'sent' };
  if (ACCOUNT_EXISTS.has(e.code ?? '') || /already (registered|exists)/i.test(e.message ?? '')) return { kind: 'sent' };
  if (rateLimited(e)) return { kind: 'error', message: 'Too many attempts. Wait a few minutes and try again.' };
  if (offline(e)) return { kind: 'error', message: 'Couldn’t reach the server. Check your connection and try again.' };
  if (e.code === 'weak_password') return { kind: 'error', message: 'Choose a stronger password: at least 8 characters, not a common one.' };
  if (e.code === 'email_address_invalid' || e.code === 'validation_failed') return { kind: 'error', message: 'Enter a valid email address.' };
  if (e.code === 'signup_disabled') return { kind: 'error', message: 'New accounts can’t be created right now. Ask an admin.' };
  return { kind: 'error', message: 'The account couldn’t be created. Try again later, or ask an admin.' };
}
