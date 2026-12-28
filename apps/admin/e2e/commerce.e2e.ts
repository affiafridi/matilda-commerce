import { expect, test } from '@playwright/test';
import { chooseBrand, readState, stepUpIfAsked } from './support-ui';

const state = readState();

async function chooseFlower(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/products');
  await chooseBrand(page, 'Matilda Flower');
}

test.describe('Super Admin', () => {
  test.use({ storageState: state.personas.admin.storageState });

  test('asks for a brand before showing orders, promotions and payment settings', async ({
    page,
  }) => {
    for (const [path, heading] of [
      ['/orders', 'Orders'],
      ['/promotions', 'Promotions'],
      ['/payment-settings', 'Payment settings'],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
      await expect(page.getByText(/choose a brand/i).first()).toBeVisible();
    }
  });

  test('lists orders for the brand with filters and no change controls', async ({ page }) => {
    await chooseFlower(page);
    await page.goto('/orders');
    await expect(page.getByRole('heading', { name: 'Orders', level: 1 })).toBeVisible();
    await expect(page.getByLabel('Filter by status')).toBeVisible();
    await expect(page.getByLabel('Filter by payment')).toBeVisible();
    await expect(page.getByRole('table', { name: 'Orders' })).toBeVisible();
    await expect(page.getByRole('button', { name: /cancel|refund|delete/i })).toHaveCount(0);
  });

  test('creates a promotion with a coupon code and finds it again', async ({ page }) => {
    const suffix = state.runId.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const code = `E2E-${suffix}`;
    const name = `E2E promotion ${state.runId}`;

    await chooseFlower(page);
    await page.goto('/promotions');
    await page.getByRole('button', { name: 'Add promotion' }).click();
    const drawer = page.getByRole('dialog');
    await drawer.getByLabel('Name', { exact: true }).fill(name);
    await drawer.getByLabel('Code', { exact: true }).fill(code);
    await drawer.getByLabel('Percentage off').fill('10');
    await drawer.getByRole('button', { name: 'Save promotion' }).click();
    await stepUpIfAsked(page);
    await expect(drawer).toBeHidden();

    await page.getByLabel('Search promotions').fill(code);
    const row = page.getByRole('button', { name: new RegExp(name) });
    await expect(row).toBeVisible();
    // Within this run's row: earlier runs leave their own promotions in the test database.
    await expect(
      page.getByRole('row').filter({ hasText: name }).getByText('10% off'),
    ).toBeVisible();

    await row.click();
    const edit = page.getByRole('dialog');
    await edit.getByLabel('New coupon code').fill(`${code}-A`);
    await edit.getByRole('button', { name: 'Add code' }).click();
    await stepUpIfAsked(page);
    await expect(edit.getByText(`${code}-A`)).toBeVisible();

    // A percentage outside 0 to 100 is refused before it reaches the server.
    await edit.getByLabel('Percentage off').fill('150');
    await edit.getByRole('button', { name: 'Save promotion' }).click();
    await expect(edit.getByRole('alert').first()).toContainText(/between 0 and 100/i);
  });

  test('saves cash on delivery as a new version and shows no secrets', async ({ page }) => {
    const label = `E2E cash ${state.runId}`;
    // "Switch on" for a new method, "Save changes" when it replaces the live one.
    const saveButton = { name: /^(Switch on|Save changes)$/ };

    await chooseFlower(page);
    await page.goto('/payment-settings');
    await page.getByRole('button', { name: 'Set up a payment method' }).click();
    const drawer = page.getByRole('dialog');
    await drawer.getByLabel('Method').selectOption('COD');
    // The form starts from the live settings; an empty name is refused.
    await drawer.getByLabel('Name shown to shoppers').fill('');
    await drawer.getByRole('button', saveButton).click();
    await expect(drawer.getByRole('alert').first()).toContainText(/name/i);

    await drawer.getByLabel('Name shown to shoppers').fill(label);
    await drawer.getByRole('button', saveButton).click();
    await stepUpIfAsked(page);
    await expect(drawer).toBeHidden();

    const table = page.getByRole('table', { name: 'Payment methods' });
    await expect(table.getByText(label)).toBeVisible();
    await expect(table.getByText('Active').first()).toBeVisible();

    // The card form takes a working key in a password field that is never shown again.
    await page.getByRole('button', { name: 'Set up a payment method' }).click();
    const card = page.getByRole('dialog');
    await card.getByLabel('Method').selectOption('CCAVENUE');
    await expect(card.getByLabel('Working key')).toHaveAttribute('type', 'password');
    await card.getByRole('button', { name: 'Cancel' }).click();
  });
});

test.describe('Catalog Manager', () => {
  test.use({ storageState: state.personas.catalog.storageState });

  test('has no orders or payment settings in the menu', async ({ page }) => {
    await page.goto('/');
    const nav = page.getByRole('navigation').first();
    await expect(nav.getByRole('link', { name: 'Orders' })).toHaveCount(0);
    await page.goto('/settings');
    await expect(page.getByRole('link', { name: 'Your account and security' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Payments' })).toHaveCount(0);
  });
});
