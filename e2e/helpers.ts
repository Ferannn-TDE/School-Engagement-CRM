import { expect, type Page } from '@playwright/test';

export const FAKE = 'http://127.0.0.1:54400';
export type Role = 'admin' | 'editor' | 'viewer';

/**
 * Sign in through the real login page with a fake account, and fail the test on any
 * request to a real Supabase host (there should never be one).
 */
export async function signIn(page: Page, role: Role = 'admin') {
  // CPU_THROTTLE=4 slows the page's CPU four times, like a slow CI machine.
  const throttle = Number(process.env.CPU_THROTTLE ?? 0);
  if (throttle > 1) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  }
  await page.route(/supabase\.co/, (route) => {
    throw new Error(`Request to a real Supabase host: ${route.request().url()}`);
  });
  await page.goto('/login');
  await page.getByLabel('Email').fill(`${role}@example.test`);
  await page.getByLabel('Password').fill('fake-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

/**
 * Open a page and wait until its data has loaded: the app sets data-loaded="<path>" on
 * #main-content once the shared data and every load the page started are in
 * (src/hooks/useLoadedMark.ts). Waiting for the network to go quiet instead could hang
 * under load even after every response had been sent.
 */
export async function open(page: Page, path: string, { allowBusy = false } = {}) {
  // Track requests still in flight, so a page that never loads says which ones.
  const inFlight = new Map<object, string>();
  const add = (r: import('@playwright/test').Request) => inFlight.set(r, `${r.method()} ${r.url()}`);
  const done = (r: import('@playwright/test').Request) => inFlight.delete(r);
  page.on('request', add);
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  const started = new Date().toISOString();
  try {
    await page.goto(path);
    // Sign-in pages sit outside the app layout and load no data: their form is enough.
    const loaded = () => page.evaluate(() => {
      const main = document.getElementById('main-content');
      if (!main) return document.querySelector('form') !== null;
      return main.getAttribute('data-loaded') === window.location.pathname;
    });
    await expect.poll(loaded, { timeout: 30_000, intervals: [50, 100, 250] }).toBe(true).catch(async () => {
      // What the fake backend received but never answered tells a server bug from a
      // request that never arrived.
      const all = await fetch(`${FAKE}/__fake/trace?all`).then((r) => r.json() as Promise<{ at: string; request: string; answered: boolean }[]>).catch(() => []);
      const waiting = [...inFlight.values()].filter((r) => r.startsWith('GET') && r.includes(FAKE));
      const arrived = waiting.map((r) => {
        const seen = all.filter((t) => t.at >= started && r.endsWith(t.request.replace(/^\S+ /, '')));
        return `${r} -> ${seen.length === 0 ? 'never arrived' : seen.some((t) => !t.answered) ? 'arrived, not answered' : 'arrived and answered'}`;
      });
      const unanswered = arrived.length ? arrived : 'no fake-backend request outstanding';
      throw new Error(`${path} never marked itself loaded; the browser is still waiting on: ${[...inFlight.values()].join(' | ') || '(nothing listed)'}; the fake backend has not answered: ${JSON.stringify(unanswered)}`);
    });
  } finally {
    page.off('request', add);
    page.off('requestfinished', done);
    page.off('requestfailed', done);
  }
  if (!allowBusy) await expect(page.locator('[aria-busy="true"], .animate-pulse')).toHaveCount(0, { timeout: 10_000 });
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

/**
 * The dev-only component gallery (src/dev/ComponentGallery.tsx), once it has drawn: it
 * loads after the page's mark. It shows a pending (busy) button on purpose.
 */
export async function openGallery(page: Page) {
  await open(page, '/dev/components', { allowBusy: true });
  await expect(page.getByRole('heading', { name: 'Empty and error states' })).toBeVisible();
}

/**
 * Hold every write (anything but GET/HEAD) to the fake backend for `ms`, then answer it
 * with an error: long enough to see a form's pending state. Writes never reach the fake
 * backend. Call after the page has loaded (reads made by POST would be held too).
 */
export async function holdWrites(page: Page, ms = 1_500) {
  await page.route(`${FAKE}/rest/v1/**`, async (route) => {
    if (['GET', 'HEAD'].includes(route.request().method())) return route.fallback();
    await new Promise((r) => setTimeout(r, ms));
    await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'Held by a browser check', code: 'XX000' }) });
  });
}
