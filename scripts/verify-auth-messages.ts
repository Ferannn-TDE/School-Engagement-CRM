/**
 * Sign-in and sign-up never say whether an email has an account.
 *
 * Sign-in: no account, a wrong password, an unconfirmed or a blocked account all give the
 * same message. Sign-up: an email that already has an account gets the same "check your
 * email" screen as a new one. The pages show only these messages, never the server's text.
 *
 * Run:  npm run verify:auth-messages
 */
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { signInErrorMessage, signUpOutcome } from '../src/utils/authMessages.ts';

let passed = 0;
let failed = 0;
const check = (name: string, fn: () => void) => {
  try { fn(); passed++; } catch (e) { failed++; console.error(`FAIL ${name}\n  ${(e as Error).message}`); }
};

const err = (code: string | undefined, message: string, status = 400) => ({ code, message, status });

check('sign-in: every account state gives one message', () => {
  const messages = new Set([
    signInErrorMessage(err('invalid_credentials', 'Invalid login credentials')),
    signInErrorMessage(err('email_not_confirmed', 'Email not confirmed')),
    signInErrorMessage(err('user_not_found', 'User not found', 404)),
    signInErrorMessage(err('user_banned', 'User is banned')),
    signInErrorMessage(err(undefined, 'Invalid login credentials')),
    signInErrorMessage(err(undefined, 'Email not confirmed')),
    signInErrorMessage(err('unexpected_failure', 'Database error querying schema', 500)),
  ]);
  assert.equal(messages.size, 1, [...messages].join(' | '));
  const [message] = messages;
  assert.doesNotMatch(message, /not found|not confirmed|no account|banned|exists|registered/i);
});

check('sign-in: too many tries says so', () => {
  assert.match(signInErrorMessage(err('over_request_rate_limit', 'Request rate limit reached', 429)), /too many/i);
});

check('sign-up: an existing email looks like a new one', () => {
  const sent = signUpOutcome(null);
  assert.deepEqual(sent, { kind: 'sent' });
  for (const e of [
    err('user_already_exists', 'User already registered', 422),
    err('email_exists', 'Email address already exists', 422),
    err(undefined, 'User already registered', 422),
  ]) {
    assert.deepEqual(signUpOutcome(e), sent, e.message);
  }
});

check('sign-up: other refusals never mention an account', () => {
  for (const e of [
    err('weak_password', 'Password should be at least 8 characters', 422),
    err('email_address_invalid', 'Email address "x" is invalid'),
    err('signup_disabled', 'Signups not allowed for this instance', 422),
    err('over_email_send_rate_limit', 'Email rate limit exceeded', 429),
    err('unexpected_failure', 'Database error saving new user', 500),
  ]) {
    const out = signUpOutcome(e);
    assert.equal(out.kind, 'error', e.message);
    if (out.kind === 'error') {
      assert.doesNotMatch(out.message, /exists|registered|already|found/i, e.message);
      assert.notEqual(out.message, e.message, 'the server text is not shown as is');
    }
  }
});

check('the pages never show the server text', () => {
  for (const f of ['src/pages/LoginPage.tsx', 'src/pages/SignUpPage.tsx']) {
    assert.doesNotMatch(readFileSync(f, 'utf8'), /[Ee]rr(or)?\??\.message\b/, `${f} shows an error's .message`);
  }
});

console.log(`verify:auth-messages  ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
