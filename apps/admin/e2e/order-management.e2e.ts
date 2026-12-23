import { expect, test } from '@playwright/test';
import { chooseBrand, readState } from './support-ui';

const state = readState();

async function chooseFlower(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/products');
  await chooseBrand(page, 'Matilda Flower');
}

const SCREENS = [
  ['/production', 'Production', 'Production tasks'],
  ['/deliveries', 'Deliveries', null],
  ['/refunds', 'Refunds', null],
  ['/messages', 'Messages', 'Message wording'],
] as const;

test.describe('Super Admin', () => {
  test.use({ storageState: state.personas.admin.storageState });

  test('shows the order management screens in the menu', async ({ page }) => {
    await page.goto('/orders');
    const nav = page.getByRole('navigation').first();
    // Refunds sits under Finance since Phase 9 (checked in finance-reports.e2e.ts).
    for (const [path, label] of SCREENS) {
      if (path === '/refunds') continue;
      await expect(nav.getByRole('link', { name: label, exact: true })).toBeVisible();
    }
  });

  test('asks for a brand before showing each screen', async ({ page }) => {
    for (const [path, heading] of SCREENS) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
      await expect(page.getByText(/choose a brand/i).first()).toBeVisible();
    }
  });

  test('opens the production board, the message wording and the order filters', async ({
    page,
  }) => {
    await chooseFlower(page);

    await page.goto('/production');
    await expect(page.getByRole('table', { name: 'Production tasks' })).toBeVisible();
    await expect(page.getByLabel('Status')).toBeVisible();

    await page.goto('/messages');
    await expect(page.getByRole('table', { name: 'Order updates' })).toBeVisible();
    await page
      .getByRole('row', { name: /^Order confirmed/ })
      .getByRole('button', { name: 'Edit' })
      .first()
      .click();
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByLabel('Message')).not.toHaveValue('');
    await drawer.getByRole('button', { name: 'Preview' }).click();
    await expect(drawer.getByText('Preview with sample values')).toBeVisible();
    // Only the listed placeholders are accepted.
    await drawer.getByLabel('Message').fill('Hello {{secretField}}');
    await drawer.getByRole('button', { name: 'Preview' }).click();
    await expect(drawer.getByRole('alert').first()).toBeVisible();

    await page.goto('/orders');
    for (const label of [
      'Filter by status',
      'Filter by payment',
      'Filter by delivery status',
      'Filter by taken via',
      'Filter by came from',
    ]) {
      await expect(page.getByLabel(label).first()).toBeVisible();
    }
  });
});

test.describe('Catalog Manager', () => {
  test.use({ storageState: state.personas.catalog.storageState });

  test('does not see the order management screens', async ({ page }) => {
    await page.goto('/');
    const nav = page.getByRole('navigation').first();
    for (const [, label] of SCREENS) {
      await expect(nav.getByRole('link', { name: label, exact: true })).toHaveCount(0);
    }
  });
});
