import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { signIn, open, expectNothingRefused } from './helpers';

// E04: every filter, search box, select and file input has a visible or programmatic
// label (a placeholder or the chosen option doesn't count), and file inputs say what
// they accept.

test.afterEach(expectNothingRefused);

/** Every visible form control on the page that has no label of its own. */
async function unlabelled(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input, select, textarea')]
      .filter((el) => el.type !== 'hidden' && el.type !== 'file' && el.getClientRects().length > 0)
      .filter((el) => {
        const byLabel = [...(el.labels ?? [])].some((l) => l.textContent?.trim());
        const byAria = el.getAttribute('aria-label')?.trim();
        const byRef = el.getAttribute('aria-labelledby')?.split(/\s+/).some((id) => document.getElementById(id)?.textContent?.trim());
        return !byLabel && !byAria && !byRef;
      })
      .map((el) => el.outerHTML.slice(0, 120)),
  );
}

const PAGES = ['/schools', '/contacts', '/events', '/generate', '/import', '/import?tab=activities', '/import?tab=students',
  '/reports', '/priorities', '/counties', '/settings/team', '/settings/archived'];

for (const path of PAGES) {
  test(`every control has its own label: ${path}`, async ({ page }) => {
    await signIn(page);
    await open(page, path);
    expect(await unlabelled(page)).toEqual([]);
    const { violations } = await new AxeBuilder({ page }).withRules(['label', 'select-name', 'duplicate-id-aria']).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' , ')}`)).toEqual([]);
  });
}

test('the Create event form labels every field', async ({ page }) => {
  await signIn(page);
  await open(page, '/events');
  await page.getByRole('button', { name: 'Create event' }).first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await unlabelled(page)).toEqual([]);
});

for (const [path, filters, hasSearch] of [
  ['/schools', ['County', 'Type', 'Contacts'], true],
  ['/contacts', ['Role', 'School', 'Status'], true],
  ['/events', ['Source'], false], // Events has no search box
] as const) {
  test(`filters on ${path} keep their name when a choice is made, and show it`, async ({ page }) => {
    await signIn(page);
    await open(page, path);
    for (const name of filters) {
      const select = page.getByRole('combobox', { name, exact: true });
      await expect(select, `a select named "${name}"`).toHaveCount(1);
      const options = await select.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
      await select.selectOption(options[0]);
      await expect(select, 'the name stays the field, not the chosen option').toHaveAccessibleName(name);
      const label = await select.evaluate((el) => (el as HTMLSelectElement).labels?.[0]);
      expect(label, `"${name}" has a <label>`).toBeTruthy();
      await expect(page.locator('label', { hasText: new RegExp(`^${name}$`) })).toBeVisible();
    }
    if (!hasSearch) return;
    const search = page.getByRole('main').getByRole('searchbox', { name: 'Search', exact: true });
    await expect(search).toHaveCount(1);
    expect(await search.evaluate((el) => (el as HTMLInputElement).labels?.length ?? 0), 'search has a <label>').toBeGreaterThan(0);
  });
}

for (const [tab, chooser] of [
  ['', /schools and contacts/i],
  ['', /schools only/i],
  ['?tab=activities', null],
  ['?tab=students', null],
] as const) {
  test(`file input says what it accepts: /import${tab} ${chooser ?? ''}`, async ({ page }) => {
    await signIn(page);
    await open(page, `/import${tab}`);
    if (chooser) {
      await page.getByRole('radio', { name: chooser }).click();
      await expect(page.getByRole('radio', { name: chooser })).toBeChecked();
    }
    const inputs = page.locator('input[type="file"]');
    expect(await inputs.count()).toBeGreaterThan(0);
    const info = await inputs.first().evaluate((el) => {
      const ids = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
      return {
        name: el.getAttribute('aria-label') ?? '',
        description: ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' '),
        accept: el.getAttribute('accept') ?? '',
      };
    });
    expect(info.name, 'the file input has a name').not.toBe('');
    expect(info.description, 'its description lists the file types it accepts').toMatch(/\.xlsx/);
    // The keyboard way in: the file input itself is a Tab stop (unless the form
    // isn't ready for a file yet), and nothing clickable is wrapped around it.
    const input = inputs.first();
    if (!(await input.isDisabled())) await expect(input).toHaveAttribute('tabindex', '0');
    await expect(input).toHaveAccessibleDescription(/\.xlsx/);
    expect(await input.evaluate((el) => !!el.parentElement?.closest('[role="button"], button, a[href], [tabindex="0"]'))).toBe(false);
  });
}

test('from the keyboard the file input shows a ring on its drop area and Enter opens the file picker', async ({ page }) => {
  await signIn(page);
  await open(page, '/import');
  const input = page.locator('input[type="file"]').first();
  await input.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(input).toBeFocused();
  const outline = await page.locator('.drop-zone').first().evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline, 'the drop area has a visible outline').toBe('solid');
  const chooser = page.waitForEvent('filechooser', { timeout: 5_000 });
  await page.keyboard.press('Enter');
  await chooser;
});
