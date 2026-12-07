import { expect, test, type Page } from '@playwright/test';
import { chooseBrand, readState } from './support-ui';

/**
 * Every screen of the admin: automated WCAG 2.2 A and AA checks on a desktop, and no sideways
 * scrolling of the page on a phone (wide tables scroll inside their own box).
 */
const SCREENS = [
  '/',
  '/orders',
  '/orders/new',
  '/production',
  '/deliveries',
  '/refunds',
  '/documents',
  '/messages',
  '/products',
  '/products/new',
  '/categories',
  '/collections',
  '/tags',
  '/attributes',
  '/media',
  '/stock',
  '/transfers',
  '/reservations',
  '/customers',
  '/promotions',
  '/campaigns',
  '/content/pages',
  '/content/blog-categories',
  '/content/banners',
  '/content/menus',
  '/seo/checks',
  '/seo/redirects',
  '/seo/feeds',
  '/seo/settings',
  '/settings',
  '/brands',
  '/markets',
  '/branches',
  '/payment-settings',
  '/delivery/zones',
  '/delivery/methods',
  '/delivery/slots',
  '/delivery/restrictions',
  '/delivery/calendar',
  '/delivery/assignment',
  '/delivery/setup',
  '/employees',
  '/roles',
  '/audit-log',
  '/tracking',
  '/account/security',
];

test.use({ storageState: readState().personas.admin.storageState });
test.setTimeout(600_000);

async function settled(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.waitForLoadState('networkidle');
}

async function violations(page: Page): Promise<string[]> {
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  return page.evaluate(async () => {
    const axe = (window as unknown as { axe: typeof import('axe-core') }).axe;
    const result = await axe.run(document, {
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'],
    });
    return result.violations.map(
      (v) =>
        `${v.id}: ${v.nodes
          .map((n) => n.target.join(' '))
          .slice(0, 3)
          .join(' | ')}`,
    );
  });
}

test('every screen passes the accessibility checks and fits a phone', async ({ page }) => {
  const shots = process.env.SHOTS;
  const problems: string[] = [];
  await page.setViewportSize({ width: 1366, height: 800 });
  await settled(page, '/products');
  await chooseBrand(page, 'Matilda Flower');
  const name = (path: string) => path.replaceAll('/', '_') || '_';
  for (const path of SCREENS) {
    await page.setViewportSize({ width: 1366, height: 800 });
    await settled(page, path);
    for (const v of await violations(page)) problems.push(`${path} ${v}`);
    if (shots) await page.screenshot({ path: `${shots}/${name(path)}.png` });
    await page.setViewportSize({ width: 375, height: 760 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    if (overflow > 1) problems.push(`${path} phone: page scrolls sideways by ${overflow}px`);
    if (shots) await page.screenshot({ path: `${shots}/${name(path)}-phone.png` });
  }
  expect(problems).toEqual([]);
});

/** Screens behind a record: the product editor with each of its tabs, and the role screens. */
test('detail screens pass the checks and fit a phone', async ({ page }) => {
  const shots = process.env.SHOTS;
  const problems: string[] = [];
  const check = async (label: string) => {
    await page.setViewportSize({ width: 1366, height: 800 });
    await page.waitForLoadState('networkidle');
    for (const v of await violations(page)) problems.push(`${label} ${v}`);
    if (shots) await page.screenshot({ path: `${shots}/${label}.png`, fullPage: true });
    await page.setViewportSize({ width: 375, height: 760 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    if (overflow > 1) problems.push(`${label} phone: page scrolls sideways by ${overflow}px`);
    if (shots) await page.screenshot({ path: `${shots}/${label}-phone.png` });
    await page.setViewportSize({ width: 1366, height: 800 });
  };

  await settled(page, '/products');
  await chooseBrand(page, 'Matilda Flower');
  await settled(page, '/products/new');
  const productName = `Check product ${Date.now()}`;
  await page.getByLabel('Name (English)').fill(productName);
  await page.getByRole('button', { name: 'Create product' }).click();
  await expect(page.getByRole('heading', { name: 'Sizes and prices' })).toBeVisible();
  await check('product-editor');
  // Each side panel keeps one of the detailed forms.
  for (const name of [
    'Edit short description, address and search text',
    'Add or remove photos',
    'Sale dates and price preview',
    'Edit add-ons',
    'Edit customisation options',
    'Edit related products and more',
    'Edit selling rules',
  ]) {
    await page.getByRole('button', { name }).click();
    const panel = page.getByRole('dialog');
    await expect(panel).toBeVisible();
    await page.waitForLoadState('networkidle');
    for (const v of await violations(page)) problems.push(`panel ${name} ${v}`);
    await panel.getByRole('button', { name: 'Close' }).click();
  }

  // Prices are edited on the page: tick a market, enter a price, and it is still there afterwards.
  const save = page.getByRole('button', { name: 'Save', exact: true });
  await page.getByRole('checkbox', { name: /^AE / }).first().check();
  await save.click();
  await expect(page.getByText('Saved.')).toBeVisible();
  const price = page.getByRole('textbox', { name: /^Price Product AE AED/ });
  await price.fill('150.00');
  await save.click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await page.reload();
  await expect(price).toHaveValue('150.00');
  await check('product-price-table');

  await settled(page, '/roles/new');
  await check('role-new');
  await settled(page, '/roles');
  await page.getByRole('link', { name: 'Branch Manager' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /Branch Manager/ })).toBeVisible();
  await check('role-detail');
  expect(problems).toEqual([]);
});

/** A link from Home opens the named view, and order rows stack into labelled lines on a phone. */
test('a Home link opens its order view, and rows stack on a phone', async ({ page }) => {
  const asked: string[] = [];
  await page.route(/\/api\/v1\/admin\/brands\/[^/]+\/overview/, (route) =>
    route.fulfill({
      json: {
        date: '2027-01-15',
        today: { orders: 0, sameDay: 0, sales: [] },
        attention: {
          notStarted: 0,
          awaitingPayment: 1,
          deliveriesWithoutDriver: 0,
          productsWithoutPrice: null,
        },
        slots: [],
        branches: [],
        bestSellers: [],
      },
    }),
  );
  await page.route(/\/api\/v1\/admin\/brands\/[^/]+\/orders\/?\?/, (route) => {
    asked.push(route.request().url());
    return route.fulfill({
      json: {
        total: 1,
        page: 1,
        limit: 25,
        items: [
          {
            id: '00000000-0000-7000-8000-000000000001',
            number: 'CHK-000001',
            marketId: '00000000-0000-7000-8000-000000000002',
            branchId: null,
            source: 'PHONE',
            status: 'PENDING_PAYMENT',
            paymentStatus: 'UNPAID',
            fulfillmentStatus: 'UNASSIGNED',
            contactName: 'A Rather Long Customer Name',
            contactEmail: 'a.rather.long.address@example.test',
            recipientName: 'Friend',
            totalMinor: 12500,
            currency: 'AED',
            deliveryDate: '2027-01-15',
            paymentProvider: null,
            placedAt: '2027-01-15T08:00:00.000Z',
            deliveryArea: 'Jumeirah',
            slotStart: '10:00',
            slotEnd: '14:00',
          },
        ],
      },
    });
  });
  await settled(page, '/products');
  await chooseBrand(page, 'Matilda Flower');
  await settled(page, '/');
  await page.getByRole('link', { name: /waiting for payment/i }).click();
  await expect(page.getByRole('button', { name: 'Unpaid', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('link', { name: 'CHK-000001' })).toBeVisible();
  expect(asked.at(-1)).toContain('status=PENDING_PAYMENT');

  await page.setViewportSize({ width: 375, height: 760 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(1);
  // The last column sits within the width of the phone, not off to the side.
  const total = await page.getByRole('cell', { name: /AED 125.00/ }).boundingBox();
  expect(total && total.x >= 0 && total.x + total.width <= 375).toBe(true);
  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/orders-rows-phone.png`, fullPage: true });
  }
});
