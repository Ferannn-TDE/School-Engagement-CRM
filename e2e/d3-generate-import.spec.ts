import { test, expect, type Page } from '@playwright/test';
import * as XLSX from 'xlsx';
import { signIn, open, expectNothingRefused } from './helpers';

// Generate lists and Import (design gap D3): the preview fits its card, and the import
// page shows its steps, says nothing is saved before you confirm, and gives the match
// rules before a file is chosen.

test.afterEach(expectNothingRefused);

/** A small Schools + Contacts workbook, made here so no file is checked in. */
function workbook(): Buffer {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([
    { name: 'Test Import Academy', district: 'Example District', county: 'Madison', address: '1 Test Way', city: 'Testville', state: 'IL', zipCode: '62000', schoolType: 'High School' },
  ]), 'Schools');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([
    { firstName: 'Pat', lastName: 'Example', email: 'pat.example@example.test', phone: '', role: 'Teacher', schoolName: 'Test Import Academy', schoolCity: '', schoolState: '' },
  ]), 'Contacts');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

async function chooseWorkbook(page: Page) {
  await page.getByLabel('Schools and contacts file').setInputFiles({
    name: 'schools-and-contacts.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: workbook(),
  });
}

test('the Generate lists preview fits its card at 1440, with no sideways scrolling', async ({ page }) => {
  await signIn(page);
  await open(page, '/generate');
  const table = page.locator('main table').first();
  await expect(table).toBeVisible();
  await expect(page.locator('[aria-label="List preview, scrolls sideways"]')).toHaveCount(0);
  const fits = await table.evaluate((t) => t.scrollWidth <= (t.parentElement as HTMLElement).clientWidth + 1);
  expect(fits).toBe(true);
});

test('the import page shows its steps, and moves to Review once a file is read', async ({ page }) => {
  await signIn(page, 'admin');
  await open(page, '/import');
  const steps = page.getByRole('list', { name: 'Import steps' });
  await expect(steps.getByRole('listitem')).toHaveText([/Choose a file/, /Review and confirm/, /Done/]);
  await expect(steps.locator('[aria-current="step"]')).toHaveText(/Choose a file/);
  await chooseWorkbook(page);
  await expect(steps.locator('[aria-current="step"]')).toHaveText(/Review and confirm/);
});

test('a schools-only file has a Match columns step', async ({ page }) => {
  await signIn(page, 'admin');
  await open(page, '/import?file=schools');
  const steps = page.getByRole('list', { name: 'Import steps' });
  await expect(steps.getByRole('listitem')).toHaveText([/Choose a file/, /Match columns/, /Review and confirm/, /Done/]);
  await expect(steps.locator('[aria-current="step"]')).toHaveText(/Choose a file/);
});

test('the import says nothing is saved before you confirm, and saves nothing while you review', async ({ page }) => {
  await signIn(page, 'admin');
  await open(page, '/import');
  await expect(page.locator('main').getByText('Nothing is saved until you confirm on the review step.')).toBeVisible();
  const writes: string[] = [];
  page.on('request', (r) => { if (r.method() !== 'GET' && r.url().includes('/rest/v1/')) writes.push(`${r.method()} ${r.url()}`); });
  await chooseWorkbook(page);
  await expect(page.getByRole('list', { name: 'Import steps' }).locator('[aria-current="step"]')).toHaveText(/Review and confirm/);
  expect(writes).toEqual([]);
});

test('the match rules are shown before a file is chosen', async ({ page }) => {
  await signIn(page, 'admin');
  await open(page, '/import');
  const rules = page.getByRole('region', { name: 'How rows are matched' });
  await expect(rules).toBeVisible();
  await expect(rules.getByText(/school already on the list is used as it is, never changed/)).toBeVisible();
  await expect(rules.getByText(/same email, or the same name at the same school/)).toBeVisible();
  await expect(rules.getByText(/archived school or contact.*restore it or skip/)).toBeVisible();
});

test.describe('Sort by', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

  test('the preview has a labelled Sort by menu for person, school, role and county', async ({ page }) => {
    await signIn(page);
    await open(page, '/generate');
    const sort = page.getByLabel('Sort by');
    await expect(sort.locator('option')).toHaveText([
      'Person, A to Z', 'Person, Z to A', 'School, A to Z', 'School, Z to A',
      'Role, A to Z', 'Role, Z to A', 'County, A to Z', 'County, Z to A',
    ]);
    const counties = () => page.locator('main table tbody tr td:nth-child(2) > div > :nth-child(2)').allTextContents();
    // The table re-renders after the choice, so wait for the order rather than read once.
    const ordered = async (dir: 1 | -1) => {
      const list = await counties();
      return list.length > 1 && list.every((c, i) => i === 0 || dir * list[i - 1].localeCompare(c) <= 0);
    };
    await sort.selectOption({ label: 'County, Z to A' });
    await expect.poll(() => ordered(-1)).toBe(true);
    await sort.selectOption({ label: 'County, A to Z' });
    await expect.poll(() => ordered(1)).toBe(true);
    // Names in natural order: "Test Person 2" comes before "Test Person 11".
    await sort.selectOption({ label: 'Person, A to Z' });
    const names = page.locator('main table tbody tr td:nth-child(1) > div > :nth-child(1)');
    await expect(names.first()).toHaveText('Test Person 2');
  });

  test('sorting the preview leaves the copied emails unchanged', async ({ page }) => {
    await signIn(page);
    await open(page, '/generate');
    const copy = page.getByRole('button', { name: 'Copy emails' });
    await copy.click();
    const before = await page.evaluate(() => navigator.clipboard.readText());
    expect(before).toContain('@');
    await page.evaluate(() => navigator.clipboard.writeText(''));
    await page.getByLabel('Sort by').selectOption({ label: 'Role, Z to A' });
    await copy.click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(before);
  });
});
