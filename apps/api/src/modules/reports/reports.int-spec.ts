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
import type { Scope } from '../iam/authorization/scope';
import { MoneyReportsService } from './money-reports.service';
import { DailySummaryService } from './daily-summary.service';
import { OperationsReportsService } from './operations-reports.service';
import { SalesAnalyticsService } from './sales-analytics.service';
import { AuthorizationService } from '../iam/authorization/authorization.service';
import { MEDIA_STORAGE, type MediaStorage } from '../catalog/media/storage';
import { ExportsService } from './exports.service';
import { AllBrandsReportsService } from './all-brands.service';

/**
 * Reports against a real database. Money reports (Phase 9 step 9.6): sales from confirmed orders
 * on their market-local day, money from the money record, what is still owed, tax from invoices and
 * branch cash days. Operations reports (step 9.7): trips on time, late and failed, riders, orders
 * and busy times, production. Each is limited to the branches the person reaches.
 */

const addr = JSON.stringify({ line1: '1 Test Street' });
const dubai = (offsetDays: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(
    new Date(Date.now() + offsetDays * 86_400_000),
  );

describe('reports (database)', () => {
  let app: INestApplication;
  let operations: OperationsReportsService;
  let sales: SalesAnalyticsService;
  let rebuilt: { rows: number };
  let owner: Pool;
  let db: PrismaClient;
  let reports: MoneyReportsService;
  const ids = {
    brand: uuidv7(),
    other: uuidv7(),
    market: uuidv7(),
    branchA: uuidv7(),
    branchB: uuidv7(),
  };
  const D = dubai(-3);
  const P = dubai(-4);
  let seq = 0;
  let codOrder = '';
  let invoicedOrder = '';
  const rider = uuidv7();

  const staff = (permissions: string[], scope: Scope = { brandId: ids.brand }): AdminActor => ({
    staffId: uuidv7(),
    sessionId: uuidv7(),
    grants: [
      { assignmentId: uuidv7(), roleId: uuidv7(), permissions: new Set(permissions), scope },
    ],
  });
  const viewer = () => staff(['finance.view']);
  const branchViewer = () => staff(['finance.view'], { brandId: ids.brand, branchId: ids.branchA });
  const period = (from: string, to = from, extra: Partial<ReportFilter> = {}): ReportFilter => ({
    from,
    to,
    groupBy: 'day',
    compare: 'none',
    ...extra,
  });
  const code = (p: Promise<unknown>) =>
    p.then(
      () => 'OK',
      (e: { code?: string }) => e.code ?? 'ERROR',
    );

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

  /**
   * An order placed and confirmed at noon (Dubai) of `day`, at `branchId`. A placed order is frozen,
   * so one with a trip is given its delivery day (slot 10:00 to 14:00) here.
   */
  async function order(
    branchId: string,
    day: string,
    totalMinor: number,
    taxMinor: number,
    options: { cancelled?: boolean; cod?: boolean; deliveryDay?: string } = {},
  ) {
    const id = uuidv7();
    seq += 1;
    await asPlatform(async (c) => {
      await c.query(
        `INSERT INTO customer_order (id, brand_id, market_id, number, currency_code, subtotal_minor, discount_minor,
           delivery_fee_minor, tax_minor, total_minor, tax_inclusive, guest_email, guest_phone, contact_name,
           contact_email, contact_phone, recipient_name, recipient_phone, delivery_address, idempotency_key,
           payment_provider, placed_at, delivery_date, slot_start, slot_end, updated_at)
         VALUES ($1,$2,$3,$4,'AED',$5,0,0,$6,$5,true,'g@example.test','+971500000000','Test Buyer',
           'g@example.test','+971500000000','Test Recipient','+971500000001',$7,$8,$9,
           ($10::date + time '12:00') AT TIME ZONE 'Asia/Dubai', $11::date, $12::time, $13::time, now())`,
        [
          id,
          ids.brand,
          ids.market,
          `MR-${String(seq).padStart(6, '0')}`,
          totalMinor,
          taxMinor,
          addr,
          `idem-${id}`,
          options.cod ? 'COD' : 'MANUAL',
          day,
          options.deliveryDay ?? null,
          options.deliveryDay ? '10:00' : null,
          options.deliveryDay ? '14:00' : null,
        ],
      );
      await c.query(
        `INSERT INTO order_line (id, brand_id, order_id, position, kind, name, quantity, unit_minor, discount_minor, tax_minor, total_minor)
         VALUES ($1,$2,$3,1,'PRODUCT','{"en":"Test"}',1,$4,0,$5,$4)`,
        [uuidv7(), ids.brand, id, totalMinor, taxMinor],
      );
      await c.query(
        `UPDATE customer_order SET status = 'PENDING_PAYMENT', branch_id = $2 WHERE id = $1`,
        [id, branchId],
      );
      await c.query(
        `UPDATE customer_order SET status = 'CONFIRMED',
           confirmed_at = ($2::date + time '12:00') AT TIME ZONE 'Asia/Dubai',
           payment_status = $3 WHERE id = $1`,
        [id, day, options.cod ? 'COD_PENDING' : 'UNPAID'],
      );
      if (options.cod) {
        const config = uuidv7();
        await c.query(
          `INSERT INTO payment_config (id, brand_id, market_id, provider, version, status, display_name, enabled_methods, cod_zone_ids)
           VALUES ($1,$2,$3,'COD',$4,'INACTIVE','{"en":"Cash"}','{cash}','{}')`,
          [config, ids.brand, ids.market, seq],
        );
        await c.query(
          `INSERT INTO payment (id, brand_id, order_id, provider, config_id, config_version, currency_code, amount_minor, status, updated_at)
           VALUES ($1,$2,$3,'COD',$4,$5,'AED',$6,'COD_PENDING', now())`,
          [uuidv7(), ids.brand, id, config, seq, totalMinor],
        );
      }
      if (options.cancelled) {
        await c.query(
          `UPDATE customer_order SET status = 'CANCELLED', cancelled_at = now(), cancel_reason = 'Customer changed plans' WHERE id = $1`,
          [id],
        );
      }
    });
    return id;
  }

  /**
   * A trip of the order's rider on `day` (slot 10:00 to 14:00, Dubai), out at 11:00 and finished
   * at `finishedAt` (Dubai time): delivered, or failed with a reason.
   */
  async function trip(
    orderId: string,
    branchId: string,
    day: string,
    finishedAt: string,
    failureReason?: string,
  ) {
    await asPlatform(async (c) => {
      const assignment = uuidv7();
      await c.query(
        `INSERT INTO delivery_assignment (id, brand_id, order_id, branch_id, attempt, rider_staff_id, assigned_by_staff_id)
         VALUES ($1,$2,$3,$4,1,$5,$6)`,
        [assignment, ids.brand, orderId, branchId, rider, uuidv7()],
      );
      await c.query(`UPDATE customer_order SET fulfillment_status = 'ASSIGNED' WHERE id = $1`, [
        orderId,
      ]);
      await c.query(
        `UPDATE customer_order SET fulfillment_status = 'OUT_FOR_DELIVERY' WHERE id = $1`,
        [orderId],
      );
      await c.query(
        `UPDATE delivery_assignment SET status = 'OUT_FOR_DELIVERY',
           out_for_delivery_at = ($2::date + time '11:00') AT TIME ZONE 'Asia/Dubai' WHERE id = $1`,
        [assignment, day],
      );
      await c.query(`UPDATE customer_order SET fulfillment_status = $2 WHERE id = $1`, [
        orderId,
        failureReason ? 'FAILED_DELIVERY' : 'DELIVERED',
      ]);
      await c.query(
        `UPDATE delivery_assignment SET status = $2, failure_reason = $3,
           finished_at = ($4::date + $5::time) AT TIME ZONE 'Asia/Dubai' WHERE id = $1`,
        [
          assignment,
          failureReason ? 'FAILED' : 'DELIVERED',
          failureReason ?? null,
          day,
          finishedAt,
        ],
      );
    });
  }

  /** Money straight into the record at noon (Dubai) of `day`. */
  const entry = (branchId: string, day: string, method: string, amountMinor: number) =>
    asPlatform(async (c) => {
      await c.query(
        `INSERT INTO finance_entry (id, brand_id, market_id, branch_id, currency_code, kind, method, amount_minor, occurred_at, source_key)
         VALUES ($1,$2,$3,$4,'AED',$5,$6,$7,($8::date + time '12:00') AT TIME ZONE 'Asia/Dubai',$9)`,
        [
          uuidv7(),
          ids.brand,
          ids.market,
          branchId,
          amountMinor > 0 ? 'RECEIPT' : 'REFUND',
          method,
          amountMinor,
          day,
          `test:${uuidv7()}`,
        ],
      );
    });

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
        `INSERT INTO brand (id, slug, name, status, updated_at) VALUES ($1,'mr-a','Reports A','ACTIVE', now()), ($2,'mr-b','Reports B','ACTIVE', now())`,
        [ids.brand, ids.other],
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
          [branch, `mr-${branch}`, ae],
        );
        await c.query(
          `INSERT INTO branch_market (branch_id, market_id, country_id) VALUES ($1,$2,$3)`,
          [branch, ids.market, ae],
        );
      }
    });

    // Day D: two sales and one cancelled order; the day before: one sale.
    invoicedOrder = await order(ids.branchA, D, 1000, 48, { deliveryDay: D });
    await order(ids.branchB, D, 2000, 95);
    await order(ids.branchA, D, 500, 24, { cancelled: true });
    await order(ids.branchA, P, 700, 33);
    codOrder = await order(ids.branchA, D, 1200, 57, { cod: true });
    // Trips due on day D (slot until 14:00): on time at A, late at B, and one failed at A.
    await trip(invoicedOrder, ids.branchA, D, '13:30');
    await trip(await order(ids.branchB, P, 300, 14, { deliveryDay: D }), ids.branchB, D, '15:10');
    await trip(
      await order(ids.branchA, P, 400, 19, { deliveryDay: D }),
      ids.branchA,
      D,
      '12:00',
      'No answer at door',
    );
    // Money on day D: cash and a refund at A, a card machine payment at B.
    await entry(ids.branchA, D, 'CASH', 1000);
    await entry(ids.branchA, D, 'CASH', -300);
    await entry(ids.branchB, D, 'CARD_MACHINE', 2000);
    // An invoice issued at noon of day D.
    await asPlatform(async (c) => {
      await c.query(
        `INSERT INTO order_document (id, brand_id, market_id, order_id, kind, number, year, language, currency_code,
           totals, lines, seller, buyer, content_hash, issued_at)
         VALUES ($1,$2,$3,$4,'INVOICE','INV-MR-2026-000001',2026,'en','AED',$5,'[]','{}','{}',$6,
           ($7::date + time '12:00') AT TIME ZONE 'Asia/Dubai')`,
        [
          uuidv7(),
          ids.brand,
          ids.market,
          invoicedOrder,
          JSON.stringify({ currency: 'AED', totalMinor: 1000, taxMinor: 48 }),
          'a'.repeat(64),
          D,
        ],
      );
    });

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
    reports = app.get(MoneyReportsService);
    operations = app.get(OperationsReportsService);
    sales = app.get(SalesAnalyticsService);
    // Days D and P have ended: reports read them from the daily summary, so build it first.
    rebuilt = await app.get(DailySummaryService).rebuild(viewer(), ids.brand, { from: P, to: D });
  });

  afterAll(async () => {
    await app.close();
    await owner.query('TRUNCATE brand, branch, delivery_area CASCADE');
    await db.$disconnect();
    await owner.end();
  });

  it('sums confirmed orders on their day, keeps cancelled ones apart and compares', async () => {
    const report = await reports.salesSummary(
      viewer(),
      ids.brand,
      period(D, D, { compare: 'previous' }),
    );
    expect(report.totals).toEqual([
      expect.objectContaining({
        currencyCode: 'AED',
        orders: 3,
        totalMinor: 4200,
        taxMinor: 200,
        netSalesMinor: 4000,
        refundsMinor: 300,
        cancelledOrders: 1,
        cancelledTotalMinor: 500,
        averageOrderMinor: 1400,
      }),
    ]);
    expect(report.rows.map((r) => r.bucket)).toEqual([D]);
    expect(report.comparison).toMatchObject({
      from: P,
      to: P,
      totals: [expect.objectContaining({ orders: 3, totalMinor: 1400 })],
    });
  });

  it('shows a branch person only their branch', async () => {
    const report = await reports.salesSummary(branchViewer(), ids.brand, period(D));
    expect(report.totals[0]).toMatchObject({ orders: 2, totalMinor: 2200, cancelledOrders: 1 });
    const filtered = await reports.salesSummary(
      branchViewer(),
      ids.brand,
      period(D, D, { branchId: ids.branchB }),
    );
    expect(filtered.totals).toEqual([]);
  });

  it('splits money received by method and branch', async () => {
    const report = await reports.moneyReceived(viewer(), ids.brand, period(D));
    expect(report.byMethod).toEqual([
      expect.objectContaining({ method: 'CARD_MACHINE', receivedMinor: 2000, netMinor: 2000 }),
      expect.objectContaining({
        method: 'CASH',
        receivedMinor: 1000,
        refundedMinor: 300,
        netMinor: 700,
      }),
    ]);
    expect(report.totals).toEqual([
      expect.objectContaining({ currencyCode: 'AED', netMinor: 2700, entries: 3 }),
    ]);
    const mine = await reports.moneyReceived(branchViewer(), ids.brand, period(D));
    expect(mine.byBranch.map((b) => b.branchId)).toEqual([ids.branchA]);
  });

  it('lists cash on delivery still to collect', async () => {
    const report = await reports.outstanding(viewer(), ids.brand, period(D));
    expect(report.summary).toEqual([
      { currencyCode: 'AED', kind: 'CASH_TO_COLLECT', orders: 1, owedMinor: 1200 },
    ]);
    expect(report.orders.map((o) => o.orderId)).toEqual([codOrder]);
  });

  it('takes tax from the invoices issued in the period', async () => {
    const report = await reports.tax(viewer(), ids.brand, period(D));
    expect(report.totals).toEqual([
      expect.objectContaining({
        currencyCode: 'AED',
        invoices: 1,
        salesExclTaxMinor: 952,
        taxOnInvoicesMinor: 48,
        netTaxMinor: 48,
      }),
    ]);
  });

  it('lists branch days with cash that are not closed yet', async () => {
    const report = await reports.cashDays(viewer(), ids.brand, period(D));
    expect(report.daysNotClosed).toEqual([
      { branchId: ids.branchA, day: D, currencyCode: 'AED', cashNetMinor: 700, entries: 2 },
    ]);
    expect(report.branches).toEqual([
      expect.objectContaining({ branchId: ids.branchA, daysNotClosed: 1 }),
    ]);
  });

  it('needs finance.view over this brand', async () => {
    expect(await code(reports.salesSummary(staff(['reports.view']), ids.brand, period(D)))).toBe(
      'FORBIDDEN',
    );
    const elsewhere = staff(['finance.view'], { brandId: ids.other });
    expect(await code(reports.tax(elsewhere, ids.brand, period(D)))).toBe('FORBIDDEN');
  });

  describe('operations (step 9.7)', () => {
    const ops = () => staff(['reports.view']);

    it('counts trips on time inside the slot, late after it, and failed with reasons', async () => {
      const report = await operations.deliveries(ops(), ids.brand, period(D));
      expect(report.totals).toEqual({
        trips: 3,
        delivered: 2,
        onTime: 1,
        late: 1,
        failed: 1,
        averageMinutesOut: 200, // 150 and 250 minutes out
      });
      expect(report.failureReasons).toEqual([{ reason: 'No answer at door', count: 1 }]);
      expect(report.byBranch.find((b) => b.branchId === ids.branchA)).toMatchObject({
        trips: 2,
        onTime: 1,
        failed: 1,
      });
      const mine = await operations.deliveries(
        staff(['reports.view'], { brandId: ids.brand, branchId: ids.branchA }),
        ids.brand,
        period(D),
      );
      expect(mine.totals.trips).toBe(2);
    });

    it('sums each rider’s trips', async () => {
      const report = await operations.riders(ops(), ids.brand, period(D));
      expect(report.riders).toEqual([
        expect.objectContaining({ riderStaffId: rider, trips: 3, failed: 1, cashHeld: [] }),
      ]);
    });

    it('counts orders by status, cancellations and busy hours', async () => {
      const report = await operations.orders(ops(), ids.brand, period(D));
      expect(report.totals).toEqual({ orders: 4, cancelled: 1 });
      expect(report.cancelReasons).toEqual([{ reason: 'Customer changed plans', count: 1 }]);
      expect(report.busyTimes).toEqual([
        { weekday: new Date(`${D}T00:00:00Z`).getUTCDay(), hour: 12, orders: 4 },
      ]);
      expect(report.slots).toEqual([]);
    });

    it('reports production times (none recorded here)', async () => {
      const report = await operations.production(ops(), ids.brand, period(D));
      expect(report.totals).toMatchObject({ tasks: 0, averageMinutesWaiting: 0 });
    });

    it('needs reports.view; finance.view alone is not enough', async () => {
      expect(await code(operations.orders(viewer(), ids.brand, period(D)))).toBe('FORBIDDEN');
    });
  });

  describe('sales analytics and the daily summary (step 9.8)', () => {
    const analyst = () => staff(['reports.view']);

    it('builds summary rows for ended days, and rebuilding replaces them', async () => {
      expect(rebuilt.rows).toBeGreaterThan(0);
      const again = await app.get(DailySummaryService).rebuild(viewer(), ids.brand, {
        from: P,
        to: D,
      });
      expect(again.rows).toBe(rebuilt.rows);
      const today = dubai(0);
      const none = await app
        .get(DailySummaryService)
        .rebuild(viewer(), ids.brand, { from: today, to: today });
      expect(none.rows).toBe(0); // today is never stored; reports read it live
    });

    it('works out average order value and items per order', async () => {
      const report = await sales.orderValue(analyst(), ids.brand, period(D));
      expect(report.totals).toEqual([
        expect.objectContaining({
          currencyCode: 'AED',
          orders: 3,
          items: 3,
          totalMinor: 4200,
          averageOrderMinor: 1400,
          itemsPerOrder: 1,
        }),
      ]);
      expect(report.bySource.map((s) => s.source)).toEqual(['WEBSITE']);
    });

    it('ranks what sold', async () => {
      const report = await sales.products(analyst(), ids.brand, period(D));
      expect(report.products).toEqual([
        expect.objectContaining({ name: 'Test', quantity: 3, orders: 3, salesMinor: 4200 }),
      ]);
      expect(report.sizes).toEqual([]);
      expect(report.extras).toEqual([]);
    });

    it('tells new from returning customers and shows names only with customers.view', async () => {
      // Every test order has the same guest email; the day-P orders came first.
      const report = await sales.customers(analyst(), ids.brand, period(D));
      expect(report.totals).toEqual({
        orders: 3,
        newCustomerOrders: 0,
        returningOrders: 3,
        customers: 1,
        repeatCustomers: 1,
      });
      expect(report.topCustomers).toEqual([
        expect.objectContaining({ guest: true, name: null, orders: 3, totalMinor: 4200 }),
      ]);
      const named = await sales.customers(
        staff(['reports.view', 'customers.view']),
        ids.brand,
        period(D),
      );
      expect(named.topCustomers[0]?.name).toBe('Test Buyer');
    });

    it('splits orders by channel and where shoppers came from', async () => {
      const report = await sales.channels(analyst(), ids.brand, period(D));
      expect(report.bySource).toEqual([
        expect.objectContaining({ source: 'WEBSITE', orders: 3, totalMinor: 4200 }),
      ]);
      expect(report.websiteOrigins).toEqual([
        { origin: null, currencyCode: 'AED', orders: 3, totalMinor: 4200 },
      ]);
      expect(report.promotions).toEqual([]);
    });
  });

  describe('exports (step 9.9)', () => {
    let exportsService: ExportsService;
    let storage: MediaStorage;
    const read = async (actor: AdminActor, id: string) =>
      (await exportsService.download(actor, ids.brand, id)).data.toString('utf8');
    // The file is built with the requester's permissions read from the database; these test
    // people exist only in memory, so their grants are handed over directly.
    const asRequester = (actor: AdminActor) =>
      jest.spyOn(app.get(AuthorizationService), 'loadGrants').mockResolvedValue([...actor.grants]);

    beforeAll(() => {
      exportsService = app.get(ExportsService);
      storage = app.get<MediaStorage>(MEDIA_STORAGE);
    });
    afterEach(() => jest.restoreAllMocks());

    it('builds a report as CSV for Excel, kept for the person who asked', async () => {
      const exporter = staff(['finance.view', 'finance.export']);
      asRequester(exporter);
      const job = await exportsService.request(exporter, ids.brand, {
        kind: 'sales-summary',
        filter: period(D),
        includePersonalData: false,
      });
      expect(job).toMatchObject({ status: 'READY', rowCount: 1 });
      const csv = await read(exporter, job.id);
      expect(csv.startsWith('﻿')).toBe(true);
      expect(csv).toContain('\r\n');
      expect(csv).toContain('42.00'); // 4200 minor units of AED, in dirhams
      const other = staff(['finance.view', 'finance.export']);
      expect(await code(exportsService.download(other, ids.brand, job.id))).toBe(
        'EXPORT_NOT_FOUND',
      );
      const listed = await exportsService.list(exporter, ids.brand);
      expect(listed.data[0]).toMatchObject({ id: job.id, downloadedAt: expect.any(String) });
    });

    it('needs the export permission and the right to read the report', async () => {
      const noExport = staff(['finance.view']);
      expect(
        await code(
          exportsService.request(noExport, ids.brand, {
            kind: 'tax',
            filter: period(D),
            includePersonalData: false,
          }),
        ),
      ).toBe('FORBIDDEN');
      const noView = staff(['finance.export', 'reports.view']);
      expect(
        await code(
          exportsService.request(noView, ids.brand, {
            kind: 'ledger',
            filter: period(D),
            includePersonalData: false,
          }),
        ),
      ).toBe('FORBIDDEN');
    });

    it('puts customer details in the order list only when asked and allowed', async () => {
      const plain = staff(['orders.view', 'orders.export']);
      expect(
        await code(
          exportsService.request(plain, ids.brand, {
            kind: 'order-list',
            filter: period(D),
            includePersonalData: true,
          }),
        ),
      ).toBe('FORBIDDEN');
      asRequester(plain);
      const without = await exportsService.request(plain, ids.brand, {
        kind: 'order-list',
        filter: period(D),
        includePersonalData: false,
      });
      expect(without.status).toBe('READY');
      expect(await read(plain, without.id)).not.toContain('Test Buyer');

      const allowed = staff(['orders.view', 'orders.export', 'customers.view']);
      asRequester(allowed);
      const withDetails = await exportsService.request(allowed, ids.brand, {
        kind: 'order-list',
        filter: period(D),
        includePersonalData: true,
      });
      const csv = await read(allowed, withDetails.id);
      expect(csv).toContain('Test Buyer');
      expect(csv).toContain('1 Test Street');
    });

    it('lets only the branch a person may see into the money record export', async () => {
      const branchOnly = staff(['finance.view', 'finance.export'], {
        brandId: ids.brand,
        branchId: ids.branchA,
      });
      asRequester(branchOnly);
      const job = await exportsService.request(branchOnly, ids.brand, {
        kind: 'ledger',
        filter: period(P, D),
        includePersonalData: false,
      });
      const csv = await read(branchOnly, job.id);
      // Test branches are named after their codes.
      expect(csv).toContain(`mr-${ids.branchA}`);
      expect(csv).not.toContain(`mr-${ids.branchB}`);
    });

    it('keeps one brand’s exports and reports away from another brand', async () => {
      const exporter = staff(['finance.view', 'finance.export']);
      asRequester(exporter);
      const job = await exportsService.request(exporter, ids.brand, {
        kind: 'money-received',
        filter: period(D),
        includePersonalData: false,
      });
      const outsider = staff(['finance.view', 'finance.export', 'reports.view'], {
        brandId: ids.other,
      });
      expect(await code(exportsService.download(outsider, ids.brand, job.id))).toBe('FORBIDDEN');
      expect(await code(exportsService.download(outsider, ids.other, job.id))).toBe(
        'EXPORT_NOT_FOUND',
      );
      expect(await code(exportsService.list(outsider, ids.brand))).toBe('FORBIDDEN');
      expect(await code(sales.products(outsider, ids.brand, period(D)))).toBe('FORBIDDEN');
      const own = await sales.products(outsider, ids.other, period(D));
      expect(own.products).toEqual([]);
    });

    it('shows a report over every brand only to people who reach every brand whole', async () => {
      const allBrands = app.get(AllBrandsReportsService);
      const everywhere = staff(['finance.view'], {});
      const answer = await allBrands.report(everywhere, 'sales-summary', period(D));
      expect(answer.brands.map((b) => b.id)).toEqual(
        expect.arrayContaining([ids.brand, ids.other]),
      );
      expect(answer.byBrand).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ brand: 'Reports A', currencyCode: 'AED', orders: 3 }),
        ]),
      );
      const aed = answer.combined?.find((r) => r.currencyCode === 'AED');
      expect(Number(aed?.totalMinor)).toBeGreaterThanOrEqual(1400);
      // A brand, market or branch grant is not enough, even when it covers this brand.
      expect(await code(allBrands.report(viewer(), 'sales-summary', period(D)))).toBe('FORBIDDEN');
      const marketOnly = staff(['finance.view'], { marketId: ids.market });
      expect(await code(allBrands.report(marketOnly, 'sales-summary', period(D)))).toBe(
        'FORBIDDEN',
      );
      // Operations reports need reports.view over every brand, not finance.view.
      expect(await code(allBrands.report(everywhere, 'deliveries', period(D)))).toBe('FORBIDDEN');
    });

    it('stops a file when the permission was taken away before it was built', async () => {
      const exporter = staff(['finance.view', 'finance.export']);
      const id = uuidv7();
      await asPlatform(async (c) => {
        await c.query(
          `INSERT INTO export_job (id, brand_id, kind, filter, requested_by_staff_id)
           VALUES ($1, $2, 'tax', $3, $4)`,
          [id, ids.brand, JSON.stringify(period(D)), exporter.staffId],
        );
      });
      jest.spyOn(app.get(AuthorizationService), 'loadGrants').mockResolvedValue([]);
      const done = await exportsService.build(id);
      expect(done).toMatchObject({ status: 'FAILED', fileKey: null });
    });

    it('removes files after 24 hours', async () => {
      const exporter = staff(['finance.view', 'finance.export']);
      asRequester(exporter);
      const job = await exportsService.request(exporter, ids.brand, {
        kind: 'refunds',
        filter: period(D),
        includePersonalData: false,
      });
      const later = new Date(Date.now() + 25 * 3_600_000);
      const swept = await exportsService.sweep(later);
      expect(swept.expired).toBeGreaterThanOrEqual(1);
      expect(await storage.get(`exports/${ids.brand}/${job.id}.csv`)).toBeNull();
      expect(await code(exportsService.download(exporter, ids.brand, job.id))).toBe(
        'EXPORT_NOT_READY',
      );
    });
  });
});
