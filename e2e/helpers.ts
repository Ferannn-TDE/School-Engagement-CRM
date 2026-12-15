import { expect, type Page } from '@playwright/test';

export const FAKE = 'http://127.0.0.1:54329';
export type Role = 'admin' | 'editor' | 'viewer';

/**
 * Sign in through the real login page with a fake account, and fail the test on any
 * request to a real Supabase host (there should never be one).
 */
export async function signIn(page: Page, role: Role = 'admin') {
  await page.route(/supabase\.co/, (route) => {
    throw new Error(`Request to a real Supabase host: ${route.request().url()}`);
  });
  await page.goto('/login');
  await page.getByLabel('Email').fill(`${role}@example.test`);
  await page.getByLabel('Password').fill('fake-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

/** Open a page and wait until its data has loaded (no spinner, no skeleton). */
export async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('[aria-busy="true"], .animate-pulse')).toHaveCount(0, { timeout: 10_000 });
}

/** Every request the fake backend refused since the last reset. */
export async function unhandledRequests(): Promise<{ request: string; why: string }[]> {
  const res = await fetch(`${FAKE}/__fake/unhandled`);
  return res.json();
}

/** Use as test.afterEach in every spec: fails if the fake refused any request so far. */
export async function expectNothingRefused() {
  const refused = await unhandledRequests();
  expect(refused, `The fake backend refused:\n${JSON.stringify(refused, null, 2)}`).toEqual([]);
}
