import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import { PrismaPg } from '@prisma/adapter-pg';
import type { Pool } from 'pg';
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
import { CheckoutService } from './checkout.service';

/**
 * Checkout start (Phase 5 step 5.7) against a real database: the cart is priced, the delivery slot
 * is validated by the availability service, and stock and the slot are held at the slot's branch.
 * Time is fixed: Tuesday 2026-12-01 10:00 in Dubai.
 */

const platform = { brandIds: [], platform: true } as const;
const NOW = new Date('2026-12-01T06:00:00Z');
const WED = '2026-12-02';
const at = (hhmm: string) => new Date(`1970-01-01T${hhmm}:00Z`);

describe('checkout start (database)', () => {
  let app: INestApplication;
  let owner: Pool;
  let db: PrismaClient;
  let carts: CartService;
  let checkout: CheckoutService;
  let reservations: ReservationsService;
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
          body({ delivery: { date: '2026-12-03', slotId: slotRoomy } }),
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
});
