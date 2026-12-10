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
import type { AdminActor } from '../admin/admin-common';
import { TenantResolver } from '../tenancy/tenant-resolver.service';
import { FeaturesService } from '../features/features.service';
import { ReviewsService } from './reviews.service';

const PLATFORM = { brandIds: [], platform: true } as const;

describe('Product reviews (service + HTTP + database)', () => {
  let app: INestApplication;
  let owner: Pool;
  let db: PrismaClient;
  let reviews: ReviewsService;
  const id = {
    brandA: '',
    brandB: '',
    market: '',
    product: '',
    productB: '',
    buyer: '',
    other: '',
  };
  let counter = 0;

  const asPlatform = <T>(fn: (tx: Parameters<Parameters<typeof withScope>[2]>[0]) => Promise<T>) =>
    withScope(db, PLATFORM, fn);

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
    reviews = app.get(ReviewsService);
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
    await owner.end();
  });

  beforeEach(async () => {
    await owner.query('TRUNCATE customer, staff_user, brand, role, auth_attempt CASCADE');
    await resetAuditLog(owner);
    await seed(db, 'reference');
    app.get(TenantResolver).invalidateAll();
    const ae = await db.country.findUniqueOrThrow({ where: { iso2: 'AE' } });
    await asPlatform(async (tx) => {
      const a = await tx.brand.create({ data: { slug: 'alpha', name: 'Alpha' } });
      const b = await tx.brand.create({ data: { slug: 'beta', name: 'Beta' } });
      const m = await tx.market.create({
        data: {
          brandId: a.id,
          countryId: ae.id,
          code: 'ae',
          timezone: 'Asia/Dubai',
          status: 'ACTIVE',
        },
      });
      await tx.marketCurrency.create({
        data: { marketId: m.id, currencyCode: 'AED', isDefault: true },
      });
      await tx.marketLanguage.create({
        data: { marketId: m.id, languageCode: 'en', isDefault: true, sortOrder: 0 },
      });
      await tx.brandDomain.create({
        data: { brandId: a.id, hostname: 'alpha.test', marketId: m.id, isPrimary: true },
      });
      await tx.brandDomain.create({
        data: { brandId: b.id, hostname: 'beta.test', isPrimary: true },
      });
      const product = async (brandId: string, name: string) => {
        const p = await tx.product.create({
          data: {
            brandId,
            type: 'SIMPLE',
            status: 'PUBLISHED',
            translations: {
              create: [{ language: 'en', name, slug: `${name.toLowerCase()}-${++counter}` }],
            },
          },
        });
        return p.id;
      };
      const customer = async (brandId: string, fullName: string) =>
        (
          await tx.customer.create({
            data: {
              brandId,
              email: `c${++counter}@example.test`,
              passwordHash: 'fixture-no-login',
              fullName,
            },
          })
        ).id;
      id.brandA = a.id;
      id.brandB = b.id;
      id.market = m.id;
      id.product = await product(a.id, 'Roses');
      id.productB = await product(b.id, 'Tulips');
      id.buyer = await customer(a.id, 'Sara Ahmed Khan');
      id.other = await customer(a.id, 'Omar Ali');
    });
  });

  /** An order of the buyer that includes the product, in the given state. */
  const order = (customerId: string, productId: string, delivered: boolean) =>
    asPlatform(async (tx) => {
      const n = ++counter;
      const row = await tx.customerOrder.create({
        data: {
          brandId: id.brandA,
          marketId: id.market,
          customerId,
          number: `RV-${String(n).padStart(6, '0')}`,
          currencyCode: 'AED',
          subtotalMinor: 100,
          discountMinor: 0,
          deliveryFeeMinor: 0,
          taxMinor: 0,
          totalMinor: 100,
          taxInclusive: true,
          contactName: 'Buyer',
          contactEmail: 'buyer@example.test',
          contactPhone: '+971 50 000 0000',
          recipientName: 'Friend',
          recipientPhone: '+971500000001',
          deliveryAddress: { line1: '1 Test Street' },
          idempotencyKey: `review-${n}-${Date.now()}`,
        },
      });
      await tx.orderLine.create({
        data: {
          brandId: id.brandA,
          orderId: row.id,
          position: 1,
          kind: 'PRODUCT',
          productId,
          name: { en: 'Roses' },
          quantity: 1,
          unitMinor: 100,
          discountMinor: 0,
          taxMinor: 0,
          totalMinor: 100,
        },
      });
      if (delivered) {
        await tx.customerOrder.update({
          where: { id: row.id },
          data: { status: 'PENDING_PAYMENT' },
        });
        await tx.customerOrder.update({
          where: { id: row.id },
          data: { status: 'CONFIRMED', confirmedAt: new Date() },
        });
        for (const step of ['ASSIGNED', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const) {
          await tx.customerOrder.update({
            where: { id: row.id },
            data: { fulfillmentStatus: step },
          });
        }
      }
      return row.id;
    });

  const staff = (permissions: string[]): AdminActor => ({
    staffId: '00000000-0000-7000-8000-000000000001',
    sessionId: '00000000-0000-7000-8000-000000000002',
    grants: [
      {
        assignmentId: 'a',
        roleId: 'r',
        permissions: new Set(permissions),
        scope: { brandId: id.brandA },
      },
    ],
  });

  const write = (customerId = id.buyer, over: object = {}) =>
    reviews.create(id.brandA, customerId, {
      productId: id.product,
      rating: 5,
      title: 'Lovely',
      body: 'Fresh and beautiful',
      language: 'en',
      ...over,
    });

  it('lets only a customer who received the product review it, once', async () => {
    expect(await reviews.mine(id.brandA, id.buyer, id.product)).toMatchObject({
      canReview: false,
      reason: 'NOT_PURCHASED',
    });
    await order(id.buyer, id.product, false); // placed but not delivered
    await expect(write()).rejects.toMatchObject({ status: 403 });
    await order(id.other, id.product, true); // someone else's delivered order
    await expect(write()).rejects.toMatchObject({ status: 403 });

    await order(id.buyer, id.product, true);
    expect(await reviews.mine(id.brandA, id.buyer, id.product)).toMatchObject({ canReview: true });
    const created = await write();
    expect(created.status).toBe('PENDING');
    await expect(write()).rejects.toMatchObject({ status: 409 });
    expect(await reviews.mine(id.brandA, id.buyer, id.product)).toMatchObject({
      reason: 'REVIEWED',
    });
  });

  it('shows only approved reviews, with a first name and initial', async () => {
    await order(id.buyer, id.product, true);
    const { id: reviewId } = await write(id.buyer, { rating: 4 });
    const none = await request(app.getHttpServer())
      .get(`/api/v1/catalog/products/${id.product}/reviews`)
      .set('Host', 'alpha.test');
    expect(none.body).toMatchObject({ count: 0, average: null, items: [] });

    await reviews.moderate(staff(['reviews.moderate']), id.brandA, reviewId, {
      status: 'APPROVED',
    });
    const shown = await request(app.getHttpServer())
      .get(`/api/v1/catalog/products/${id.product}/reviews`)
      .set('Host', 'alpha.test');
    expect(shown.body).toMatchObject({ count: 1, average: 4 });
    expect(shown.body.items[0]).toMatchObject({ displayName: 'Sara K.', rating: 4 });
    expect(JSON.stringify(shown.body)).not.toMatch(/example\.test|Ahmed|customer/i);

    await reviews.moderate(staff(['reviews.moderate']), id.brandA, reviewId, {
      status: 'REJECTED',
    });
    const hidden = await request(app.getHttpServer())
      .get(`/api/v1/catalog/products/${id.product}/reviews`)
      .set('Host', 'alpha.test');
    expect(hidden.body.count).toBe(0);
  });

  it('keeps brands apart and needs the right permission', async () => {
    await order(id.buyer, id.product, true);
    const { id: reviewId } = await write();
    await expect(
      reviews.moderate(staff(['reviews.view']), id.brandA, reviewId, { status: 'APPROVED' }),
    ).rejects.toMatchObject({ status: 403 });
    // another brand's host sees nothing, and its staff cannot reach the review
    const other = await request(app.getHttpServer())
      .get(`/api/v1/catalog/products/${id.product}/reviews`)
      .set('Host', 'beta.test');
    expect(other.body.count).toBe(0);
    await expect(
      reviews.create(id.brandB, id.buyer, {
        productId: id.productB,
        rating: 5,
        title: null,
        body: null,
        language: 'en',
      }),
    ).rejects.toBeDefined();
    const list = await reviews.list(staff(['reviews.view']), id.brandA, { page: 1 });
    expect(list).toMatchObject({ total: 1, pending: 1 });
    await expect(
      reviews.list(staff(['reviews.view']), id.brandB, { page: 1 }),
    ).rejects.toMatchObject({
      status: 403,
    });
  });

  it('lets a customer remove only their own review', async () => {
    await order(id.buyer, id.product, true);
    const { id: reviewId } = await write();
    await expect(reviews.removeMine(id.brandA, id.other, reviewId)).rejects.toMatchObject({
      status: 404,
    });
    await reviews.removeMine(id.brandA, id.buyer, reviewId);
    expect(await reviews.mine(id.brandA, id.buyer, id.product)).toMatchObject({ canReview: true });
  });

  it('stops showing and accepting reviews while the feature is switched off', async () => {
    await order(id.buyer, id.product, true);
    const { id: reviewId } = await write();
    await reviews.moderate(staff(['reviews.moderate']), id.brandA, reviewId, {
      status: 'APPROVED',
    });
    const features = app.get(FeaturesService);
    const manager = staff(['features.manage']);

    await features.save(manager, id.brandA, { features: [{ key: 'reviews', enabled: false }] });
    const hidden = await request(app.getHttpServer())
      .get(`/api/v1/catalog/products/${id.product}/reviews`)
      .set('Host', 'alpha.test');
    expect(hidden.body).toMatchObject({ count: 0, average: null, items: [] });
    expect(await reviews.mine(id.brandA, id.other, id.product)).toMatchObject({
      canReview: false,
      reason: 'DISABLED',
    });
    await expect(write(id.other)).rejects.toMatchObject({ status: 403 });
    const context = await request(app.getHttpServer())
      .get('/api/v1/storefront/context')
      .set('Host', 'alpha.test');
    expect(context.body.features).toMatchObject({ reviews: false, newsletter: true });

    // Switching it back on brings the approved review back; only features.manage may switch.
    await expect(
      features.save(staff(['reviews.view']), id.brandA, {
        features: [{ key: 'reviews', enabled: true }],
      }),
    ).rejects.toMatchObject({ status: 403 });
    await features.save(manager, id.brandA, { features: [{ key: 'reviews', enabled: true }] });
    const back = await request(app.getHttpServer())
      .get(`/api/v1/catalog/products/${id.product}/reviews`)
      .set('Host', 'alpha.test');
    expect(back.body.count).toBe(1);
  });
});
