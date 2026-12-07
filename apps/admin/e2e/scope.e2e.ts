import { expect, test } from '@playwright/test';
import { chooseBrand, openStoreSwitcher, readState } from './support-ui';

const state = readState();

test.describe('Super Admin', () => {
  test.use({ storageState: state.personas.admin.storageState });

  test('can switch between all brands and one brand', async ({ page }) => {
    await page.goto('/brands');
    const rows = page.getByRole('table').first().getByRole('row');
    await expect(rows.nth(2)).toBeVisible();
    const all = await rows.count();

    await chooseBrand(page, 'Matilda Flower');
    await expect(rows).toHaveCount(2);

    await chooseBrand(page, 'All brands');
    await expect(rows).toHaveCount(all);
  });
});

test.describe('Branch Manager', () => {
  test.use({ storageState: state.personas.branch.storageState });

  test('is limited to one branch in the interface and in the API', async ({ page }) => {
    await page.goto('/branches');
    const switcher = await openStoreSwitcher(page);
    const brand = switcher.getByRole('radio', { name: 'Matilda Flower' });
    await expect(brand).toBeChecked();
    await expect(brand).toBeDisabled();
    for (const radio of await switcher
      .getByRole('group', { name: 'Branch' })
      .getByRole('radio')
      .all()) {
      await expect(radio).toBeDisabled();
    }
    await expect(switcher.getByRole('radio', { name: 'All brands' })).toHaveCount(0);
    await page.keyboard.press('Escape');

    const table = page.getByRole('table').first();
    await expect(table.getByRole('row')).toHaveCount(2);
    await expect(table).toContainText('Dubai');

    await page.goto('/settings');
    const main = page.getByRole('main');
    await expect(main.getByRole('link', { name: 'Branches' })).toBeVisible();
    for (const hidden of [/roles/i, /audit/i, /brands/i]) {
      await expect(main.getByRole('link', { name: hidden })).toHaveCount(0);
    }

    // The server refuses a brand the person has no grant for, whatever the browser sends.
    const forged = await page.request.get('/api/v1/admin/me/context', {
      headers: { 'X-Admin-Brand': state.otherBrandId },
    });
    expect(forged.status()).toBe(403);
    const own = await page.request.get('/api/v1/admin/me/context', {
      headers: { 'X-Admin-Brand': state.brandId },
    });
    expect(own.status()).toBe(200);
    const roles = await page.request.get('/api/v1/admin/roles');
    expect(roles.status()).toBe(403);
  });
});

test.describe('Catalog Manager', () => {
  test.use({ storageState: state.personas.catalog.storageState });

  test('sees no administration or platform items', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
    await page.goto('/settings');
    const main = page.getByRole('main');
    await expect(main.getByRole('link', { name: 'Your account and security' })).toBeVisible();
    for (const hidden of [/employees/i, /roles/i, /audit/i, /brands/i]) {
      await expect(main.getByRole('link', { name: hidden })).toHaveCount(0);
    }
    const audit = await page.request.get('/api/v1/admin/audit');
    expect(audit.status()).toBe(403);
  });
});
