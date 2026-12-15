import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { signIn, open, expectNothingRefused, type Role } from './helpers';

// E03: archive and other small or nested action buttons are at least 24×24 px with
// their own label, and never inside another clickable element.

test.afterEach(expectNothingRefused);

test('School page activity rows: details and archive are separate buttons; archive is 24×24 or more and names its row', async ({ page }) => {
  await signIn(page);
  await open(page, '/schools/FAKE-002');
  const history = page.locator('div').filter({ has: page.getByRole('heading', { name: /activity history/i }) }).filter({ has: page.getByRole('list') }).last();
  const archives = history.getByRole('button', { name: /^Archive activity/ });
  const count = await archives.count();
  expect(count, 'one Archive button per activity').toBeGreaterThan(2);

  const names = await archives.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? e.textContent ?? ''));
  expect(new Set(names).size, `each Archive names its own activity: ${names.join(' / ')}`).toBe(names.length);

  for (let i = 0; i < count; i++) {
    const box = await archives.nth(i).boundingBox();
    expect(box!.width, `${names[i]} width`).toBeGreaterThanOrEqual(24);
    expect(box!.height, `${names[i]} height`).toBeGreaterThanOrEqual(24);
    const nested = await archives.nth(i).evaluate((el) => !!el.parentElement?.closest('button, a[href], [role="button"], [role="link"]'));
    expect(nested, `${names[i]} sits inside another clickable element`).toBe(false);
  }

  // From the keyboard: the row's details button, then its own archive button.
  const details = history.getByRole('listitem').first().getByRole('button').first();
  await details.focus();
  await page.keyboard.press('Tab');
  await expect(archives.first()).toBeFocused();
});

test('column info buttons are 24×24 or more', async ({ page }) => {
  await signIn(page);
  for (const path of ['/schools', '/events', '/counties/IL/Madison', '/priorities']) {
    await open(page, path);
    const tips = page.getByRole('button', { name: /^About / });
    const n = await tips.count();
    expect(n, `${path} has info buttons`).toBeGreaterThan(0);
    for (let i = 0; i < n; i++) {
      const box = await tips.nth(i).boundingBox();
      if (!box) continue;
      expect(Math.min(box.width, box.height), `${path}: ${await tips.nth(i).getAttribute('aria-label')}`).toBeGreaterThanOrEqual(24);
    }
  }
});

const PAGES: [string, Role][] = [
  ['/schools/FAKE-002', 'admin'], ['/schools/FAKE-002', 'viewer'], ['/schools', 'admin'], ['/events', 'admin'],
  ['/counties/IL/Madison', 'admin'], ['/reports', 'admin'], ['/priorities', 'admin'], ['/settings/team', 'admin'],
];
for (const width of [1440, 375]) {
  for (const [path, role] of PAGES) {
    test(`no small, nested or mislabelled controls: ${role} ${path} @${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await signIn(page, role);
      await open(page, path);
      const { violations } = await new AxeBuilder({ page })
        .withRules(['target-size', 'nested-interactive', 'label-content-name-mismatch'])
        .analyze();
      const detail = violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' , ')}`).join('\n');
      expect(violations.map((v) => v.id), detail).toEqual([]);
    });
  }
}

test('column info buttons stay inside their own column', async ({ page }) => {
  await signIn(page);
  for (const width of [1440, 375]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ['/schools', '/events', '/contacts', '/counties/IL/Madison', '/priorities', '/generate']) {
      await open(page, path);
      const spills = await page.evaluate(() => [...document.querySelectorAll('th')].flatMap((th) => {
        const cell = th.getBoundingClientRect();
        return [...th.querySelectorAll('button')]
          .filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && (r.right > cell.right + 0.5 || r.left < cell.left - 0.5); })
          .map((b) => `${b.getAttribute('aria-label') ?? b.textContent} spills out of "${th.textContent}"`);
      }));
      expect(spills, `${path} @${width}`).toEqual([]);
    }
  }
});
