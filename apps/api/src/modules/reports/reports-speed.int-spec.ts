import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import { PrismaPg } from '@prisma/adapter-pg';
import type { Pool, PoolClient } from 'pg';
import type { ReportFilter } from '@matilda/validation';
import { AppModule } from '../../app.module';
import { configureApp } from '../../app.setup';
import { seed } from '../../cli/seed';
import { loadEnv } from '../../config/env';
import { uuidv7 } from '../../common/ids/uuid7';
import { PrismaClient } from '../../generated/prisma/client';
import { createPool, testAppUrl, testOwnerUrl } from '../../test-support/test-db';
import type { AdminActor } from '../admin/admin-common';
import { DailySummaryService } from './daily-summary.service';
import { MoneyReportsService } from './money-reports.service';
import { OperationsReportsService } from './operations-reports.service';
import { SalesAnalyticsService } from './sales-analytics.service';

/**
 * Large-data speed check (Phase 9 step 9.12). Off by default because it writes many rows; run with
 * `REPORTS_SPEED=1 pnpm --filter @matilda/api test:int -- reports-speed`. It puts ORDERS confirmed
 * orders over 90 days in two branches, builds the daily summary, and checks that a 90-day report
 * answers within LIMIT_MS on a developer machine.
 */
const ORDERS = Number(process.env.REPORTS_SPEED_ORDERS ?? 50_000);
const LIMIT_MS = Number(process.env.REPORTS_SPEED_LIMIT_MS ?? 3_000);
const run = process.env.REPORTS_SPEED ? describe : describe.skip;

const dubai = (offsetDays: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(
    new Date(Date.now() + offsetDays * 86_400_000),
  );

run('reports with many orders (step 9.12)', () => {
  let app: INestApplication;
  let owner: Pool;
  let db: PrismaClient;
  const ids = { brand: uuidv7(), market: uuidv7(), branchA: uuidv7(), branchB: uuidv7() };
  const actor: AdminActor = {
    staffId: uuidv7(),
    sessionId: uuidv7(),
    grants: [
      {
        assignmentId: uuidv7(),
        roleId: uuidv7(),
        permissions: new Set(['finance.view', 'reports.view']),
        scope: { brandId: ids.brand },
      },
    ],
  };
  const filter: ReportFilter = {
    from: dubai(-90),
    to: dubai(-1),
    groupBy: 'week',
    compare: 'previous',
  };

  async function asPlatform(fn: (c: PoolClient) => Promise<void>) {
    const c = await owner.connect();
    try {
      await c.query('BEGIN');
      await c.query(`SELECT set_config('app.platform', 'on', true)`);
      await fn(c);
      await c.query('COMMIT');
    } catch (err) {
      await c.query('ROLLBACK');
      throw err;
    } finally {
      c.release();
    }
  }

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.LOG_LEVEL = 'silent';
    process.env.DATABASE_URL = testAppUrl();
    owner = createPool(testOwnerUrl());
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: testOwnerUrl() }) });
    await owner.query('TRUNCATE brand, branch, delivery_area CASCADE');
    await seed(db, 'reference');
    const ae = (await db.country.findFirstOrThrow({ where: { iso2: 'AE' } })).id;
    await asPlatform(async (c) => {
      await c.query(
        `INSERT INTO brand (id, slug, name, status, updated_at) VALUES ($1,'speed','Speed','ACTIVE', now())`,
        [ids.brand],
      );
      await c.query(
        `INSERT INTO market (id, brand_id, country_id, code, timezone, updated_at) VALUES ($1,$2,$3,'ae','Asia/Dubai', now())`,
        [ids.market, ids.brand, ae],
      );
      await c.query(
        `INSERT INTO market_currency (market_id, currency_code, is_default) VALUES ($1,'AED',true)`,
        [ids.market],
      );
      for (const branch of [ids.branchA, ids.branchB]) {
        await c.query(
          `INSERT INTO branch (id, code, name, country_id, timezone, updated_at) VALUES ($1,$2,$2,$3,'Asia/Dubai', now())`,
          [branch, `sp-${branch}`, ae],
        );
        await c.query(
          `INSERT INTO branch_market (branch_id, market_id, country_id) VALUES ($1,$2,$3)`,
          [branch, ids.market, ae],
        );
      }
      // Orders spread over the last 90 days, a few customers buying again. They are written as already
      // confirmed, with the per-order rules switched off for the load only: moving 50,000 orders
      // through their statuses took minutes and is not what is measured here.
      await c.query('ALTER TABLE customer_order DISABLE TRIGGER USER');
      await c.query('ALTER TABLE order_line DISABLE TRIGGER USER');
      await c.query(
        `INSERT INTO customer_order (id, brand_id, market_id, branch_id, number, currency_code, subtotal_minor,
           discount_minor, delivery_fee_minor, tax_minor, total_minor, tax_inclusive, guest_email, guest_phone,
           contact_name, contact_email, contact_phone, recipient_name, recipient_phone, delivery_address,
           idempotency_key, payment_provider, status, payment_status, placed_at, confirmed_at, updated_at)
         SELECT gen_random_uuid(), $1, $2, CASE WHEN g % 2 = 0 THEN $4::uuid ELSE $5::uuid END,
           'SP-' || lpad(g::text, 7, '0'), 'AED', 10000 + (g % 50) * 100, 0, 0,
           476, 10000 + (g % 50) * 100, true, 'buyer' || (g % 5000) || '@example.test', '+971500000000',
           'Test Buyer', 'buyer' || (g % 5000) || '@example.test', '+971500000000', 'Test Recipient',
           '+971500000001', '{"line1":"1 Test Street"}', 'speed-check-key-' || g, 'MANUAL',
           'CONFIRMED', 'UNPAID', t.at, t.at, now()
           FROM generate_series(1, $3::int) g
           CROSS JOIN LATERAL (
             SELECT now() - ((g % 90) + 1) * interval '1 day' - (g % 600) * interval '1 minute' AS at) t`,
        [ids.brand, ids.market, ORDERS, ids.branchA, ids.branchB],
      );
      await c.query(
        `INSERT INTO order_line (id, brand_id, order_id, position, kind, name, quantity, unit_minor, discount_minor, tax_minor, total_minor)
         SELECT gen_random_uuid(), brand_id, id, 1, 'PRODUCT', '{"en":"Test"}', 1, total_minor, 0, tax_minor, total_minor
           FROM customer_order WHERE brand_id = $1`,
        [ids.brand],
      );
      await c.query('ALTER TABLE customer_order ENABLE TRIGGER USER');
      await c.query('ALTER TABLE order_line ENABLE TRIGGER USER');
    });
    await owner.query('ANALYZE customer_order, order_line');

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
    const started = performance.now();
    await app
      .get(DailySummaryService)
      .rebuild(actor, ids.brand, { from: filter.from, to: filter.to });
    console.warn(
      `summary rebuild: ${Math.round(performance.now() - started)} ms for ${ORDERS} orders`,
    );
  }, 600_000);

  afterAll(async () => {
    await app.close();
    await owner.query('TRUNCATE brand, branch, delivery_area CASCADE');
    await db.$disconnect();
    await owner.end();
  });

  const timed = async (name: string, fn: () => Promise<unknown>) => {
    const started = performance.now();
    await fn();
    const ms = Math.round(performance.now() - started);
    // Shown in the test output so the numbers can be recorded in docs/PERFORMANCE.md.
    console.warn(`${name}: ${ms} ms for ${ORDERS} orders over 90 days`);
    expect(ms).toBeLessThan(LIMIT_MS);
  };

  it('answers the money, operations and sales reports quickly', async () => {
    const money = app.get(MoneyReportsService);
    const operations = app.get(OperationsReportsService);
    const sales = app.get(SalesAnalyticsService);
    await timed('sales summary', () => money.salesSummary(actor, ids.brand, filter));
    await timed('outstanding', () => money.outstanding(actor, ids.brand, filter));
    await timed('orders', () => operations.orders(actor, ids.brand, filter));
    await timed('products', () => sales.products(actor, ids.brand, filter));
    await timed('customers', () => sales.customers(actor, ids.brand, filter));
    await timed('order value', () => sales.orderValue(actor, ids.brand, filter));
  });
});
