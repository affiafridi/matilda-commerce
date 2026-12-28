import { type Page, expect, test } from '@playwright/test';
import { chooseBrand, readState, stepUpIfAsked } from './support-ui';

/** Finance and Reports screens and the Home period picker (Phase 9 steps 9.10 and 9.11). */

const state = readState();

async function open(page: Page, path: string, heading: string): Promise<void> {
  await page.goto(path);
  await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
}

const FINANCE = [
  ['/finance/transactions', 'Transactions'],
  ['/finance/cash', 'Cash from riders'],
  ['/finance/day-close', 'Day close'],
  ['/finance/exports', 'Exports'],
] as const;

const REPORTS = [
  ['/reports/sales-summary', 'Sales'],
  ['/reports/money-received', 'Money received'],
  ['/reports/outstanding', 'Outstanding'],
  ['/reports/refunds', 'Refunds'],
  ['/reports/tax', 'Tax'],
  ['/reports/cash-days', 'Cash and day close'],
  ['/reports/deliveries', 'Deliveries'],
  ['/reports/riders', 'Riders'],
  ['/reports/orders', 'Orders and slots'],
  ['/reports/production', 'Production'],
  ['/reports/products', 'Products'],
  ['/reports/customers', 'Customers'],
  ['/reports/channels', 'Channels'],
  ['/reports/order-value', 'Order value'],
] as const;

test.describe('Super Admin', () => {
  test.use({ storageState: state.personas.admin.storageState });

  test('asks for a brand on every finance screen', async ({ page }) => {
    for (const [path, heading] of FINANCE) {
      await open(page, path, heading);
      await expect(page.getByText(/choose a brand/i).first()).toBeVisible();
    }
  });

  test('shows every report over all brands before a brand is chosen', async ({ page }) => {
    for (const [path, heading] of REPORTS) {
      await open(page, path, heading);
      await expect(page.getByText(/^All brands\. Figures are added up/)).toBeVisible();
      await expect(page.getByRole('region', { name: 'Open one brand' })).toBeVisible({
        timeout: 15_000,
      });
    }
    await open(page, '/reports/sales-summary', 'Sales');
    await expect(page.getByRole('region', { name: 'All brands together' })).toBeVisible();
    await page
      .getByRole('region', { name: 'Open one brand' })
      .getByRole('button', { name: 'Matilda Flower' })
      .click();
    await expect(page.getByRole('region', { name: 'Totals' }).first()).toBeVisible();
  });

  test('lists Refunds and Documents under Finance', async ({ page }) => {
    await page.goto('/finance/transactions');
    const nav = page.getByRole('navigation').first();
    for (const label of ['Transactions', 'Refunds', 'Documents']) {
      await expect(nav.getByRole('link', { name: label, exact: true })).toBeVisible();
    }
  });

  test('opens every report for a brand without an error', async ({ page }) => {
    await page.goto('/reports/sales-summary');
    await chooseBrand(page, 'Matilda Flower');
    for (const [path, heading] of REPORTS) {
      await open(page, path, heading);
      await expect(page.getByRole('status').filter({ hasText: 'Loading' })).toHaveCount(0, {
        timeout: 15_000,
      });
      await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
      await expect(page.getByRole('combobox', { name: 'Period' })).toBeVisible();
    }
  });

  test('changes the period and compares with the period before', async ({ page }) => {
    await page.goto('/reports/sales-summary');
    await chooseBrand(page, 'Matilda Flower');
    await page.getByRole('combobox', { name: 'Period' }).selectOption('custom');
    await expect(page.getByLabel('From')).toBeVisible();
    await page.getByRole('combobox', { name: 'Period' }).selectOption('month');
    await page.getByLabel('Compare with').selectOption('previous');
    await expect(page.getByRole('region', { name: 'Totals' }).first()).toBeVisible();
    await expect(page.getByRole('region', { name: 'Compared with' })).toBeVisible();
    await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
  });

  test('shows the money record with its totals and filters', async ({ page }) => {
    await page.goto('/finance/transactions');
    await chooseBrand(page, 'Matilda Flower');
    await open(page, '/finance/transactions', 'Transactions');
    await page.getByLabel('Method').selectOption('CASH');
    await expect(page.getByRole('table', { name: 'Transactions' })).toBeVisible();
    await page.getByRole('button', { name: 'Record a correction' }).click();
    const drawer = page.getByRole('dialog');
    await drawer.getByRole('button', { name: 'Record correction' }).click();
    await expect(drawer.getByRole('alert')).toContainText('Enter the amount');
    await drawer.getByRole('button', { name: 'Cancel' }).click();
  });

  test('exports a report and lists the file for download', async ({ page }) => {
    await page.goto('/reports/order-value');
    await chooseBrand(page, 'Matilda Flower');
    await open(page, '/reports/order-value', 'Order value');
    await page.getByRole('button', { name: 'Export' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Prepare the file' }).click();
    await stepUpIfAsked(page);
    await expect(page.getByRole('dialog').getByText(/is (ready|being prepared)/)).toBeVisible();
    await page.getByRole('dialog').getByRole('link', { name: 'Finance, Exports' }).click();
    await expect(page.getByRole('heading', { name: 'Exports', level: 1 })).toBeVisible();
    const row = page.getByRole('row').filter({ hasText: 'Order value' }).first();
    await expect(row.getByRole('link', { name: 'Download' })).toBeVisible({ timeout: 15_000 });
  });

  test('shows the day close of a branch and the cash with riders', async ({ page }) => {
    await page.goto('/finance/day-close');
    await chooseBrand(page, 'Matilda Flower');
    await open(page, '/finance/day-close', 'Day close');
    await expect(page.getByText(/Cash the branch should hold|This day is closed/)).toBeVisible();
    await open(page, '/finance/cash', 'Cash from riders');
    await expect(page.getByRole('button', { name: /With riders/ })).toBeVisible();
    await page.getByRole('button', { name: /All handovers/ }).click();
    await expect(page.getByRole('table', { name: 'Handovers' })).toBeVisible();
  });

  test("sets a branch's rider cash limit, and clears it", async ({ page }) => {
    await page.goto('/finance/cash');
    await chooseBrand(page, 'Matilda Flower');
    await open(page, '/finance/cash', 'Cash from riders');
    const openDrawer = async () => {
      await page.getByRole('button', { name: 'Rider cash limit' }).click();
      const drawer = page.getByRole('dialog', { name: 'Rider cash limit' });
      await expect(drawer.getByLabel(/Limit per rider/)).toBeEnabled();
      return drawer;
    };
    const save = async (drawer: ReturnType<Page['getByRole']>, text: string) => {
      await drawer.getByLabel(/Limit per rider/).fill(text);
      await drawer.getByRole('button', { name: 'Save limit' }).click();
      await stepUpIfAsked(page);
      await expect(drawer).toBeHidden();
    };
    await save(await openDrawer(), '2500');
    const again = await openDrawer();
    await expect(again.getByLabel(/Limit per rider/)).toHaveValue('2500.00');
    await save(again, '');
    await expect((await openDrawer()).getByLabel(/Limit per rider/)).toHaveValue('');
  });

  test('Home shows sales for this week and this month', async ({ page }) => {
    await page.goto('/');
    await chooseBrand(page, 'Matilda Flower');
    const sales = page.getByRole('region', { name: 'Sales' });
    await expect(sales.getByText('Orders', { exact: true })).toBeVisible();
    await sales.getByRole('button', { name: 'This month' }).click();
    await expect(sales.getByRole('button', { name: 'This month' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(sales.getByRole('alert')).toHaveCount(0);
  });
});

test.describe('Catalog Manager', () => {
  test.use({ storageState: state.personas.catalog.storageState });

  test('has no Finance or Reports in the menu, and the server refuses a report', async ({
    page,
  }) => {
    await page.goto('/');
    const nav = page.getByRole('navigation').first();
    await expect(nav.getByRole('link', { name: 'Products' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Finance' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Reports' })).toHaveCount(0);
    await page.goto('/reports/sales-summary');
    // This person works in one brand, so it is already chosen and cannot be changed.
    await expect(page.getByText(/do not have permission to see this report/)).toBeVisible();
  });
});
