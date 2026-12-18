import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import { PrismaPg } from '@prisma/adapter-pg';
import type { Pool } from 'pg';
import request from 'supertest';
import { AppModule } from '../../app.module';
import { configureApp } from '../../app.setup';
import { seed } from '../../cli/seed';
import { loadEnv } from '../../config/env';
import { withScope } from '../../database/scope';
import { PrismaClient } from '../../generated/prisma/client';
import { createPool, resetAuditLog, testAppUrl, testOwnerUrl } from '../../test-support/test-db';
import { type CartIdentity, CartService } from '../carts/carts.service';
import { ReservationsService } from '../inventory/reservations.service';
import { TenantResolver, type ResolvedTenant } from '../tenancy/tenant-resolver.service';
import type { AdminActor } from '../admin/admin-common';
import {
  PaymentConfigsService,
  createPaymentConfigBody,
} from '../payments/payment-configs.service';
import { OrdersService, orderListQuery } from '../orders/orders.service';
import { OnlinePaymentsService } from '../payments/online-payments.service';
import { PaymentSweepsService } from '../payments/payment-sweeps.service';
import { type PaymentProviderPort, PaymentProviders } from '../payments/payment-provider';
import { PaymentsService } from '../payments/payments.service';
import {
  amendOrderSchema,
  cancelOrderSchema,
  manualOrderSchema,
  repriceOrderSchema,
} from '@matilda/validation';
import { OrderManagementService } from '../orders/order-management.service';
import { CheckoutService } from './checkout.service';
import { ManualOrdersService } from './manual-orders.service';
import { OrderRepricingService } from './order-repricing.service';

/**
 * Checkout start, order placement and payments (Phase 5 steps 5.7 to 5.12) against a real database: the cart is priced, the delivery slot
 * is validated by the availability service, and stock and the slot are held at the slot's branch.
 * Time is fixed: Tuesday 2031-12-02 10:00 in Dubai (far ahead, so database clocks never overtake it).
 */

const platform = { brandIds: [], platform: true } as const;
const NOW = new Date('2031-12-02T06:00:00Z');
const WED = '2031-12-03';
const at = (hhmm: string) => new Date(`1970-01-01T${hhmm}:00Z`);

describe('checkout start (database)', () => {
  let app: INestApplication;
  let owner: Pool;
  let db: PrismaClient;
  let carts: CartService;
  let checkout: CheckoutService;
  let reservations: ReservationsService;
  let paymentConfigs: PaymentConfigsService;
  let payments: PaymentsService;
  let onlinePayments: OnlinePaymentsService;
  let sweeps: PaymentSweepsService;
  let providers: PaymentProviders;
  let ordersService: OrdersService;
  let manual: ManualOrdersService;
  let management: OrderManagementService;
  let repricing: OrderRepricingService;
  let brandId = '';
  let marketId = '';
  let zoneId = '';
  let methodNext = '';
  let chargeNext = '';
  let kitchen = '';
  let product = '';
  let areaOk = '';
  let areaOut = '';
  let slotRoomy = '';
  let slotTight = '';
  let tenant: ResolvedTenant;

  const scoped = <T>(fn: (tx: Parameters<Parameters<typeof withScope>[2]>[0]) => Promise<T>) =>
    withScope(db, platform, fn);

  const body = (over: Record<string, unknown> = {}) => ({
    contact: { name: 'Sara Test', email: 'sara@example.test', phone: '+971500000000' },
    recipient: { name: 'Lina Test', phone: '+971500000001' },
    address: { areaId: areaOk, line1: 'Villa 1, Test Street' },
    delivery: { date: WED, slotId: slotRoomy },
    anonymousGift: false,
    ...over,
  });
  /** A guest with a cart holding `quantity` of the product. */
  const guestWith = async (quantity = 1): Promise<CartIdentity> => {
    const added = await carts.addLine(
      tenant,
      {},
      { productId: product, quantity, options: [], addOns: [], bundleChoices: [] },
    );
    return { guestToken: added.guestToken as string };
  };
  const code = (p: Promise<unknown>) =>
    p.then(
      () => 'OK',
      (e: { code?: string }) => e.code ?? 'ERROR',
    );
  const stockRow = () =>
    scoped((tx) =>
      tx.stockLevel.findFirstOrThrow({ where: { branchId: kitchen, productId: product } }),
    );
  const booked = async (slotId: string) =>
    (
      await scoped((tx) =>
        tx.slotDay.findFirst({ where: { slotId, deliveryDate: new Date(`${WED}T00:00:00Z`) } }),
      )
    )?.booked ?? 0;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.LOG_LEVEL = 'silent';
    process.env.DATABASE_URL = testAppUrl();
    owner = createPool(testOwnerUrl());
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: testOwnerUrl() }) });
    await seed(db, 'reference');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerStorage)
      .useValue({
        increment: () =>
          Promise.resolve({
            totalHits: 1,
            timeToExpire: 0,
            isBlocked: false,
            timeToBlockExpire: 0,
          }),
      })
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app, loadEnv());
    await app.init();
    carts = app.get(CartService);
    checkout = app.get(CheckoutService);
    reservations = app.get(ReservationsService);
    paymentConfigs = app.get(PaymentConfigsService);
    payments = app.get(PaymentsService);
    onlinePayments = app.get(OnlinePaymentsService);
    sweeps = app.get(PaymentSweepsService);
    providers = app.get(PaymentProviders);
    ordersService = app.get(OrdersService);
    manual = app.get(ManualOrdersService);
    management = app.get(OrderManagementService);
    repricing = app.get(OrderRepricingService);
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
    await owner.end();
  });

  beforeEach(async () => {
    await owner.query(
      'TRUNCATE staff_user, brand, branch, role, auth_attempt, delivery_area CASCADE',
    );
    await resetAuditLog(owner);
    await seed(db, 'reference');
    const ae = await db.country.findUniqueOrThrow({ where: { iso2: 'AE' } });
    const emirate = await db.deliveryArea.findFirstOrThrow({
      where: { countryId: ae.id, level: 'EMIRATE' },
      orderBy: { code: 'asc' },
    });
    const city = await db.deliveryArea.create({
      data: { countryId: ae.id, level: 'CITY', code: 'c-city', parentId: emirate.id },
    });
    areaOk = (
      await db.deliveryArea.create({
        data: { countryId: ae.id, level: 'AREA', code: 'c-ok', parentId: city.id },
      })
    ).id;
    // An area under another city that no zone covers.
    const lonely = await db.deliveryArea.create({
      data: { countryId: ae.id, level: 'CITY', code: 'c-lonely', parentId: emirate.id },
    });
    areaOut = (
      await db.deliveryArea.create({
        data: { countryId: ae.id, level: 'AREA', code: 'c-out', parentId: lonely.id },
      })
    ).id;
    await scoped(async (tx) => {
      brandId = (await tx.brand.create({ data: { slug: 'checkout', name: 'Checkout' } })).id;
      const market = await tx.market.create({
        data: { brandId, countryId: ae.id, code: 'ae', timezone: 'Asia/Dubai', status: 'ACTIVE' },
      });
      marketId = market.id;
      await tx.marketCurrency.create({ data: { marketId, currencyCode: 'AED', isDefault: true } });
      await tx.brandDomain.create({
        data: { brandId, hostname: 'checkout.test', marketId, isPrimary: true },
      });
      kitchen = (
        await tx.branch.create({
          data: {
            code: 'kitchen',
            name: 'kitchen',
            countryId: ae.id,
            timezone: 'Asia/Dubai',
            markets: { create: [{ marketId }] },
          },
        })
      ).id;
      // The zone is linked to the CITY: an area below it is covered through its parent.
      zoneId = (await tx.deliveryZone.create({ data: { brandId, marketId, code: 'zone' } })).id;
      await tx.deliveryZoneArea.create({ data: { zoneId, brandId, marketId, areaId: city.id } });
      await tx.branchZone.create({ data: { brandId, branchId: kitchen, zoneId } });
      const next = await tx.deliveryMethod.create({
        data: { brandId, marketId, kind: 'NEXT_DAY', code: 'next-day' },
      });
      methodNext = next.id;
      chargeNext = (
        await tx.zoneCharge.create({
          data: {
            brandId,
            marketId,
            zoneId,
            methodId: next.id,
            currencyCode: 'AED',
            feeMinor: 1500,
          },
        })
      ).id;
      for (let weekday = 0; weekday < 7; weekday++) {
        await tx.branchHours.create({
          data: {
            brandId,
            branchId: kitchen,
            weekday,
            startTime: at('08:00'),
            endTime: at('20:00'),
          },
        });
      }
      const slot = (start: string, end: string, capacity: number) =>
        tx.deliverySlot.create({
          data: {
            brandId,
            marketId,
            branchId: kitchen,
            weekday: 3, // Wednesday
            startTime: at(start),
            endTime: at(end),
            cutoffTime: at('12:00'),
            capacity,
            methods: ['NEXT_DAY'],
          },
        });
      slotRoomy = (await slot('14:00', '16:00', 5)).id;
      slotTight = (await slot('18:00', '20:00', 1)).id;
      product = (
        await tx.product.create({
          data: {
            brandId,
            type: 'SIMPLE',
            status: 'PUBLISHED',
            sku: 'CHK-ROSE',
            prepTimeMinutes: 60,
            translations: { create: [{ language: 'en', name: 'Rose', slug: 'rose' }] },
          },
        })
      ).id;
      await tx.productMarket.create({ data: { brandId, productId: product, marketId } });
      await tx.marketPrice.create({
        data: { brandId, marketId, currencyCode: 'AED', productId: product, regularMinor: 20000 },
      });
      await tx.stockLevel.create({
        data: { brandId, branchId: kitchen, productId: product, onHand: 5 },
      });
    });
    app.get(TenantResolver).invalidateAll();
    tenant = {
      hostname: 'checkout.test',
      brand: { id: brandId, slug: 'checkout' },
      market: { id: marketId, code: 'ae' },
      language: null,
      isPrimary: true,
      redirectToPrimary: false,
    };
  });

  it('prices the delivery, holds the stock and the slot, and signs the quote', async () => {
    const who = await guestWith(2);
    const res = await checkout.start(tenant, who, body(), NOW);
    expect(res.delivery).toMatchObject({ areaId: areaOk, date: WED, slotId: slotRoomy });
    expect(res.quote.totals).toMatchObject({
      subtotalMinor: 40000,
      deliveryFeeMinor: 1500,
      totalMinor: 41500,
    });
    // Reached through the parent city: the zone's charge applies.
    expect(res.quote.delivery).toMatchObject({ zoneId, feeMinor: 1500, problem: null });
    expect(res.quote.signature).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(new Date(res.holdExpiresAt).getTime()).toBeGreaterThan(NOW.getTime());
    expect((await stockRow()).reserved).toBe(2);
    expect(await booked(slotRoomy)).toBe(1);
    // The branch is internal and never leaves the API.
    expect(JSON.stringify(res)).not.toContain(kitchen);
    // The cart now remembers the validated choice and contact.
    const row = await scoped((tx) => tx.cart.findFirstOrThrow({ where: { brandId } }));
    expect(row).toMatchObject({
      deliveryAreaId: areaOk,
      deliveryMethodId: methodNext,
      slotId: slotRoomy,
      contactEmail: 'sara@example.test',
    });
  });

  it('refuses a card in the cart with nothing written on it', async () => {
    const cardId = await scoped(async (tx) => {
      const group = await tx.addonGroup.create({
        data: { brandId, productId: product, key: 'cards' },
      });
      const card = await tx.addonItem.create({
        data: {
          brandId,
          addonGroupId: group.id,
          kind: 'INLINE',
          key: 'note-card',
          translations: { create: [{ language: 'en', label: 'Card' }] },
        },
      });
      await tx.addonItemPrice.create({
        data: { brandId, addonItemId: card.id, marketId, currencyCode: 'AED', deltaMinor: 500 },
      });
      return card.id;
    });
    const added = await carts.addLine(
      tenant,
      {},
      {
        productId: product,
        quantity: 1,
        options: [],
        addOns: [{ addOnId: cardId, quantity: 1 }],
        bundleChoices: [],
      },
    );
    const who = { guestToken: added.guestToken as string };
    expect(await code(checkout.start(tenant, who, body({ giftMessage: '  ' }), NOW))).toBe(
      'CARD_MESSAGE_REQUIRED',
    );
    await checkout.start(tenant, who, body({ giftMessage: 'Happy birthday' }), NOW);
  });

  it('replaces its own hold when started again, without counting it against itself', async () => {
    const who = await guestWith(5); // all the stock
    await checkout.start(tenant, who, body(), NOW);
    await checkout.start(tenant, who, body({ delivery: { date: WED, slotId: slotTight } }), NOW);
    expect((await stockRow()).reserved).toBe(5);
    expect(await booked(slotRoomy)).toBe(0);
    expect(await booked(slotTight)).toBe(1);
  });

  it('refuses a full slot, an unknown slot or the wrong day', async () => {
    const who = await guestWith();
    await reservations.hold(
      { brandId, marketId, checkoutRef: 'someone-else', slot: { slotId: slotTight, date: WED } },
      NOW,
    );
    expect(
      await code(
        checkout.start(tenant, who, body({ delivery: { date: WED, slotId: slotTight } }), NOW),
      ),
    ).toBe('SLOT_UNAVAILABLE');
    expect(
      await code(
        checkout.start(tenant, who, body({ delivery: { date: WED, slotId: areaOk } }), NOW),
      ),
    ).toBe('SLOT_UNAVAILABLE');
    expect(
      await code(
        checkout.start(
          tenant,
          who,
          body({ delivery: { date: '2031-12-04', slotId: slotRoomy } }),
          NOW,
        ),
      ),
    ).toBe('SLOT_UNAVAILABLE');
    expect((await stockRow()).reserved).toBe(0);
  });

  it('refuses an area no zone covers and more than the branch holds', async () => {
    const who = await guestWith();
    expect(
      await code(
        checkout.start(tenant, who, body({ address: { areaId: areaOut, line1: 'x' } }), NOW),
      ),
    ).toBe('DELIVERY_UNAVAILABLE');
    const big = await guestWith(6);
    expect(await code(checkout.start(tenant, big, body(), NOW))).toBe('DELIVERY_UNAVAILABLE');
  });

  it('reports a basket below the zone minimum', async () => {
    await scoped((tx) =>
      tx.zoneCharge.update({ where: { id: chargeNext }, data: { minimumOrderMinor: 50000 } }),
    );
    const who = await guestWith();
    expect(await code(checkout.start(tenant, who, body(), NOW))).toBe('BELOW_MINIMUM_ORDER');
    expect((await stockRow()).reserved).toBe(0);
  });

  it("needs a cart with items, and never uses somebody else's", async () => {
    expect(await code(checkout.start(tenant, {}, body(), NOW))).toBe('CART_EMPTY');
    expect(
      await code(checkout.start(tenant, { guestToken: 'not-a-real-token' }, body(), NOW)),
    ).toBe('CART_EMPTY');
  });

  it('extends and releases the hold', async () => {
    const who = await guestWith(2);
    const started = await checkout.start(tenant, who, body(), NOW);
    const later = new Date(NOW.getTime() + 10 * 60_000);
    const extended = await checkout.extend(tenant, who, later);
    expect(new Date(extended.expiresAt).getTime()).toBe(later.getTime() + 15 * 60_000);

    await checkout.release(tenant, who);
    expect((await stockRow()).reserved).toBe(0);
    expect(await booked(slotRoomy)).toBe(0);
    // Safe to repeat.
    await expect(checkout.release(tenant, who)).resolves.toBeDefined();
    expect(started.checkoutRef).toMatch(/^cart:/);
  });

  // ---------------------------------------------------------------- placing the order (5.8)

  const keyOf = (n: string) => `order-key-${n}-0123456789`;
  const placeBody = (key: string, total: number, over: Record<string, unknown> = {}) => ({
    ...body(),
    idempotencyKey: key,
    expectedTotalMinor: total,
    ...over,
  });
  const orders = () => scoped((tx) => tx.customerOrder.findMany({ where: { brandId } }));

  it('places the order from a fresh quote, freezes the snapshot and keeps the hold', async () => {
    const who = await guestWith(2);
    await checkout.start(tenant, who, body(), NOW);
    const res = await checkout.placeOrder(tenant, who, placeBody(keyOf('a'), 41500), NOW);
    expect(res.replayed).toBe(false);
    expect(res.order).toMatchObject({ status: 'PENDING_PAYMENT', paymentStatus: 'UNPAID' });
    expect(res.order.number).toBe('CHEC-100000');
    expect(res.order.totals).toMatchObject({ subtotalMinor: 40000, totalMinor: 41500 });

    const order = await scoped((tx) =>
      tx.customerOrder.findFirstOrThrow({
        where: { brandId },
        include: { lines: true, history: true },
      }),
    );
    expect(order).toMatchObject({
      status: 'PENDING_PAYMENT',
      branchId: kitchen,
      zoneId,
      deliveryMethodKind: 'NEXT_DAY',
      recipientName: 'Lina Test',
      guestEmail: 'sara@example.test',
      customerId: null,
      totalMinor: 41500,
      deliveryFeeMinor: 1500,
    });
    expect(order.lines).toHaveLength(1);
    expect(order.lines[0]).toMatchObject({ quantity: 2, unitMinor: 20000, totalMinor: 40000 });
    expect(order.history.map((h) => h.toStatus).sort()).toEqual(['DRAFT', 'PENDING_PAYMENT']);
    // The cart is converted and the hold waits for payment.
    const cart = await scoped((tx) => tx.cart.findFirstOrThrow({ where: { brandId } }));
    expect(cart).toMatchObject({ status: 'CONVERTED', convertedOrderId: order.id });
    expect((await stockRow()).reserved).toBe(2);
    expect(await booked(slotRoomy)).toBe(1);
    // Placed orders are frozen by the database.
    await expect(
      scoped((tx) => tx.customerOrder.update({ where: { id: order.id }, data: { totalMinor: 1 } })),
    ).rejects.toBeDefined();
  });

  it('returns the same order for the same key and refuses the key for someone else', async () => {
    const who = await guestWith();
    await checkout.start(tenant, who, body(), NOW);
    const first = await checkout.placeOrder(tenant, who, placeBody(keyOf('b'), 21500), NOW);
    const again = await checkout.placeOrder(tenant, who, placeBody(keyOf('b'), 21500), NOW);
    expect(again.replayed).toBe(true);
    expect(again.order.id).toBe(first.order.id);
    expect(await orders()).toHaveLength(1);
    const other = placeBody(keyOf('b'), 21500, {
      contact: { name: 'Eve', email: 'eve@example.test', phone: '+971500000009' },
    });
    expect(await code(checkout.placeOrder(tenant, {}, other, NOW))).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('makes one order when requests with one key arrive together', async () => {
    const who = await guestWith();
    await checkout.start(tenant, who, body(), NOW);
    const results = await Promise.allSettled([
      checkout.placeOrder(tenant, who, placeBody(keyOf('c'), 21500), NOW),
      checkout.placeOrder(tenant, who, placeBody(keyOf('c'), 21500), NOW),
    ]);
    const ids = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value.order.id] : []));
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(1);
    expect(await orders()).toHaveLength(1);
  });

  it('refuses a changed total, a missing or stale checkout, and an expired or changed hold', async () => {
    const who = await guestWith();
    // No checkout started.
    expect(await code(checkout.placeOrder(tenant, who, placeBody(keyOf('d'), 21500), NOW))).toBe(
      'CHECKOUT_STALE',
    );
    await checkout.start(tenant, who, body(), NOW);
    expect(await code(checkout.placeOrder(tenant, who, placeBody(keyOf('d'), 100), NOW))).toBe(
      'TOTAL_CHANGED',
    );
    // A different slot than the one held.
    expect(
      await code(
        checkout.placeOrder(
          tenant,
          who,
          placeBody(keyOf('d'), 21500, { delivery: { date: WED, slotId: slotTight } }),
          NOW,
        ),
      ),
    ).toBe('CHECKOUT_STALE');
    // The hold lapsed.
    const late = new Date(NOW.getTime() + 20 * 60_000);
    expect(await code(checkout.placeOrder(tenant, who, placeBody(keyOf('d'), 21500), late))).toBe(
      'HOLD_EXPIRED',
    );
    // The cart changed after checkout start: the hold no longer matches.
    await carts.addLine(tenant, who, {
      productId: product,
      quantity: 1,
      options: [],
      addOns: [],
      bundleChoices: [],
    });
    expect(await code(checkout.placeOrder(tenant, who, placeBody(keyOf('d'), 41500), NOW))).toBe(
      'HOLD_EXPIRED',
    );
    expect(await orders()).toHaveLength(0);
    const cart = await scoped((tx) => tx.cart.findFirstOrThrow({ where: { brandId } }));
    expect(cart.status).toBe('OPEN');
  });

  it('claims a coupon use atomically: only one of two orders gets the last use', async () => {
    const promo = await scoped(async (tx) => {
      const p = await tx.promotion.create({
        data: {
          brandId,
          code: 'TEN',
          kind: 'PERCENT_OFF',
          percentBps: 1000,
          requiresCoupon: true,
          usageLimit: 1,
        },
      });
      await tx.promotionMarket.create({ data: { promotionId: p.id, brandId, marketId } });
      await tx.promotionTranslation.create({
        data: { promotionId: p.id, brandId, language: 'en', name: 'Ten off' },
      });
      await tx.coupon.create({ data: { brandId, promotionId: p.id, code: 'SAVE10' } });
      return p;
    });
    const a = await guestWith();
    const b = await guestWith();
    await carts.setCoupon(tenant, a, 'SAVE10');
    await carts.setCoupon(tenant, b, 'SAVE10');
    const startA = await checkout.start(tenant, a, body(), NOW);
    await checkout.start(tenant, b, body({ delivery: { date: WED, slotId: slotTight } }), NOW);
    const discounted = startA.quote.totals.totalMinor; // 20000 - 2000 + 1500
    expect(discounted).toBe(19500);

    const results = await Promise.allSettled([
      checkout.placeOrder(tenant, a, placeBody(keyOf('e1'), discounted), NOW),
      checkout.placeOrder(
        tenant,
        b,
        placeBody(keyOf('e2'), discounted, { delivery: { date: WED, slotId: slotTight } }),
        NOW,
      ),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const row = await scoped((tx) => tx.promotion.findUniqueOrThrow({ where: { id: promo.id } }));
    expect(row.usedCount).toBe(1);
    expect(await orders()).toHaveLength(1);
    const used = await scoped((tx) => tx.promotionUsage.findMany({ where: { brandId } }));
    expect(used).toHaveLength(1);
    const saved = await scoped((tx) =>
      tx.customerOrder.findFirstOrThrow({ where: { brandId }, include: { promotions: true } }),
    );
    expect(saved).toMatchObject({ discountMinor: 2000, couponCode: 'SAVE10' });
    expect(saved.promotions[0]).toMatchObject({ kind: 'PERCENT_OFF', amountMinor: 2000 });
  });

  // ------------------------------------------------------------------ payments (5.9)

  const staff = (...permissions: string[]): AdminActor => ({
    staffId: '00000000-0000-7000-8000-000000000001',
    sessionId: '00000000-0000-7000-8000-000000000002',
    grants: [
      { assignmentId: 'a', roleId: 'r', permissions: new Set(permissions), scope: { brandId } },
    ],
  });
  const finance = () =>
    staff('payments.view', 'settings.manage_payments', 'orders.edit', 'orders.view');
  const saveConfig = (over: Record<string, unknown> = {}) =>
    paymentConfigs.create(
      finance(),
      brandId,
      createPaymentConfigBody.parse({
        marketId,
        provider: 'COD',
        displayName: { en: 'Cash on delivery' },
        codZoneIds: [zoneId],
        ...over,
      }),
    );
  let seq = 0;
  /** A guest who has checked out and placed an order of `quantity` roses. */
  const placed = async (quantity = 1) => {
    const who = await guestWith(quantity);
    const started = await checkout.start(tenant, who, body(), NOW);
    const total = started.quote.totals.totalMinor;
    const res = await checkout.placeOrder(
      tenant,
      who,
      placeBody(keyOf(`p${(seq += 1)}`), total),
      NOW,
    );
    return { who, orderId: res.order.id, total };
  };
  const orderRow = (id: string) =>
    scoped((tx) =>
      tx.customerOrder.findUniqueOrThrow({ where: { id }, include: { payment: true } }),
    );

  it('saves payment settings as versions with the credentials encrypted and masked', async () => {
    const v1 = await saveConfig({
      provider: 'CCAVENUE',
      codZoneIds: [],
      credentials: { merchantId: 'M1', accessCode: 'AC1', workingKey: 'secret-working-key-9876' },
    });
    expect(v1).toMatchObject({
      version: 1,
      status: 'ACTIVE',
      hasCredentials: true,
      credentialsLast4: '9876',
    });
    expect(JSON.stringify(v1)).not.toContain('secret-working-key');
    const v2 = await saveConfig({
      provider: 'CCAVENUE',
      codZoneIds: [],
      credentials: { merchantId: 'M1', accessCode: 'AC1', workingKey: 'another-working-key-4321' },
    });
    expect(v2).toMatchObject({ version: 2, status: 'ACTIVE' });
    const rows = await scoped((tx) =>
      tx.paymentConfig.findMany({ where: { brandId }, orderBy: { version: 'asc' } }),
    );
    expect(rows.map((r) => r.status)).toEqual(['INACTIVE', 'ACTIVE']);
    expect(rows[0]?.credentialsEncrypted).not.toContain('secret-working-key');
    // Decrypted only on the server, bound to its own version.
    expect(paymentConfigs.open(rows[0] as NonNullable<(typeof rows)[0]>).credentials).toMatchObject(
      {
        workingKey: 'secret-working-key-9876',
      },
    );
    expect(JSON.stringify(await paymentConfigs.list(finance(), brandId))).not.toContain(
      'working-key',
    );
    // The audit trail records who changed the settings, never the secrets.
    const audited = await scoped((tx) =>
      tx.auditLog.findMany({ where: { action: { startsWith: 'payment_config.' } } }),
    );
    expect(audited.length).toBeGreaterThanOrEqual(2);
    expect(
      JSON.stringify(audited, (_k, v) => (typeof v === 'bigint' ? String(v) : v)),
    ).not.toContain('working-key');
  });

  it('rejects settings of the wrong shape and staff without the permission', async () => {
    expect(await code(saveConfig({ provider: 'CCAVENUE', codZoneIds: [] }))).toBe(
      'VALIDATION_FAILED',
    );
    expect(
      await code(
        saveConfig({ credentials: { merchantId: 'M', accessCode: 'A', workingKey: 'abcdefgh' } }),
      ),
    ).toBe('VALIDATION_FAILED');
    expect(await code(saveConfig({ provider: 'MANUAL', codZoneIds: [zoneId] }))).toBe(
      'VALIDATION_FAILED',
    );
    expect(await code(saveConfig({ codZoneIds: [methodNext] }))).toBe('VALIDATION_FAILED');
    const viewer = staff('payments.view');
    expect(
      await code(
        paymentConfigs.create(
          viewer,
          brandId,
          createPaymentConfigBody.parse({
            marketId,
            provider: 'MANUAL',
            displayName: { en: 'Manual' },
          }),
        ),
      ),
    ).toBe('FORBIDDEN');
    expect(await code(paymentConfigs.list(staff('orders.view'), brandId))).toBe('FORBIDDEN');
  });

  it('confirms an order paid on delivery and turns the hold into a sale', async () => {
    await saveConfig();
    const { who, orderId, total } = await placed(2);
    const res = await payments.payByCod(tenant, who, orderId, NOW);
    expect(res.order).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'COD_PENDING' });
    expect(res.payment).toMatchObject({
      provider: 'COD',
      status: 'COD_PENDING',
      amountMinor: total,
    });
    const row = await orderRow(orderId);
    expect(row).toMatchObject({ paymentProvider: 'COD', paymentConfigVersion: 1 });
    expect(row.confirmedAt).not.toBeNull();
    const stock = await stockRow();
    expect(stock).toMatchObject({ onHand: 3, reserved: 0 });
    expect(await booked(slotRoomy)).toBe(1);
    // Repeating the choice changes nothing; another visitor cannot touch the order.
    expect((await payments.payByCod(tenant, who, orderId, NOW)).payment.status).toBe('COD_PENDING');
    expect(await scoped((tx) => tx.payment.count({ where: { brandId } }))).toBe(1);
    expect(
      await code(payments.payByCod(tenant, { guestToken: 'someone-else' }, orderId, NOW)),
    ).toBe('ORDER_NOT_FOUND');
  });

  it('refuses cash on delivery that is not set up, out of zone or over the ceiling', async () => {
    const { who, orderId } = await placed();
    expect(await code(payments.payByCod(tenant, who, orderId, NOW))).toBe('COD_NOT_AVAILABLE');
    await saveConfig({ codZoneIds: [] });
    expect(await code(payments.payByCod(tenant, who, orderId, NOW))).toBe('COD_NOT_AVAILABLE');
    await saveConfig({ codMaxOrderMinor: 1000 });
    expect(await code(payments.payByCod(tenant, who, orderId, NOW))).toBe('COD_NOT_AVAILABLE');
    expect(await orderRow(orderId)).toMatchObject({
      status: 'PENDING_PAYMENT',
      paymentStatus: 'UNPAID',
    });
    expect((await stockRow()).reserved).toBe(1);
  });

  it('records manual payments in parts, once per key, and confirms the order when paid', async () => {
    await saveConfig({ provider: 'MANUAL', codZoneIds: [] });
    const { orderId, total } = await placed();
    expect(total).toBe(21500);
    const receipt = (key: string, amountMinor: number) => ({
      amountMinor,
      method: 'BANK_TRANSFER' as const,
      reference: `TRX-${key}`,
      idempotencyKey: keyOf(key),
    });

    const part = await payments.recordManual(
      finance(),
      brandId,
      orderId,
      receipt('m1', 10000),
      NOW,
    );
    expect(part.replayed).toBe(false);
    expect(part.order).toMatchObject({
      status: 'PENDING_PAYMENT',
      paymentStatus: 'PARTIALLY_PAID',
    });
    expect(part.payment).toMatchObject({
      provider: 'MANUAL',
      status: 'PARTIALLY_PAID',
      paidMinor: 10000,
    });

    const again = await payments.recordManual(
      finance(),
      brandId,
      orderId,
      receipt('m1', 10000),
      NOW,
    );
    expect(again.replayed).toBe(true);
    expect(again.payment?.paidMinor).toBe(10000);
    expect(
      await code(payments.recordManual(finance(), brandId, orderId, receipt('m2', 20000), NOW)),
    ).toBe('OVERPAYMENT');

    const done = await payments.recordManual(
      finance(),
      brandId,
      orderId,
      receipt('m3', 11500),
      NOW,
    );
    expect(done.order).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'PAID' });
    expect(done.payment).toMatchObject({ status: 'PAID', paidMinor: 21500 });
    expect(done.payment?.attempts).toHaveLength(2);
    expect(await stockRow()).toMatchObject({ onHand: 4, reserved: 0 });
    const history = await scoped((tx) =>
      tx.orderStatusHistory.findMany({
        where: { orderId, dimension: 'PAYMENT' },
        orderBy: { createdAt: 'asc' },
      }),
    );
    expect(history.map((h) => h.toStatus)).toEqual(['PENDING', 'PARTIALLY_PAID', 'PAID']);
    // Each receipt is one row of the money record, once, by bank transfer (step 9.3).
    const entries = await scoped((tx) =>
      tx.financeEntry.findMany({ where: { orderId }, orderBy: { amountMinor: 'asc' } }),
    );
    expect(entries.map((e) => [e.kind, e.method, e.amountMinor])).toEqual([
      ['RECEIPT', 'BANK_TRANSFER', 10000],
      ['RECEIPT', 'BANK_TRANSFER', 11500],
    ]);
    // Nothing is left to pay.
    expect(
      await code(payments.recordManual(finance(), brandId, orderId, receipt('m4', 1), NOW)),
    ).toBe('ORDER_NOT_PAYABLE');
  });

  it('needs manual payments set up and the right permission', async () => {
    const { orderId } = await placed();
    const receipt = {
      amountMinor: 100,
      method: 'CASH' as const,
      reference: 'R1',
      idempotencyKey: keyOf('n1'),
    };
    expect(await code(payments.recordManual(finance(), brandId, orderId, receipt, NOW))).toBe(
      'PAYMENT_METHOD_DISABLED',
    );
    expect(
      await code(payments.recordManual(staff('payments.view'), brandId, orderId, receipt, NOW)),
    ).toBe('FORBIDDEN');
    expect(await code(payments.history(finance(), brandId, methodNext))).toBe('ORDER_NOT_FOUND');
  });

  // ------------------------------------------------- online payment, recovery, sweeps (5.11)

  /** A stand-in provider: the "payload" names the attempt and the result, like a signed callback. */
  const fakeCard: PaymentProviderPort = {
    code: 'CCAVENUE',
    reference: (p) => p.ref ?? null,
    initiate: (input) =>
      Promise.resolve({
        kind: 'REDIRECT',
        url: `https://pay.example.test/${input.reference}`,
        method: 'GET',
        fields: {},
      }),
    verify: (p) => {
      if (p.sig !== 'ok') return Promise.reject(new Error('bad signature'));
      return Promise.resolve({
        reference: p.ref ?? '',
        providerReference: p.tid ?? null,
        status: p.status === 'paid' ? 'SUCCEEDED' : p.status === 'failed' ? 'FAILED' : 'PENDING',
        amountMinor: Number(p.amount),
        currency: 'AED',
        summary: { method: 'card' },
      });
    },
    refund: () => Promise.resolve({ providerReference: null }),
    status: () => Promise.reject(new Error('not used')),
  };
  const cardConfig = () =>
    saveConfig({
      provider: 'CCAVENUE',
      codZoneIds: [],
      credentials: { merchantId: 'M1', accessCode: 'AC1', workingKey: 'working-key-for-tests' },
    });
  const callback = (
    reference: string,
    status: 'paid' | 'failed' | 'pending',
    amount: number,
    tid = `T-${status}`,
    sig = 'ok',
  ) => ({ ref: reference, status, amount: String(amount), tid, sig });
  const attemptRows = (orderId: string) =>
    scoped((tx) =>
      tx.paymentAttempt.findMany({
        where: { payment: { orderId } },
        orderBy: { createdAt: 'asc' },
      }),
    );

  it('confirms an order only after the provider result is verified, once per callback', async () => {
    providers.register(fakeCard);
    await cardConfig();
    const { who, orderId, total } = await placed(2);
    const started = await onlinePayments.start(
      tenant,
      who,
      orderId,
      { idempotencyKey: keyOf('o1') },
      'https://checkout.test/return',
      NOW,
    );
    expect(started.redirect).toMatchObject({ kind: 'REDIRECT' });
    expect(await orderRow(orderId)).toMatchObject({
      status: 'PENDING_PAYMENT',
      paymentStatus: 'PENDING',
    });
    const ref = started.reference;

    // The browser return alone, a bad signature, or the wrong amount confirms nothing.
    expect(
      await code(
        onlinePayments.complete(
          brandId,
          'CCAVENUE',
          callback(ref, 'paid', total, 'T1', 'bad'),
          NOW,
        ),
      ),
    ).toBe('ERROR');
    const wrong = await onlinePayments.complete(
      brandId,
      'CCAVENUE',
      callback(ref, 'paid', 100, 'T1'),
      NOW,
    );
    expect(wrong).toMatchObject({ outcome: 'NEEDS_REVIEW', reason: 'AMOUNT_MISMATCH' });
    expect(
      await code(
        onlinePayments.complete(brandId, 'CCAVENUE', callback('PAY-NOPE', 'paid', total), NOW),
      ),
    ).toBe('INVALID_CALLBACK');
    expect(await orderRow(orderId)).toMatchObject({
      status: 'PENDING_PAYMENT',
      paymentStatus: 'PENDING',
    });

    const paid = await onlinePayments.complete(
      brandId,
      'CCAVENUE',
      callback(ref, 'paid', total),
      NOW,
    );
    expect(paid.outcome).toBe('PAID');
    const row = await orderRow(orderId);
    expect(row).toMatchObject({
      status: 'CONFIRMED',
      paymentStatus: 'PAID',
      paymentProvider: 'CCAVENUE',
      paymentMethod: 'card',
    });
    expect(row.payment).toMatchObject({ status: 'PAID', paidMinor: total });
    expect(await stockRow()).toMatchObject({ onHand: 3, reserved: 0 });
    expect((await attemptRows(orderId))[0]).toMatchObject({
      status: 'SUCCEEDED',
      providerReference: 'T-paid',
    });

    // The same callback again changes nothing.
    expect(
      (await onlinePayments.complete(brandId, 'CCAVENUE', callback(ref, 'paid', total), NOW))
        .outcome,
    ).toBe('DUPLICATE');
    expect(await scoped((tx) => tx.paymentAttempt.count({ where: { brandId } }))).toBe(1);
    expect((await stockRow()).onHand).toBe(3);
  });

  it('lets the shopper try again after a failed payment, one attempt at a time', async () => {
    providers.register(fakeCard);
    await cardConfig();
    const { who, orderId, total } = await placed();
    const first = await onlinePayments.start(
      tenant,
      who,
      orderId,
      { idempotencyKey: keyOf('r1') },
      'https://checkout.test/r',
      NOW,
    );
    // A second attempt while one is open is refused; the same key just reports the first.
    expect(
      await code(
        onlinePayments.start(
          tenant,
          who,
          orderId,
          { idempotencyKey: keyOf('r2') },
          'https://checkout.test/r',
          NOW,
        ),
      ),
    ).toBe('PAYMENT_IN_PROGRESS');
    expect(
      (
        await onlinePayments.start(
          tenant,
          who,
          orderId,
          { idempotencyKey: keyOf('r1') },
          'https://checkout.test/r',
          NOW,
        )
      ).replayed,
    ).toBe(true);

    expect(
      (
        await onlinePayments.complete(
          brandId,
          'CCAVENUE',
          callback(first.reference, 'failed', total),
          NOW,
        )
      ).outcome,
    ).toBe('FAILED');
    expect(await orderRow(orderId)).toMatchObject({
      status: 'PENDING_PAYMENT',
      paymentStatus: 'FAILED',
    });
    expect((await stockRow()).reserved).toBe(1);

    const second = await onlinePayments.start(
      tenant,
      who,
      orderId,
      { idempotencyKey: keyOf('r2') },
      'https://checkout.test/r',
      NOW,
    );
    expect(second.reference).not.toBe(first.reference);
    expect(
      (
        await onlinePayments.complete(
          brandId,
          'CCAVENUE',
          callback(second.reference, 'paid', total),
          NOW,
        )
      ).outcome,
    ).toBe('PAID');
    expect(await orderRow(orderId)).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'PAID' });
    expect((await attemptRows(orderId)).map((a) => a.status)).toEqual(['FAILED', 'SUCCEEDED']);
    // A finished order cannot be paid again, and strangers cannot start a payment.
    expect(
      await code(
        onlinePayments.start(
          tenant,
          who,
          orderId,
          { idempotencyKey: keyOf('r3') },
          'https://checkout.test/r',
          NOW,
        ),
      ),
    ).toBe('ORDER_NOT_PAYABLE');
    expect(
      await code(
        onlinePayments.start(
          tenant,
          { guestToken: 'nobody' },
          orderId,
          { idempotencyKey: keyOf('r4') },
          'https://checkout.test/r',
          NOW,
        ),
      ),
    ).toBe('ORDER_NOT_FOUND');
  });

  it('flags money that arrives after the hold was released instead of confirming the order', async () => {
    providers.register(fakeCard);
    await cardConfig();
    const { who, orderId, total } = await placed();
    const started = await onlinePayments.start(
      tenant,
      who,
      orderId,
      { idempotencyKey: keyOf('l1') },
      'https://checkout.test/r',
      NOW,
    );
    await reservations.expireDue(new Date(NOW.getTime() + 40 * 60_000));
    const res = await onlinePayments.complete(
      brandId,
      'CCAVENUE',
      callback(started.reference, 'paid', total),
      new Date(NOW.getTime() + 40 * 60_000),
    );
    expect(res).toMatchObject({ outcome: 'NEEDS_REVIEW', reason: 'PAID_AFTER_HOLD_EXPIRED' });
    // The money is on record, the order is not confirmed, and the sweep leaves it alone.
    expect(await orderRow(orderId)).toMatchObject({
      status: 'PENDING_PAYMENT',
      paymentStatus: 'PAID',
    });
    expect(await sweeps.cancelUnpaid(new Date(NOW.getTime() + 60 * 60_000))).toBe(0);
    expect((await stockRow()).onHand).toBe(5);
  });

  it('closes expired attempts and cancels unpaid orders once the hold lapsed, giving back coupon uses', async () => {
    providers.register(fakeCard);
    await cardConfig();
    const promo = await scoped(async (tx) => {
      const p = await tx.promotion.create({
        data: {
          brandId,
          code: 'TEN',
          kind: 'PERCENT_OFF',
          percentBps: 1000,
          requiresCoupon: true,
          usageLimit: 5,
        },
      });
      await tx.promotionMarket.create({ data: { promotionId: p.id, brandId, marketId } });
      await tx.promotionTranslation.create({
        data: { promotionId: p.id, brandId, language: 'en', name: 'Ten off' },
      });
      await tx.coupon.create({ data: { brandId, promotionId: p.id, code: 'SAVE10' } });
      return p;
    });
    const who = await guestWith();
    await carts.setCoupon(tenant, who, 'SAVE10');
    const total = (await checkout.start(tenant, who, body(), NOW)).quote.totals.totalMinor;
    const order = await checkout.placeOrder(tenant, who, placeBody(keyOf('s1'), total), NOW);
    const orderId = order.order.id;
    expect(
      (await scoped((tx) => tx.promotion.findUniqueOrThrow({ where: { id: promo.id } }))).usedCount,
    ).toBe(1);
    await onlinePayments.start(
      tenant,
      who,
      orderId,
      { idempotencyKey: keyOf('s2') },
      'https://checkout.test/r',
      NOW,
    );

    // While the hold runs, nothing is cancelled.
    expect(await sweeps.cancelUnpaid(new Date(NOW.getTime() + 10 * 60_000))).toBe(0);
    // The attempt runs out first, then the order.
    const later = new Date(NOW.getTime() + 40 * 60_000);
    expect(await sweeps.expireAttempts(later)).toBe(1);
    expect(await orderRow(orderId)).toMatchObject({
      status: 'PENDING_PAYMENT',
      paymentStatus: 'FAILED',
    });
    expect(await sweeps.cancelUnpaid(later)).toBe(1);
    expect(await orderRow(orderId)).toMatchObject({ status: 'CANCELLED' });
    expect(await stockRow()).toMatchObject({ onHand: 5, reserved: 0 });
    expect(await booked(slotRoomy)).toBe(0);
    expect(
      (await scoped((tx) => tx.promotion.findUniqueOrThrow({ where: { id: promo.id } }))).usedCount,
    ).toBe(0);
    expect(await scoped((tx) => tx.promotionUsage.count({ where: { brandId } }))).toBe(0);
    // Repeating the sweep finds nothing.
    expect(await sweeps.sweep(later)).toMatchObject({ attempts: 0, orders: 0 });
    // Cash on delivery orders and paid orders are never swept: a confirmed order is not pending.
  });

  it('marks idle carts with items as abandoned and keeps them', async () => {
    const idle = await guestWith();
    const fresh = await guestWith();
    await carts.addLine(
      tenant,
      {},
      { productId: product, quantity: 1, options: [], addOns: [], bundleChoices: [] },
    );
    const all = await scoped((tx) =>
      tx.cart.findMany({ where: { brandId }, orderBy: { createdAt: 'asc' } }),
    );
    const old = new Date(NOW.getTime() - 30 * 60 * 60_000);
    await scoped((tx) =>
      tx.cart.update({ where: { id: all[0]?.id as string }, data: { lastActivityAt: old } }),
    );
    // The other carts were active "now" on the test's fixed clock.
    await scoped((tx) =>
      tx.cart.updateMany({
        where: { brandId, id: { not: all[0]?.id as string } },
        data: { lastActivityAt: NOW },
      }),
    );
    expect(await carts.markAbandoned(new Date(NOW.getTime() - 24 * 60 * 60_000), NOW)).toBe(1);
    const rows = await scoped((tx) =>
      tx.cart.findMany({ where: { brandId }, orderBy: { createdAt: 'asc' } }),
    );
    expect(rows.map((r) => r.status)).toEqual(['ABANDONED', 'OPEN', 'OPEN']);
    expect(rows[0]?.abandonedAt).not.toBeNull();
    // Only state and time are recorded; the cart and its lines stay.
    expect(
      await scoped((tx) => tx.cartLine.count({ where: { cartId: all[0]?.id as string } })),
    ).toBe(1);
    expect(idle.guestToken).toBeDefined();
    expect(fresh.guestToken).toBeDefined();
  });

  // --------------------------------------------------------------- staff order views (5.12)

  it('plans the production task as soon as cash on delivery confirms the order', async () => {
    const { orderId } = await placed();
    await saveConfig();
    expect(await scoped((tx) => tx.productionTask.count({ where: { orderId } }))).toBe(0);
    const second = await placed();
    await payments.payByCod(tenant, second.who, second.orderId, NOW);
    const tasks = await scoped((tx) =>
      tx.productionTask.findMany({ where: { orderId: second.orderId } }),
    );
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ status: 'QUEUED' });
  });

  it('lists and shows orders read-only, filtered, for staff of the brand only', async () => {
    const first = await placed();
    const second = await placed();
    await saveConfig();
    await payments.payByCod(tenant, second.who, second.orderId, NOW);
    const viewer = staff('orders.view');

    const all = await ordersService.list(viewer, brandId, orderListQuery.parse({}));
    expect(all.total).toBe(2);
    expect(all.items.map((o) => o.id)).toContain(first.orderId);
    expect(all.items[0]).not.toHaveProperty('deliveryAddress');

    const confirmed = await ordersService.list(
      viewer,
      brandId,
      orderListQuery.parse({ status: 'CONFIRMED' }),
    );
    expect(confirmed.items.map((o) => o.id)).toEqual([second.orderId]);
    const byEmail = await ordersService.list(
      viewer,
      brandId,
      orderListQuery.parse({ q: 'SARA@example', paymentStatus: 'UNPAID' }),
    );
    expect(byEmail.items.map((o) => o.id)).toEqual([first.orderId]);

    const detail = await ordersService.get(viewer, brandId, second.orderId);
    expect(detail).toMatchObject({
      status: 'CONFIRMED',
      paymentStatus: 'COD_PENDING',
      recipient: { name: 'Lina Test' },
      delivery: { date: WED, start: '14:00', end: '16:00', methodKind: 'NEXT_DAY' },
      totals: { totalMinor: second.total },
      payment: { provider: 'COD', status: 'COD_PENDING' },
    });
    expect(detail.lines).toHaveLength(1);
    expect(detail.history.map((h) => `${h.dimension}:${h.to}`)).toEqual(
      expect.arrayContaining([
        'ORDER:DRAFT',
        'ORDER:PENDING_PAYMENT',
        'ORDER:CONFIRMED',
        'PAYMENT:COD_PENDING',
      ]),
    );

    // Not without the permission, not for another brand, and an unknown order is not found.
    expect(
      await code(ordersService.list(staff('payments.view'), brandId, orderListQuery.parse({}))),
    ).toBe('FORBIDDEN');
    const elsewhere = staff('orders.view');
    elsewhere.grants = [
      { ...(elsewhere.grants[0] as (typeof elsewhere.grants)[0]), scope: { brandId: methodNext } },
    ];
    expect(await code(ordersService.list(elsewhere, brandId, orderListQuery.parse({})))).toBe(
      'FORBIDDEN',
    );
    expect(await code(ordersService.get(viewer, brandId, methodNext))).toBe('ORDER_NOT_FOUND');
  });

  // ------------------------------------------------------------ manual orders (Phase 6 step 6.4)

  describe('manual orders', () => {
    const manualBody = (over: Record<string, unknown> = {}) =>
      manualOrderSchema.parse({
        marketId,
        source: 'PHONE',
        contact: { name: 'Sara Test', email: 'sara@example.test', phone: '+971500000000' },
        recipient: { name: 'Lina Test', phone: '+971500000001' },
        address: { areaId: areaOk, line1: 'Villa 1, Test Street' },
        delivery: { date: WED, slotId: slotRoomy },
        lines: [{ productId: product, quantity: 1, options: [], addOns: [], bundleChoices: [] }],
        idempotencyKey: keyOf('man'),
        ...over,
      });
    const clerk = () => staff('orders.create', 'orders.view');
    const manager = () => staff('orders.create', 'orders.view', 'orders.override_price');
    const plain = (value: unknown) =>
      JSON.stringify(value, (_k, v: unknown) => (typeof v === 'bigint' ? Number(v) : v));

    it('creates an order like a website order, with its source and who made it, and payment confirms the hold', async () => {
      const actor = clerk();
      const res = await manual.create(actor, brandId, manualBody(), NOW);
      expect(res.replayed).toBe(false);
      expect(res.order).toMatchObject({
        status: 'PENDING_PAYMENT',
        paymentStatus: 'UNPAID',
        source: 'PHONE',
      });
      expect(res.order.totals).toMatchObject({ subtotalMinor: 20000, totalMinor: 21500 });
      const order = await scoped((tx) =>
        tx.customerOrder.findFirstOrThrow({
          where: { brandId },
          include: { lines: true, history: true },
        }),
      );
      expect(order).toMatchObject({
        source: 'PHONE',
        createdByStaffId: actor.staffId,
        branchId: kitchen,
        zoneId,
        deliveryFeeMinor: 1500,
        customerId: null,
        guestEmail: 'sara@example.test',
      });
      expect(order.lines[0]).toMatchObject({ unitMinor: 20000, totalMinor: 20000 });
      expect((await stockRow()).reserved).toBe(1);
      expect(await booked(slotRoomy)).toBe(1);
      const audit = await scoped((tx) =>
        tx.auditLog.findMany({ where: { action: 'order.create_manual', targetId: order.id } }),
      );
      expect(audit).toHaveLength(1);

      // Paying the order confirms the hold, as for any other order.
      await saveConfig({ provider: 'MANUAL', codZoneIds: [] });
      const done = await payments.recordManual(
        finance(),
        brandId,
        order.id,
        {
          amountMinor: 21500,
          method: 'BANK_TRANSFER' as const,
          reference: 'TRX-man',
          idempotencyKey: keyOf('manpay'),
        },
        NOW,
      );
      expect(done.order).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'PAID' });
      expect(await stockRow()).toMatchObject({ onHand: 4, reserved: 0 });
    });

    it('returns the same order for the same key', async () => {
      const first = await manual.create(clerk(), brandId, manualBody(), NOW);
      const again = await manual.create(clerk(), brandId, manualBody(), NOW);
      expect(again.replayed).toBe(true);
      expect(again.order.id).toBe(first.order.id);
      expect(await orders()).toHaveLength(1);
      expect((await stockRow()).reserved).toBe(1);
    });

    it('needs orders.create, and orders.override_price for any override', async () => {
      expect(await code(manual.create(staff('orders.view'), brandId, manualBody(), NOW))).toBe(
        'FORBIDDEN',
      );
      const overrides = { deliveryFeeMinor: 0, reason: 'Regular customer, fee waived' };
      expect(await code(manual.create(clerk(), brandId, manualBody({ overrides }), NOW))).toBe(
        'FORBIDDEN',
      );
      // A grant limited to another branch does not reach this slot's branch.
      const elsewhere = clerk();
      elsewhere.grants = [
        {
          ...(elsewhere.grants[0] as (typeof elsewhere.grants)[0]),
          scope: { brandId, branchId: '00000000-0000-7000-8000-0000000000aa' },
        },
      ];
      expect(await code(manual.create(elsewhere, brandId, manualBody(), NOW))).toBe('FORBIDDEN');
      expect(await orders()).toHaveLength(0);
      expect((await stockRow()).reserved).toBe(0);
    });

    it('applies the overrides through the engine, with a note and an audit row', async () => {
      const res = await manual.create(
        manager(),
        brandId,
        manualBody({
          overrides: {
            deliveryFeeMinor: 0,
            extraDiscountMinor: 5000,
            reason: 'Loyal customer, agreed by phone',
          },
        }),
        NOW,
      );
      expect(res.order.totals).toMatchObject({
        subtotalMinor: 20000,
        discountMinor: 5000,
        deliveryFeeMinor: 0,
        totalMinor: 15000,
      });
      const order = await scoped((tx) =>
        tx.customerOrder.findFirstOrThrow({
          where: { brandId },
          include: { lines: true, orderNotes: true },
        }),
      );
      expect(order.lines[0]).toMatchObject({
        unitMinor: 20000,
        discountMinor: 5000,
        totalMinor: 15000,
      });
      expect(order.lines.reduce((a, l) => a + l.taxMinor, 0)).toBe(order.taxMinor);
      expect(order.orderNotes.map((n) => n.body)).toEqual([
        'Price override: Loyal customer, agreed by phone',
      ]);
      const audit = await scoped((tx) =>
        tx.auditLog.findMany({ where: { action: 'order.create_manual' } }),
      );
      expect(plain(audit)).toContain('Loyal customer');
    });

    it('refuses an override that makes no sense, and a missing reason', async () => {
      expect(
        manualOrderSchema.safeParse({ ...manualBody(), overrides: { deliveryFeeMinor: 0 } })
          .success,
      ).toBe(false);
      expect(
        manualOrderSchema.safeParse({ ...manualBody(), overrides: { reason: 'Because I can' } })
          .success,
      ).toBe(false);
      const tooBig = manualBody({
        overrides: { extraDiscountMinor: 20001, reason: 'Too generous' },
      });
      expect(await code(manual.create(manager(), brandId, tooBig, NOW))).toBe('OVERRIDE_TOO_LARGE');
      expect(await orders()).toHaveLength(0);
    });

    it('enforces availability, stock and the slot like the website, leaving nothing behind', async () => {
      const actor = manager();
      const outside = manualBody({ address: { areaId: areaOut, line1: 'x' } });
      expect(await code(manual.create(actor, brandId, outside, NOW))).toBe('DELIVERY_UNAVAILABLE');
      const tooMany = manualBody({
        lines: [{ productId: product, quantity: 6, options: [], addOns: [], bundleChoices: [] }],
      });
      expect(await code(manual.create(actor, brandId, tooMany, NOW))).toBe('DELIVERY_UNAVAILABLE');
      const stranger = manualBody({ customerId: '00000000-0000-7000-8000-0000000000bb' });
      expect(await code(manual.create(actor, brandId, stranger, NOW))).toBe('CUSTOMER_NOT_FOUND');
      // The tight slot has one place: the second order for it is refused and holds nothing.
      const tight = { date: WED, slotId: slotTight };
      await manual.create(
        actor,
        brandId,
        manualBody({ delivery: tight, idempotencyKey: keyOf('t1') }),
        NOW,
      );
      const second = manualBody({ delivery: tight, idempotencyKey: keyOf('t2') });
      expect(await code(manual.create(actor, brandId, second, NOW))).toBe('SLOT_UNAVAILABLE');
      expect(await orders()).toHaveLength(1);
      expect((await stockRow()).reserved).toBe(1);
    });
  });

  // ------------------------------------------------------ cancel and amend (Phase 6 step 6.5)

  describe('cancel and amend', () => {
    const create = (key: string) =>
      manual.create(
        staff('orders.create'),
        brandId,
        manualOrderSchema.parse({
          marketId,
          source: 'WHATSAPP',
          contact: { name: 'Sara Test', email: 'sara@example.test', phone: '+971500000000' },
          recipient: { name: 'Lina Test', phone: '+971500000001' },
          address: { areaId: areaOk, line1: 'Villa 1, Test Street' },
          delivery: { date: WED, slotId: slotRoomy },
          lines: [{ productId: product, quantity: 1, options: [], addOns: [], bundleChoices: [] }],
          idempotencyKey: keyOf(key),
        }),
        NOW,
      );
    const boss = () => staff('orders.view', 'orders.edit', 'orders.cancel');
    const pay = async (orderId: string, key: string) => {
      await saveConfig({ provider: 'MANUAL', codZoneIds: [] });
      return payments.recordManual(
        finance(),
        brandId,
        orderId,
        {
          amountMinor: 21500,
          method: 'BANK_TRANSFER' as const,
          reference: `TRX-${key}`,
          idempotencyKey: keyOf(key),
        },
        NOW,
      );
    };
    const row = (id: string) =>
      scoped((tx) => tx.customerOrder.findUniqueOrThrow({ where: { id } }));

    it('cancels an unpaid order: the hold, the slot place and the reason', async () => {
      const { order } = await create('c1');
      expect((await stockRow()).reserved).toBe(1);
      const actor = boss();
      const done = await management.cancel(actor, brandId, order.id, {
        reason: 'Customer changed their mind',
      });
      expect(done).toMatchObject({ status: 'CANCELLED', refundDueMinor: 0, stockReleased: true });
      expect(await row(order.id)).toMatchObject({
        status: 'CANCELLED',
        cancelReason: 'Customer changed their mind',
        cancelledByStaffId: actor.staffId,
      });
      expect(await stockRow()).toMatchObject({ onHand: 5, reserved: 0 });
      expect(await booked(slotRoomy)).toBe(0);
      const history = await scoped((tx) =>
        tx.orderStatusHistory.findFirstOrThrow({
          where: { orderId: order.id, toStatus: 'CANCELLED' },
        }),
      );
      expect(history).toMatchObject({
        reason: 'Customer changed their mind',
        actorStaffId: actor.staffId,
      });
      expect(
        await code(management.cancel(actor, brandId, order.id, { reason: 'Cancel it again' })),
      ).toBe('ORDER_STATE_CONFLICT');
    });

    it('returns the stock of a paid order and says how much is owed, once', async () => {
      const { order } = await create('c2');
      await pay(order.id, 'c2pay');
      expect(await stockRow()).toMatchObject({ onHand: 4, reserved: 0 });
      const done = await management.cancel(boss(), brandId, order.id, {
        reason: 'Recipient not available',
      });
      expect(done).toMatchObject({ refundDueMinor: 21500, stockReturned: true });
      expect(await stockRow()).toMatchObject({ onHand: 5, reserved: 0 });
      expect(await booked(slotRoomy)).toBe(0);
      const movements = await scoped((tx) =>
        tx.stockMovement.findMany({ where: { referenceId: order.id } }),
      );
      expect(movements.map((m) => m.type).sort()).toEqual(['RETURN', 'SALE']);
      // The units already returned are not returned a second time.
      await reservations.reverseSale(
        brandId,
        `cart:${(await scoped((tx) => tx.cart.findFirstOrThrow({ where: { brandId, convertedOrderId: order.id } }))).id}`,
        order.id,
        { restock: true, actorStaffId: boss().staffId },
      );
      expect(await stockRow()).toMatchObject({ onHand: 5, reserved: 0 });
    });

    it('does not put stock back once production has started, and records that', async () => {
      const { order } = await create('c3');
      await pay(order.id, 'c3pay');
      await scoped(
        (tx) =>
          tx.$executeRaw`UPDATE customer_order SET production_started_at = now() WHERE id = ${order.id}::uuid`,
      );
      const done = await management.cancel(boss(), brandId, order.id, {
        reason: 'Customer cancelled after preparation began',
      });
      expect(done).toMatchObject({ stockReturned: false, refundDueMinor: 21500 });
      expect(await stockRow()).toMatchObject({ onHand: 4, reserved: 0 });
      expect(await booked(slotRoomy)).toBe(0);
      const audit = await scoped((tx) =>
        tx.auditLog.findFirstOrThrow({ where: { action: 'order.cancel', targetId: order.id } }),
      );
      expect(JSON.stringify(audit.after)).toContain('"afterProduction":true');
    });

    it('needs orders.cancel and a reason', async () => {
      const { order } = await create('c4');
      expect(
        await code(
          management.cancel(staff('orders.view', 'orders.edit'), brandId, order.id, {
            reason: 'No permission here',
          }),
        ),
      ).toBe('FORBIDDEN');
      expect(cancelOrderSchema.safeParse({ reason: ' ' }).success).toBe(false);
      expect((await row(order.id)).status).toBe('PENDING_PAYMENT');
    });

    it('amends details as a new revision with the same totals, and keeps the old lines', async () => {
      const { order } = await create('a1');
      await pay(order.id, 'a1pay');
      const actor = boss();
      const done = await management.amend(actor, brandId, order.id, {
        reason: 'Customer corrected the recipient',
        recipient: { name: 'Layla Test', phone: '+971500000077' },
        address: { line1: 'Villa 9, Other Street' },
        instructions: 'Ring twice',
      });
      expect(done).toMatchObject({ revision: 2 });
      expect(done.fields.sort()).toEqual([
        'deliveryAddress',
        'instructions',
        'recipientName',
        'recipientPhone',
      ]);
      const after = await scoped((tx) =>
        tx.customerOrder.findUniqueOrThrow({
          where: { id: order.id },
          include: { lines: { orderBy: [{ revision: 'asc' }, { position: 'asc' }] } },
        }),
      );
      expect(after).toMatchObject({
        currentRevision: 2,
        recipientName: 'Layla Test',
        instructions: 'Ring twice',
        totalMinor: 21500,
        status: 'CONFIRMED',
      });
      expect(after.deliveryAddress).toMatchObject({
        areaId: areaOk,
        line1: 'Villa 9, Other Street',
      });
      expect(after.lines.map((l) => [l.revision, l.unitMinor])).toEqual([
        [1, 20000],
        [2, 20000],
      ]);
      // The detail shows only the current revision's lines.
      const detail = await ordersService.get(boss(), brandId, order.id);
      expect(detail.lines).toHaveLength(1);
      const audit = await scoped((tx) =>
        tx.auditLog.findFirstOrThrow({ where: { action: 'order.amend', targetId: order.id } }),
      );
      expect(JSON.stringify(audit.after)).not.toContain('971500000077');
    });

    it('refuses to amend once production started, after cancellation, or without a change', async () => {
      const { order } = await create('a2');
      const actor = boss();
      expect(amendOrderSchema.safeParse({ reason: 'No change at all' }).success).toBe(false);
      await scoped(
        (tx) =>
          tx.$executeRaw`UPDATE customer_order SET production_started_at = now() WHERE id = ${order.id}::uuid`,
      );
      expect(
        await code(
          management.amend(actor, brandId, order.id, {
            reason: 'Too late for this',
            instructions: 'x',
          }),
        ),
      ).toBe('ORDER_STATE_CONFLICT');
      await management.cancel(actor, brandId, order.id, { reason: 'Customer cancelled' });
      expect(
        await code(
          management.amend(actor, brandId, order.id, {
            reason: 'Cancelled already',
            instructions: 'x',
          }),
        ),
      ).toBe('ORDER_STATE_CONFLICT');
    });
  });

  // ------------------------------------------------------------------ hardening (step 5.13)

  it('takes one payment when the same order is paid on delivery several times at once', async () => {
    await saveConfig();
    const { who, orderId } = await placed();
    const results = await Promise.allSettled(
      [1, 2, 3, 4].map(() => payments.payByCod(tenant, who, orderId, NOW)),
    );
    expect(results.filter((r) => r.status === 'fulfilled').length).toBeGreaterThanOrEqual(1);
    expect(await scoped((tx) => tx.payment.count({ where: { brandId } }))).toBe(1);
    expect(await orderRow(orderId)).toMatchObject({
      status: 'CONFIRMED',
      paymentStatus: 'COD_PENDING',
    });
    expect(await stockRow()).toMatchObject({ onHand: 4, reserved: 0 });
    expect(await booked(slotRoomy)).toBe(1);
  });

  it('records one receipt for one key, and never more than the order owes, under concurrency', async () => {
    await saveConfig({ provider: 'MANUAL', codZoneIds: [] });
    const { orderId, total } = await placed();
    const receipt = (key: string, amountMinor: number) => ({
      amountMinor,
      method: 'CASH' as const,
      reference: `R-${key}`,
      idempotencyKey: keyOf(key),
    });
    // The same key four times at once is one receipt.
    await Promise.allSettled(
      [1, 2, 3, 4].map(() =>
        payments.recordManual(finance(), brandId, orderId, receipt('same', 5000), NOW),
      ),
    );
    expect((await orderRow(orderId)).payment?.paidMinor).toBe(5000);
    expect(await scoped((tx) => tx.paymentAttempt.count({ where: { brandId } }))).toBe(1);

    // Two different receipts that together exceed what is owed: money received never passes the total.
    const half = total - 5000;
    await Promise.allSettled([
      payments.recordManual(finance(), brandId, orderId, receipt('x1', half), NOW),
      payments.recordManual(finance(), brandId, orderId, receipt('x2', half), NOW),
    ]);
    const row = await orderRow(orderId);
    expect(row.payment?.paidMinor).toBe(total);
    expect(row).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'PAID' });
  });

  it('counts a provider callback once when it is delivered several times at once', async () => {
    providers.register(fakeCard);
    await cardConfig();
    const { who, orderId, total } = await placed();
    const started = await onlinePayments.start(
      tenant,
      who,
      orderId,
      { idempotencyKey: keyOf('c1') },
      'https://checkout.test/return',
      NOW,
    );
    const outcomes = await Promise.allSettled(
      [1, 2, 3].map(() =>
        onlinePayments.complete(
          brandId,
          'CCAVENUE',
          callback(started.reference, 'paid', total),
          NOW,
        ),
      ),
    );
    const done = outcomes.flatMap((o) => (o.status === 'fulfilled' ? [o.value.outcome] : []));
    expect(done.filter((o) => o === 'PAID')).toHaveLength(1);
    expect((await orderRow(orderId)).payment?.paidMinor).toBe(total);
    expect(await stockRow()).toMatchObject({ onHand: 4, reserved: 0 });
  });

  // ------------------------------------------------- repricing amendments (Phase 6 step 6.5)

  describe('repricing an order that is waiting for payment', () => {
    const create = (key: string) =>
      manual.create(
        staff('orders.create'),
        brandId,
        manualOrderSchema.parse({
          marketId,
          source: 'WHATSAPP',
          contact: { name: 'Sara Test', email: 'sara@example.test', phone: '+971500000000' },
          recipient: { name: 'Lina Test', phone: '+971500000001' },
          address: { areaId: areaOk, line1: 'Villa 1, Test Street' },
          delivery: { date: WED, slotId: slotRoomy },
          lines: [{ productId: product, quantity: 1, options: [], addOns: [], bundleChoices: [] }],
          idempotencyKey: keyOf(key),
        }),
        NOW,
      );
    const editor = () => staff('orders.view', 'orders.edit');
    const change = (quantity: number, over: Record<string, unknown> = {}) =>
      repriceOrderSchema.parse({
        reason: 'Customer wants more',
        lines: [{ productId: product, quantity, options: [], addOns: [], bundleChoices: [] }],
        ...over,
      });
    const row = (id: string) =>
      scoped((tx) => tx.customerOrder.findUniqueOrThrow({ where: { id } }));

    it('prices the new lines again, moves the hold and records the revision', async () => {
      const { order } = await create('rp1');
      const actor = editor();
      const done = await repricing.reprice(actor, brandId, order.id, change(2), NOW);
      expect(done).toMatchObject({
        revision: 2,
        previousTotalMinor: 21500,
        priceEffectMinor: 20000,
        totals: { subtotalMinor: 40000, totalMinor: 41500 },
      });
      expect(await row(order.id)).toMatchObject({
        currentRevision: 2,
        subtotalMinor: 40000,
        totalMinor: 41500,
        status: 'PENDING_PAYMENT',
      });
      const lines = await scoped((tx) =>
        tx.orderLine.findMany({ where: { orderId: order.id }, orderBy: { revision: 'asc' } }),
      );
      expect(lines.map((l) => [l.revision, l.quantity])).toEqual([
        [1, 1],
        [2, 2],
      ]);
      expect((await stockRow()).reserved).toBe(2);
      expect(await booked(slotRoomy)).toBe(1);
      const revision = await scoped((tx) =>
        tx.orderRevision.findFirstOrThrow({ where: { orderId: order.id, revision: 2 } }),
      );
      expect(revision).toMatchObject({
        reason: 'Customer wants more',
        priceEffectMinor: 20000,
        staffId: actor.staffId,
      });
      const audit = await scoped((tx) =>
        tx.auditLog.findMany({ where: { action: 'order.reprice', targetId: order.id } }),
      );
      expect(audit).toHaveLength(1);
    });

    it('moves the delivery slot together with the hold', async () => {
      const { order } = await create('rp2');
      await repricing.reprice(
        editor(),
        brandId,
        order.id,
        change(1, { delivery: { date: WED, slotId: slotTight } }),
        NOW,
      );
      expect(await row(order.id)).toMatchObject({ slotId: slotTight, currentRevision: 2 });
      expect(await booked(slotRoomy)).toBe(0);
      expect(await booked(slotTight)).toBe(1);
      expect((await stockRow()).reserved).toBe(1);
    });

    it('keeps the old order and hold when the new lines cannot be supplied', async () => {
      const { order } = await create('rp3');
      expect(await code(repricing.reprice(editor(), brandId, order.id, change(50), NOW))).not.toBe(
        'OK',
      );
      expect(await row(order.id)).toMatchObject({ currentRevision: 1, totalMinor: 21500 });
      expect((await stockRow()).reserved).toBe(1);
      expect(await booked(slotRoomy)).toBe(1);
    });

    it('refuses an order that already has a payment, and leaves everything as it was', async () => {
      const { order } = await create('rp4');
      await saveConfig({ provider: 'MANUAL', codZoneIds: [] });
      await payments.recordManual(
        finance(),
        brandId,
        order.id,
        {
          amountMinor: 21500,
          method: 'BANK_TRANSFER' as const,
          reference: 'TRX-rp4',
          idempotencyKey: keyOf('rp4pay'),
        },
        NOW,
      );
      expect(await code(repricing.reprice(editor(), brandId, order.id, change(2), NOW))).toBe(
        'ORDER_STATE_CONFLICT',
      );
      expect(await row(order.id)).toMatchObject({ currentRevision: 1, totalMinor: 21500 });
      expect(await stockRow()).toMatchObject({ onHand: 4, reserved: 0 });
    });

    it('checks permission and scope', async () => {
      const { order } = await create('rp5');
      expect(
        await code(repricing.reprice(staff('orders.view'), brandId, order.id, change(2), NOW)),
      ).toBe('FORBIDDEN');
      const elsewhere = editor();
      elsewhere.grants = [
        {
          ...(elsewhere.grants[0] as (typeof elsewhere.grants)[0]),
          scope: { brandId: methodNext },
        },
      ];
      expect(await code(repricing.reprice(elsewhere, brandId, order.id, change(2), NOW))).toBe(
        'FORBIDDEN',
      );
      expect(await row(order.id)).toMatchObject({ currentRevision: 1 });
      expect((await stockRow()).reserved).toBe(1);
    });
  });

  describe('over HTTP', () => {
    const host = 'checkout.test';
    const call = (
      method: 'get' | 'post',
      path: string,
      opts: { host?: string; origin?: string | null; cookie?: string; body?: object } = {},
    ) => {
      const h = opts.host ?? host;
      let req = request(app.getHttpServer())[method](`/api/v1${path}`).set('Host', h);
      const origin = opts.origin === undefined ? `http://${h}` : opts.origin;
      if (origin) req = req.set('Origin', origin);
      if (opts.cookie) req = req.set('Cookie', `matilda_cart=${opts.cookie}`);
      return opts.body ? req.send(opts.body) : req;
    };

    it('lets only the visitor who owns the order choose its payment, on its own brand and origin', async () => {
      await saveConfig();
      const { who, orderId } = await placed();
      const path = `/checkout/orders/${orderId}/payment/cod`;
      const token = who.guestToken as string;

      expect((await call('post', path, { host: 'nowhere.test' })).status).toBe(404);
      expect([401, 404]).toContain((await call('post', path)).status);
      expect((await call('post', path, { cookie: token, origin: null })).status).toBe(403);
      expect((await call('post', path, { cookie: token, origin: 'http://evil.test' })).status).toBe(
        403,
      );
      const stranger = await call('post', path, { cookie: 'someone-else-entirely' });
      expect(stranger.status).toBe(404);
      expect(await orderRow(orderId)).toMatchObject({ paymentStatus: 'UNPAID' });

      // Another brand's host never sees this brand's order, even with the right cookie.
      await scoped(async (tx) => {
        const other = await tx.brand.create({ data: { slug: 'other', name: 'Other' } });
        await tx.brandDomain.create({ data: { brandId: other.id, hostname: 'other.test' } });
      });
      app.get(TenantResolver).invalidateAll();
      const crossed = await call('post', path, { host: 'other.test', cookie: token });
      expect([401, 404]).toContain(crossed.status);
      expect(await orderRow(orderId)).toMatchObject({ paymentStatus: 'UNPAID' });

      const ok = await call('post', path, { cookie: token }).expect(200);
      expect(ok.body.order).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'COD_PENDING' });
      expect(ok.headers['cache-control']).toContain('no-store');
    });

    it('notes the consent in force when an order is placed', async () => {
      const { who, orderId } = await placed();
      const choice = await call('post', '/consent', {
        body: { analytics: true, marketing: false, policyVersion: '1' },
      }).expect(200);
      // The order itself is covered above; here only what the route does with the header.
      const answer: unknown = { replayed: false, order: { id: orderId } };
      const place = jest.spyOn(checkout, 'placeOrder').mockResolvedValue(answer as never);
      try {
        await call('post', '/checkout/orders', {
          cookie: who.guestToken as string,
          body: placeBody(keyOf('consent'), 100),
        })
          .set('X-Consent-Visitor', choice.body.visitorId as string)
          .expect(201);
      } finally {
        place.mockRestore();
      }
      const noted = await scoped((tx) =>
        tx.orderConsent.findMany({ where: { orderId }, include: { consentRecord: true } }),
      );
      expect(noted).toHaveLength(1);
      expect(noted[0]!.consentRecord).toMatchObject({ analytics: true, marketing: false });
    });

    it('answers 401 to the staff routes without a session', async () => {
      const base = `/admin/brands/${brandId}`;
      for (const [method, path] of [
        ['get', `${base}/orders`],
        ['get', `${base}/orders/${methodNext}`],
        ['get', `${base}/payment-configs`],
        ['post', `${base}/payment-configs`],
        ['post', `${base}/orders/${methodNext}/payments/manual`],
      ] as const) {
        const res = await call(method, path, { origin: null });
        expect([401, 403]).toContain(res.status);
        expect(JSON.stringify(res.body)).not.toMatch(/credential|workingKey/i);
      }
    });
  });
});
