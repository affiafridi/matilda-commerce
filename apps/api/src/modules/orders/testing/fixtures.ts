import type { CartLineInput } from '@matilda/validation';

/**
 * Modelled carts used ONLY by tests (as D3-14 and the Phase 4 delivery fixtures did). They are not
 * the owner's real products or prices and are never seeded or shown as data. They prove the engine
 * copes with a simple flower order and a complex cake order at once. Product ids are placeholders
 * that the integration suites replace with the ids of the products they create.
 */
export interface FixtureCart {
  code: string;
  currency: string;
  lines: readonly CartLineInput[];
}

const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const FLOWER_CART: FixtureCart = {
  code: 'fx-flower-bouquet',
  currency: 'AED',
  lines: [{ productId: id(1), quantity: 1, options: [], addOns: [], bundleChoices: [] }],
};

export const CAKE_CART: FixtureCart = {
  code: 'fx-cake-custom',
  currency: 'AED',
  lines: [
    {
      productId: id(2),
      variationId: id(3),
      quantity: 1,
      options: [{ optionId: id(4), valueIds: [id(5)], text: 'Happy birthday' }],
      addOns: [{ addOnId: id(6), quantity: 2 }],
      bundleChoices: [],
    },
  ],
};

export const FIXTURE_CARTS: readonly FixtureCart[] = [FLOWER_CART, CAKE_CART];

/**
 * Modelled Phase 6 requests, also used ONLY by tests: a staff reason, a refund request and a
 * production plan for the custom cake (one task per line that needs preparation, D6-05).
 */
export const FIXTURE_REASON = 'Customer asked to change the delivery day';

export const FIXTURE_REFUND_REQUEST = {
  amountMinor: 5000,
  reason: 'Item arrived damaged',
  idempotencyKey: 'fixture-refund-0123456789',
} as const;

export const CAKE_PRODUCTION_PLAN = {
  orderCart: 'fx-cake-custom',
  tasks: [{ linePosition: 0, status: 'QUEUED', note: 'Message text: Happy birthday' }],
} as const;
