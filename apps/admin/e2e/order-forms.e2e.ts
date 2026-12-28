import { manualOrderSchema, repriceOrderSchema } from '@matilda/validation';
import { type Page, expect, test } from '@playwright/test';
import { chooseBrand, readState } from './support-ui';

/**
 * The manual order form, the repricing drawer and the documents list. The catalog, area, slot and
 * order answers are stubbed in the browser, and what the screens send is checked against the same
 * schemas the API validates with. The server side of these actions is covered by the API's
 * integration tests.
 */

const state = readState();

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const PRODUCT = id(1);
const GROUP = id(2);
const CHOICE = id(3);
const AREA = id(4);
const SLOT = id(5);
const ORDER = id(6);
const DOC = id(7);

const json = (body: unknown) => ({ contentType: 'application/json', body: JSON.stringify(body) });

async function stubCatalogAndDelivery(page: Page): Promise<void> {
  await page.route('**/catalog/products?*', (r) =>
    r.fulfill(
      json({
        items: [
          {
            id: PRODUCT,
            type: 'SIMPLE',
            status: 'DRAFT',
            visibility: 'DRAFT',
            translations: [{ language: 'en', name: 'Rose' }],
          },
        ],
        total: 1,
      }),
    ),
  );
  await page.route(`**/catalog/products/${PRODUCT}/options`, (r) =>
    r.fulfill(
      json({
        groups: [
          {
            id: GROUP,
            key: 'wrap',
            type: 'SELECT',
            required: true,
            translations: [{ language: 'en', label: 'Wrapping' }],
            choices: [
              { id: CHOICE, key: 'kraft', translations: [{ language: 'en', label: 'Kraft' }] },
            ],
          },
        ],
      }),
    ),
  );
  await page.route('**/admin/delivery/areas', (r) =>
    r.fulfill(
      json([
        {
          id: AREA,
          parentId: null,
          level: 'AREA',
          code: 'jumeirah',
          status: 'ACTIVE',
          translations: [{ language: 'en', name: 'Jumeirah' }],
        },
      ]),
    ),
  );
  await page.route('**/delivery/availability-test', (r) =>
    r.fulfill(
      json({
        deliverable: true,
        reason: null,
        dates: [
          {
            date: '2027-01-15',
            slots: [
              { slotId: SLOT, start: '10:00', end: '14:00', currencyCode: 'AED', feeMinor: 2500 },
            ],
          },
        ],
      }),
    ),
  );
}

async function chooseFlower(page: Page): Promise<void> {
  await page.goto('/products');
  await chooseBrand(page, 'Matilda Flower');
}

async function fillItem(scope: ReturnType<Page['getByRole']> | Page): Promise<void> {
  await scope.getByLabel('Product', { exact: true }).selectOption({ label: 'Rose' });
  await scope.getByLabel('Wrapping (required)').selectOption({ label: 'Kraft' });
  await scope.getByLabel('Quantity').fill('2');
}

const orderDetail = {
  id: ORDER,
  number: 'E2E-000001',
  marketId: id(8),
  source: 'PHONE',
  currentRevision: 1,
  status: 'PENDING_PAYMENT',
  paymentStatus: 'UNPAID',
  fulfillmentStatus: 'UNASSIGNED',
  cancelReason: null,
  productionStartedAt: null,
  productionReadyAt: null,
  placedAt: '2027-01-01T08:00:00.000Z',
  confirmedAt: null,
  cancelledAt: null,
  customerId: null,
  contact: { name: 'Buyer', email: 'buyer@example.test', phone: '+971500000000' },
  recipient: { name: 'Friend', phone: '+971500000001' },
  deliveryAddress: { line1: '1 Test Street' },
  delivery: {
    areaId: AREA,
    methodKind: 'DELIVERY',
    date: '2027-01-15',
    start: '10:00',
    end: '14:00',
    branchId: null,
  },
  giftMessage: null,
  anonymousGift: false,
  instructions: null,
  couponCode: null,
  totals: {
    currency: 'AED',
    subtotalMinor: 10000,
    discountMinor: 0,
    deliveryFeeMinor: 2500,
    taxMinor: 0,
    taxInclusive: true,
    totalMinor: 12500,
  },
  lines: [
    {
      position: 1,
      kind: 'PRODUCT',
      name: { en: 'Tulip' },
      sku: null,
      quantity: 1,
      unitMinor: 10000,
      discountMinor: 0,
      totalMinor: 10000,
    },
  ],
  promotions: [],
  payment: null,
  notes: [],
  deliveryAssignments: [],
  history: [],
};

test.describe('Super Admin', () => {
  test.use({ storageState: state.personas.admin.storageState });

  test('takes a manual order and sends what the API expects', async ({ page }) => {
    await stubCatalogAndDelivery(page);
    let sent: unknown;
    await page.route('**/orders/manual', (r) => {
      sent = r.request().postDataJSON();
      return r.fulfill(json({ replayed: false, order: { id: ORDER } }));
    });
    await page.route(`**/api/v1/**/orders/${ORDER}`, (r) => r.fulfill(json(orderDetail)));
    await page.route(`**/orders/${ORDER}/timeline`, (r) => r.fulfill(json({ entries: [] })));

    await chooseFlower(page);
    await page.goto('/orders');
    await page.getByRole('link', { name: 'Create order' }).click();
    await expect(page.getByRole('heading', { name: 'New order', level: 1 })).toBeVisible();

    await page.getByRole('button', { name: 'Create order' }).click();
    await expect(page.getByRole('alert').first()).toContainText('Item 1: choose a product.');

    await fillItem(page);
    for (const [label, value] of [
      ['Customer name', 'Buyer'],
      ['Customer email', 'buyer@example.test'],
      ['Customer phone', '+971500000000'],
      ['Recipient name', 'Friend'],
      ['Recipient phone', '+971500000001'],
      ['Address', '1 Test Street'],
    ] as const) {
      await page.getByLabel(label, { exact: true }).fill(value);
    }
    await page.getByLabel('Delivery area').selectOption({ label: 'Jumeirah' });
    await page.getByRole('button', { name: 'Show delivery times' }).click();
    await page
      .getByRole('group', { name: 'Fri 15 Jan' })
      .getByRole('radio', { name: /10 AM–2 PM/ })
      .check();
    await page.getByLabel('Delivery fee (AED)').fill('10');

    // A price change without a reason is stopped before it is sent.
    await page.getByRole('button', { name: 'Create order' }).click();
    await expect(page.getByRole('alert').first()).toContainText(/reason/i);
    expect(sent).toBeUndefined();

    await page.getByLabel('Reason for the change').fill('Agreed on the phone');
    await page.getByRole('button', { name: 'Create order' }).click();
    await expect(page.getByRole('heading', { name: 'E2E-000001' })).toBeVisible();

    const body = manualOrderSchema.parse(sent);
    expect(body).toMatchObject({
      source: 'PHONE',
      delivery: { date: '2027-01-15', slotId: SLOT },
      overrides: { deliveryFeeMinor: 1000 },
      lines: [
        { productId: PRODUCT, quantity: 2, options: [{ optionId: GROUP, valueIds: [CHOICE] }] },
      ],
    });
  });

  test('replaces the items of an unpaid order', async ({ page }) => {
    await stubCatalogAndDelivery(page);
    let sent: unknown;
    await page.route(`**/api/v1/**/orders/${ORDER}`, (r) => r.fulfill(json(orderDetail)));
    await page.route(`**/orders/${ORDER}/timeline`, (r) => r.fulfill(json({ entries: [] })));
    await page.route(`**/orders/${ORDER}/reprice`, (r) => {
      sent = r.request().postDataJSON();
      return r.fulfill(json({}));
    });

    await chooseFlower(page);
    await page.goto(`/orders/${ORDER}`);
    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('button', { name: 'Change items' }).click();
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByText(/1 × Tulip/)).toBeVisible();
    await fillItem(drawer);
    await drawer.getByLabel('Reason').fill('Customer changed their mind');
    await drawer.getByRole('button', { name: 'Price and save' }).click();
    await expect(drawer).toBeHidden();
    expect(repriceOrderSchema.parse(sent)).toMatchObject({
      reason: 'Customer changed their mind',
      lines: [{ productId: PRODUCT, quantity: 2 }],
    });
  });

  test('lists documents with a print link', async ({ page }) => {
    await page.route('**/api/v1/admin/brands/*/documents/', (r) =>
      r.fulfill(
        json({
          items: [
            {
              id: DOC,
              kind: 'INVOICE',
              number: 'INV-2027-000001',
              orderId: ORDER,
              orderNumber: 'E2E-000001',
              currency: 'AED',
              totalMinor: 12500,
              issuedAt: '2027-01-01T08:00:00.000Z',
            },
          ],
        }),
      ),
    );
    await chooseFlower(page);
    await page.goto('/documents');
    await expect(page.getByRole('table', { name: 'Documents' })).toContainText('INV-2027-000001');
    await expect(page.getByRole('link', { name: 'Print INV-2027-000001' })).toHaveAttribute(
      'href',
      new RegExp(`/documents/${DOC}/print$`),
    );
  });
});
