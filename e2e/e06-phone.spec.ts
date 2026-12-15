import { test, expect, type Page } from '@playwright/test';
import { signIn, open, expectNothingRefused } from './helpers';

// E06: on a phone, Schools and Contacts show each row as a card with its main fields
// and actions in view, so nothing scrolls sideways. Wider screens keep the table.

test.afterEach(expectNothingRefused);

/** Anything on the page wider than the screen: the page itself or a scrolling box. */
async function sidewaysScroll(page: Page) {
  return page.evaluate(() => {
    const out: string[] = [];
    const doc = document.scrollingElement!;
    if (doc.scrollWidth > doc.clientWidth + 1) out.push(`page ${doc.scrollWidth} in ${doc.clientWidth}`);
    for (const el of document.querySelectorAll<HTMLElement>('#main-content *')) {
      const s = getComputedStyle(el);
      if ((s.overflowX === 'auto' || s.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 1) {
        out.push(`${el.getAttribute('aria-label') ?? el.className.slice(0, 40)} ${el.scrollWidth} in ${el.clientWidth}`);
      }
    }
    return out;
  });
}

const PAGES = [
  // Verify is offered on the Unverified tab.
  { path: '/schools?tab=unverified', list: 'Schools', fields: ['County', 'Contacts', 'Activity'], action: /^Verify/ },
  { path: '/contacts', list: 'Contacts', fields: ['Email', 'Phone', 'Role', 'School'], action: /^Actions for/ },
] as const;

for (const width of [375, 320]) {
  for (const p of PAGES) {
    test(`${p.path} @${width}: one card per row, nothing scrolls sideways, actions in view`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await signIn(page);
      await open(page, p.path);
      expect(await sidewaysScroll(page)).toEqual([]);
      await expect(page.getByRole('table')).toHaveCount(0);

      const cards = page.getByRole('list', { name: p.list }).getByRole('listitem');
      expect(await cards.count()).toBeGreaterThan(5);
      const first = cards.first();
      await expect(first.getByRole('heading')).toBeVisible();
      for (const field of p.fields) await expect(first.getByText(field, { exact: true })).toBeVisible();
      await expect(first.getByText(/^(Active|Inactive)$/)).toBeVisible();

      // The row's action is on screen, not off to the right.
      const action = page.getByRole('button', { name: p.action }).first();
      await expect(action).toBeVisible();
      const box = (await action.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    });
  }
}

test('on a phone, Sort by orders the cards and keeps the order in the address', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await signIn(page);
  await open(page, '/schools');
  const names = () => page.getByRole('list', { name: 'Schools' }).getByRole('heading').allTextContents();
  // The cards re-render a moment after the address changes (up to ~0.6 s at 4x CPU
  // slowdown), so wait for the order itself rather than reading once.
  const sortedBy = async (dir: 1 | -1) => {
    await expect(async () => {
      const now = await names();
      expect(now.length).toBeGreaterThan(5);
      expect(now).toEqual([...now].sort((a, b) => dir * a.localeCompare(b)));
    }).toPass({ timeout: 5_000 });
  };
  const sortBy = page.getByRole('combobox', { name: 'Sort by' });
  await sortBy.selectOption({ label: 'School Name: Z to A' });
  await expect(page).toHaveURL(/sort=-name/);
  await sortedBy(-1);
  await sortBy.selectOption({ label: 'School Name: A to Z' });
  await expect(page).toHaveURL(/sort=name/);
  await sortedBy(1);
});

test('a viewer sees cards without edit actions', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await signIn(page, 'viewer');
  await open(page, '/contacts');
  await expect(page.getByRole('list', { name: 'Contacts' }).getByRole('listitem').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^Actions for/ })).toHaveCount(0);
});

test('at 1440 Schools and Contacts are still tables', async ({ page }) => {
  await signIn(page);
  for (const p of PAGES) {
    await open(page, p.path);
    await expect(page.getByRole('table')).toHaveCount(1);
    await expect(page.getByRole('list', { name: p.list })).toHaveCount(0);
  }
});
