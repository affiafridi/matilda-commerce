import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import { PrismaPg } from '@prisma/adapter-pg';
import type { Pool } from 'pg';
import { AppModule } from '../../app.module';
import { configureApp } from '../../app.setup';
import { seed } from '../../cli/seed';
import { loadEnv } from '../../config/env';
import { uuidv7 } from '../../common/ids/uuid7';
import { withScope } from '../../database/scope';
import { PrismaClient } from '../../generated/prisma/client';
import { createPool, testAppUrl, testOwnerUrl } from '../../test-support/test-db';
import type { AdminActor } from '../admin/admin-common';
import type { Grant, Scope } from '../iam/authorization/scope';
import { OrderManagementService } from '../orders/order-management.service';
import { PaymentsService } from '../payments/payments.service';
import { CashService } from './cash.service';
import { DayCloseService } from './day-close.service';

/**
 * Cash on delivery from the door to the branch (Phase 9 step 9.4) against a real database: the
 * rider enters the cash when finishing the trip, a matching count records the payments and the
 * money record, a difference waits for someone else, a cancelled count goes back to the rider,
 * and cash a rider took is never recorded twice.
 */

const platform = { brandIds: [], platform: true } as const;
const addr = JSON.stringify({ line1: '1 Test Street' });

describe('cash on delivery (database)', () => {
  let app: INestApplication;
  let owner: Pool;
  let db: PrismaClient;
  let cash: CashService;
  let management: OrderManagementService;
  let payments: PaymentsService;
  let days: DayCloseService;
  const ids = { brand: uuidv7(), market: uuidv7(), branchA: uuidv7(), branchB: uuidv7() };
  const rider = uuidv7();
  let seq = 0;
  let version = 0;

  const scoped = <T>(fn: (tx: Parameters<Parameters<typeof withScope>[2]>[0]) => Promise<T>) =>
    withScope(db, platform, fn);
  const grant = (permissions: string[], scope: Scope = { brandId: ids.brand }): Grant => ({
    assignmentId: uuidv7(),
    roleId: uuidv7(),
    permissions: new Set(permissions),
    scope,
  });
  const staff = (permissions: string[], scope?: Scope): AdminActor => ({
    staffId: uuidv7(),
    sessionId: uuidv7(),
    grants: [grant(permissions, scope)],
  });
  const dispatcher = () => staff(['delivery.assign', 'delivery.update', 'orders.view']);
  const counter = () => staff(['finance.cash', 'finance.view']);
  const reconciler = () => staff(['finance.reconcile', 'finance.view']);
  const code = (p: Promise<unknown>) =>
    p.then(
      () => 'OK',
      (e: { code?: string }) => e.code ?? 'ERROR',
    );
  const key = () => `cash-test-${uuidv7()}`;

  /** A confirmed cash on delivery order of 1000 at the branch, out for delivery with the rider. */
  async function outForDelivery(branchId = ids.branchA) {
    const orderId = uuidv7();
    const assignmentId = uuidv7();
    seq += 1;
    version += 1;
    const c = await owner.connect();
    try {
      await c.query('BEGIN');
      await c.query(`SELECT set_config('app.platform', 'on', true)`);
      await c.query(
        `INSERT INTO customer_order (id, brand_id, market_id, number, currency_code, subtotal_minor, discount_minor,
           delivery_fee_minor, tax_minor, total_minor, tax_inclusive, guest_email, guest_phone, contact_name,
           contact_email, contact_phone, recipient_name, recipient_phone, delivery_address, idempotency_key,
           payment_provider, updated_at)
         VALUES ($1,$2,$3,$4,'AED',1000,0,0,48,1000,true,'g@example.test','+971500000000','Test Buyer',
           'g@example.test','+971500000000','Test Recipient','+971500000001',$5,$6,'COD', now())`,
        [
          orderId,
          ids.brand,
          ids.market,
          `CS-${String(seq).padStart(6, '0')}`,
          addr,
          `idem-${orderId}`,
        ],
      );
      await c.query(
        `INSERT INTO order_line (id, brand_id, order_id, position, kind, name, quantity, unit_minor, discount_minor, tax_minor, total_minor)
         VALUES ($1,$2,$3,1,'PRODUCT','{"en":"Test"}',2,500,0,48,1000)`,
        [uuidv7(), ids.brand, orderId],
      );
      await c.query(
        `UPDATE customer_order SET status = 'PENDING_PAYMENT', branch_id = $2 WHERE id = $1`,
        [orderId, branchId],
      );
      await c.query(
        `UPDATE customer_order SET status = 'CONFIRMED', confirmed_at = now(), payment_status = 'COD_PENDING' WHERE id = $1`,
        [orderId],
      );
      const config = uuidv7();
      await c.query(
        `INSERT INTO payment_config (id, brand_id, market_id, provider, version, status, display_name, enabled_methods, cod_zone_ids)
         VALUES ($1,$2,$3,'COD',$4,'INACTIVE','{"en":"Cash"}','{cash}','{}')`,
        [config, ids.brand, ids.market, version],
      );
      await c.query(
        `INSERT INTO payment (id, brand_id, order_id, provider, config_id, config_version, currency_code, amount_minor, status, updated_at)
         VALUES ($1,$2,$3,'COD',$4,$5,'AED',1000,'COD_PENDING', now())`,
        [uuidv7(), ids.brand, orderId, config, version],
      );
      await c.query(
        `INSERT INTO delivery_assignment (id, brand_id, order_id, branch_id, attempt, rider_staff_id, assigned_by_staff_id)
         VALUES ($1,$2,$3,$4,1,$5,$6)`,
        [assignmentId, ids.brand, orderId, branchId, rider, uuidv7()],
      );
      await c.query(`UPDATE customer_order SET fulfillment_status = 'ASSIGNED' WHERE id = $1`, [
        orderId,
      ]);
      await c.query(
        `UPDATE customer_order SET fulfillment_status = 'OUT_FOR_DELIVERY' WHERE id = $1`,
        [orderId],
      );
      await c.query(
        `UPDATE delivery_assignment SET status = 'OUT_FOR_DELIVERY', out_for_delivery_at = now() WHERE id = $1`,
        [assignmentId],
      );
      await c.query('COMMIT');
    } catch (err) {
      await c.query('ROLLBACK');
      throw err;
    } finally {
      c.release();
    }
    return { orderId, assignmentId, branchId };
  }

  /** Out for delivery, then delivered with the cash the rider says they took. */
  async function delivered(amountMinor = 1000, reason?: string, branchId = ids.branchA) {
    const trip = await outForDelivery(branchId);
    await management.updateDelivery(dispatcher(), ids.brand, trip.orderId, trip.assignmentId, {
      status: 'DELIVERED',
      cash: { amountMinor, ...(reason ? { reason } : {}) },
    });
    const collection = await scoped((tx) =>
      tx.cashCollection.findFirstOrThrow({ where: { orderId: trip.orderId } }),
    );
    return { ...trip, collectionId: collection.id };
  }

  const countCash = (actor: AdminActor, collectionIds: string[], countedMinor: number) =>
    cash.count(actor, ids.brand, {
      branchId: ids.branchA,
      riderStaffId: rider,
      collectionIds,
      countedMinor,
      idempotencyKey: key(),
    });
  const orderOf = (id: string) =>
    scoped((tx) =>
      tx.customerOrder.findUniqueOrThrow({ where: { id }, include: { payment: true } }),
    );
  const entriesOf = (orderId: string) =>
    scoped((tx) => tx.financeEntry.findMany({ where: { orderId } }));

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.LOG_LEVEL = 'silent';
    process.env.DATABASE_URL = testAppUrl();
    owner = createPool(testOwnerUrl());
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: testOwnerUrl() }) });
    await owner.query('TRUNCATE brand, branch, delivery_area CASCADE');
    await seed(db, 'reference');
    const ae = (await db.country.findFirstOrThrow({ where: { iso2: 'AE' } })).id;
    const c = await owner.connect();
    try {
      await c.query('BEGIN');
      await c.query(`SELECT set_config('app.platform', 'on', true)`);
      await c.query(
        `INSERT INTO brand (id, slug, name, status, updated_at) VALUES ($1,'cs-a','Cash A','ACTIVE', now())`,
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
          [branch, `cs-${branch}`, ae],
        );
        await c.query(
          `INSERT INTO branch_market (branch_id, market_id, country_id) VALUES ($1,$2,$3)`,
          [branch, ids.market, ae],
        );
      }
      await c.query('COMMIT');
    } finally {
      c.release();
    }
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
    cash = app.get(CashService);
    management = app.get(OrderManagementService);
    payments = app.get(PaymentsService);
    days = app.get(DayCloseService);
  });

  afterAll(async () => {
    await app.close();
    await owner.query('TRUNCATE brand, branch, delivery_area CASCADE');
    await db.$disconnect();
    await owner.end();
  });

  describe('at the door', () => {
    it('asks for the cash collected, and a reason when it differs from what was due', async () => {
      const trip = await outForDelivery();
      const finish = (cashIn?: { amountMinor: number; reason?: string }) =>
        code(
          management.updateDelivery(dispatcher(), ids.brand, trip.orderId, trip.assignmentId, {
            status: 'DELIVERED',
            ...(cashIn ? { cash: cashIn } : {}),
          }),
        );
      expect(await finish()).toBe('VALIDATION_FAILED');
      expect(await finish({ amountMinor: 900 })).toBe('VALIDATION_FAILED');
      expect(await finish({ amountMinor: 1100, reason: 'Tip' })).toBe('VALIDATION_FAILED');
      expect(await finish({ amountMinor: 900, reason: 'Customer had no change' })).toBe('OK');
      const row = await scoped((tx) =>
        tx.cashCollection.findFirstOrThrow({ where: { orderId: trip.orderId } }),
      );
      expect(row).toMatchObject({ dueMinor: 1000, collectedMinor: 900, status: 'WITH_RIDER' });
      // Nothing is paid until the cash is counted at the branch.
      expect((await orderOf(trip.orderId)).paymentStatus).toBe('COD_PENDING');
      expect(await entriesOf(trip.orderId)).toHaveLength(0);
    });

    it('lists the cash with each rider, with the branch limit warning', async () => {
      await cash.saveSetting(reconciler(), ids.brand, ids.branchB, { riderCashLimitMinor: 1500 });
      await delivered(1000, undefined, ids.branchB);
      await delivered(1000, undefined, ids.branchB);
      const list = await cash.withRiders(counter(), ids.brand, { branchId: ids.branchB });
      expect(list.data).toHaveLength(1);
      expect(list.data[0]).toMatchObject({ totalMinor: 2000, limitMinor: 1500, overLimit: true });
      const branchOnly = staff(['finance.cash'], { brandId: ids.brand, branchId: ids.branchA });
      expect(
        (await cash.withRiders(branchOnly, ids.brand, {})).data.every(
          (g) => g.branchId === ids.branchA,
        ),
      ).toBe(true);
    });

    it('never widens the branches a person reaches when another branch is asked for', async () => {
      await delivered(1000, undefined, ids.branchB);
      const handover = await countCash(counter(), [(await delivered()).collectionId], 1000);
      expect(handover.status).toBe('COUNTED');
      const otherBranch = staff(['finance.cash', 'finance.view'], {
        brandId: ids.brand,
        branchId: ids.branchA,
      });
      // Asking for branch B by its id returns nothing, not branch B's cash, counts or days.
      expect(
        (await cash.withRiders(otherBranch, ids.brand, { branchId: ids.branchB })).data,
      ).toEqual([]);
      const handovers = await cash.listHandovers(otherBranch, ids.brand, {
        branchId: ids.branchB,
        page: 1,
        limit: 50,
      });
      expect(handovers.total).toBe(0);
      const closes = await days.list(otherBranch, ids.brand, {
        from: '2026-01-01',
        to: '2026-12-31',
        branchId: ids.branchB,
        page: 1,
        limit: 31,
      });
      expect(closes.total).toBe(0);
      // Their own branch is still listed when asked for.
      const own = await cash.listHandovers(otherBranch, ids.brand, {
        branchId: ids.branchA,
        page: 1,
        limit: 50,
      });
      expect(own.data.some((h) => h.id === handover.id)).toBe(true);
    });
  });

  describe('at the branch', () => {
    it('records the payments and the money record when the count matches', async () => {
      const one = await delivered();
      const two = await delivered();
      const done = await countCash(counter(), [one.collectionId, two.collectionId], 2000);
      expect(done).toMatchObject({ status: 'COUNTED', expectedMinor: 2000, differenceMinor: 0 });
      for (const trip of [one, two]) {
        const order = await orderOf(trip.orderId);
        expect(order.paymentStatus).toBe('PAID');
        expect(order.payment).toMatchObject({ paidMinor: 1000, status: 'PAID' });
        expect(
          (await entriesOf(trip.orderId)).map((e) => [
            e.kind,
            e.method,
            e.amountMinor,
            e.cashHandoverId,
          ]),
        ).toEqual([['RECEIPT', 'CASH', 1000, done.id]]);
      }
      // The same cash cannot be counted again.
      expect(await code(countCash(counter(), [one.collectionId], 1000))).toBe(
        'CASH_STATE_CONFLICT',
      );
    });

    it('counts once for the same key', async () => {
      const trip = await delivered();
      const input = {
        branchId: ids.branchA,
        riderStaffId: rider,
        collectionIds: [trip.collectionId],
        countedMinor: 1000,
        idempotencyKey: key(),
      };
      const actor = counter();
      const first = await cash.count(actor, ids.brand, input);
      const again = await cash.count(actor, ids.brand, input);
      expect(again).toMatchObject({ replayed: true, id: first.id });
      expect(await entriesOf(trip.orderId)).toHaveLength(1);
    });

    it('counts the same cash once when two people count it at the same moment', async () => {
      const trip = await delivered();
      const results = await Promise.all([
        code(countCash(counter(), [trip.collectionId], 1000)),
        code(countCash(counter(), [trip.collectionId], 1000)),
      ]);
      expect(results.sort()).toEqual(['CASH_STATE_CONFLICT', 'OK']);
      expect(await entriesOf(trip.orderId)).toHaveLength(1);
      expect((await orderOf(trip.orderId)).payment).toMatchObject({ paidMinor: 1000 });
    });

    it('holds a difference for someone else, then records it on approval', async () => {
      const trip = await delivered();
      const actor = counter();
      const short = await countCash(actor, [trip.collectionId], 950);
      expect(short).toMatchObject({ status: 'NEEDS_APPROVAL', differenceMinor: -50 });
      expect((await orderOf(trip.orderId)).paymentStatus).toBe('COD_PENDING');

      const self = { ...reconciler(), staffId: actor.staffId };
      expect(
        await code(
          cash.decide(self, ids.brand, short.id, { decision: 'APPROVE', note: 'Rider short' }),
        ),
      ).toBe('SAME_PERSON');
      expect(
        await code(
          cash.decide(counter(), ids.brand, short.id, { decision: 'APPROVE', note: 'Rider short' }),
        ),
      ).toBe('FORBIDDEN');

      const approved = await cash.decide(reconciler(), ids.brand, short.id, {
        decision: 'APPROVE',
        note: 'Rider short by 50, deducted',
      });
      expect(approved.status).toBe('APPROVED');
      expect((await orderOf(trip.orderId)).paymentStatus).toBe('PAID');
      const difference = await scoped((tx) =>
        tx.financeEntry.findMany({ where: { cashHandoverId: short.id, kind: 'CASH_DIFFERENCE' } }),
      );
      expect(difference.map((d) => d.amountMinor)).toEqual([-50]);
    });

    it('gives the cash back to the rider when a count is cancelled', async () => {
      const trip = await delivered();
      const over = await countCash(counter(), [trip.collectionId], 1200);
      await cash.decide(reconciler(), ids.brand, over.id, {
        decision: 'CANCEL',
        note: 'Count again with the rider',
      });
      const row = await scoped((tx) =>
        tx.cashCollection.findUniqueOrThrow({ where: { id: trip.collectionId } }),
      );
      expect(row).toMatchObject({ status: 'WITH_RIDER', cashHandoverId: null });
      expect(await entriesOf(trip.orderId)).toHaveLength(0);
      const recount = await countCash(counter(), [trip.collectionId], 1000);
      expect(recount.status).toBe('COUNTED');
    });

    it('never lets the rider count, or decide on, their own cash', async () => {
      const trip = await delivered();
      const riderCounting = { ...counter(), staffId: rider };
      expect(await code(countCash(riderCounting, [trip.collectionId], 1000))).toBe('SAME_PERSON');
      const short = await countCash(counter(), [trip.collectionId], 900);
      const riderDeciding = { ...reconciler(), staffId: rider };
      expect(
        await code(
          cash.decide(riderDeciding, ids.brand, short.id, { decision: 'APPROVE', note: 'Fine' }),
        ),
      ).toBe('SAME_PERSON');
    });

    it('takes no other payment while a rider holds the cash', async () => {
      const trip = await delivered();
      const clerk = staff(['orders.edit', 'orders.view']);
      expect(
        await code(
          payments.recordManual(
            clerk,
            ids.brand,
            trip.orderId,
            {
              amountMinor: 1000,
              method: 'CARD_MACHINE',
              reference: 'Card at the desk',
              idempotencyKey: key(),
            },
            new Date(),
          ),
        ),
      ).toBe('CASH_THROUGH_HANDOVER');
      expect((await orderOf(trip.orderId)).payment).toMatchObject({ paidMinor: 0 });
    });

    it('keeps cash in the record when the order was paid another way meanwhile', async () => {
      const trip = await delivered();
      // A payment that reached the order on another path (an online payment, say).
      await scoped((tx) =>
        payments.receiveInTx(
          tx,
          uuidv7(),
          ids.brand,
          trip.orderId,
          {
            amountMinor: 1000,
            method: 'BANK_TRANSFER',
            reference: 'Transfer',
            idempotencyKey: key(),
          },
          new Date(),
          { completedOrder: true },
        ),
      );
      const done = await countCash(counter(), [trip.collectionId], 1000);
      expect(done.status).toBe('COUNTED');
      const entries = await entriesOf(trip.orderId);
      expect(
        entries
          .map((e) => [e.kind, e.method, e.amountMinor])
          .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
      ).toEqual([
        ['CASH_DIFFERENCE', 'CASH', 1000],
        ['RECEIPT', 'BANK_TRANSFER', 1000],
      ]);
      const extra = entries.find((e) => e.kind === 'CASH_DIFFERENCE');
      expect(extra?.cashHandoverId).toBe(done.id);
      expect(extra?.reason).toContain('may be owed a refund');
    });

    it('counts only for branches the person reaches', async () => {
      const trip = await delivered();
      const elsewhere = staff(['finance.cash'], { brandId: ids.brand, branchId: ids.branchB });
      expect(await code(countCash(elsewhere, [trip.collectionId], 1000))).toBe('FORBIDDEN');
    });

    it('will not let staff record the same cash by hand', async () => {
      const trip = await delivered();
      const financeClerk = staff(['orders.edit', 'orders.view']);
      expect(
        await code(
          payments.recordManual(
            financeClerk,
            ids.brand,
            trip.orderId,
            { amountMinor: 1000, method: 'CASH', reference: 'Cash at desk', idempotencyKey: key() },
            new Date(),
          ),
        ),
      ).toBe('CASH_THROUGH_HANDOVER');
    });
  });

  describe('day close (step 9.5)', () => {
    const dubai = (offsetDays: number) =>
      new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(
        new Date(Date.now() + offsetDays * 86_400_000),
      );
    /** Cash moved at the branch at noon (Dubai) of a past day, straight into the money record. */
    const cashOn = async (dayText: string, amountMinor: number) => {
      const c = await owner.connect();
      try {
        await c.query('BEGIN');
        await c.query(`SELECT set_config('app.platform', 'on', true)`);
        await c.query(
          `INSERT INTO finance_entry (id, brand_id, market_id, branch_id, currency_code, kind, method, amount_minor, occurred_at, source_key)
           VALUES ($1,$2,$3,$4,'AED',$5,'CASH',$6,($7::date + time '12:00') AT TIME ZONE 'Asia/Dubai',$8)`,
          [
            uuidv7(),
            ids.brand,
            ids.market,
            ids.branchA,
            amountMinor > 0 ? 'RECEIPT' : 'REFUND',
            amountMinor,
            dayText,
            `test:${uuidv7()}`,
          ],
        );
        await c.query('COMMIT');
      } finally {
        c.release();
      }
    };

    it('closes an ended day against the cash the record expects, and reopens with a reason', async () => {
      const dayText = dubai(-2);
      await cashOn(dayText, 1000);
      await cashOn(dayText, 2000);
      await cashOn(dayText, -500);
      const preview = await days.preview(counter(), ids.brand, {
        branchId: ids.branchA,
        day: dayText,
      });
      expect(preview).toMatchObject({ dayEnded: true, expectedCashMinor: 2500, close: null });
      expect(preview.totals.methods.CASH).toEqual({
        inMinor: 3000,
        outMinor: -500,
        netMinor: 2500,
      });

      const today = dubai(0);
      expect(
        await code(
          days.close(counter(), ids.brand, {
            branchId: ids.branchA,
            day: today,
            countedCashMinor: 0,
          }),
        ),
      ).toBe('DAY_CLOSE_CONFLICT');
      expect(
        await code(
          days.close(counter(), ids.brand, {
            branchId: ids.branchA,
            day: dayText,
            countedCashMinor: 2400,
          }),
        ),
      ).toBe('VALIDATION_FAILED');

      const closed = await days.close(counter(), ids.brand, {
        branchId: ids.branchA,
        day: dayText,
        countedCashMinor: 2400,
        note: 'One note missing from the drawer',
      });
      expect(closed).toMatchObject({ status: 'CLOSED', differenceMinor: -100, version: 1 });
      expect(
        await code(
          days.close(counter(), ids.brand, {
            branchId: ids.branchA,
            day: dayText,
            countedCashMinor: 2500,
          }),
        ),
      ).toBe('DAY_CLOSE_CONFLICT');

      expect(
        await code(days.reopen(counter(), ids.brand, closed.id, { reason: 'Found the note' })),
      ).toBe('FORBIDDEN');
      const reopened = await days.reopen(reconciler(), ids.brand, closed.id, {
        reason: 'Found the missing note',
      });
      expect(reopened.status).toBe('REOPENED');
      const again = await days.close(counter(), ids.brand, {
        branchId: ids.branchA,
        day: dayText,
        countedCashMinor: 2500,
      });
      expect(again).toMatchObject({ status: 'CLOSED', differenceMinor: 0, version: 2 });

      // The difference and its cancellation are both on that day; they add up to nothing.
      const differences = await scoped((tx) =>
        tx.financeEntry.findMany({
          where: { dayCloseId: closed.id },
          orderBy: { createdAt: 'asc' },
        }),
      );
      expect(
        differences.map((d) => [d.amountMinor, d.businessDay.toISOString().slice(0, 10)]),
      ).toEqual([
        [-100, dayText],
        [100, dayText],
      ]);
    });

    it('closes a day once when two people close it at the same moment', async () => {
      const dayText = dubai(-6);
      await cashOn(dayText, 700);
      const close = () =>
        code(
          days.close(counter(), ids.brand, {
            branchId: ids.branchA,
            day: dayText,
            countedCashMinor: 700,
          }),
        );
      expect((await Promise.all([close(), close()])).sort()).toEqual(['DAY_CLOSE_CONFLICT', 'OK']);
      const rows = await scoped((tx) =>
        tx.branchDayClose.findMany({
          where: { branchId: ids.branchA, businessDay: new Date(`${dayText}T00:00:00Z`) },
        }),
      );
      expect(rows).toHaveLength(1);
    });

    it('puts cash on the market day it was taken, either side of midnight in Dubai', async () => {
      const dayText = dubai(-8);
      const next = dubai(-7);
      const at = async (local: string, amountMinor: number) => {
        const c = await owner.connect();
        try {
          await c.query('BEGIN');
          await c.query(`SELECT set_config('app.platform', 'on', true)`);
          await c.query(
            `INSERT INTO finance_entry (id, brand_id, market_id, branch_id, currency_code, kind, method, amount_minor, occurred_at, source_key)
             VALUES ($1,$2,$3,$4,'AED','RECEIPT','CASH',$5,($6::timestamp) AT TIME ZONE 'Asia/Dubai',$7)`,
            [uuidv7(), ids.brand, ids.market, ids.branchB, amountMinor, local, `test:${uuidv7()}`],
          );
          await c.query('COMMIT');
        } finally {
          c.release();
        }
      };
      // 23:59:30 in Dubai is 19:59:30 UTC the same day; 00:00:30 is 20:00:30 UTC the day before.
      await at(`${dayText} 23:59:30`, 111);
      await at(`${next} 00:00:30`, 222);
      const branchB = staff(['finance.cash'], { brandId: ids.brand, branchId: ids.branchB });
      const before = await days.preview(branchB, ids.brand, {
        branchId: ids.branchB,
        day: dayText,
      });
      const after = await days.preview(branchB, ids.brand, { branchId: ids.branchB, day: next });
      expect(before.totals.methods.CASH?.inMinor).toBe(111);
      expect(after.totals.methods.CASH?.inMinor).toBe(222);
    });

    it('closes only branches the person reaches', async () => {
      const elsewhere = staff(['finance.cash'], { brandId: ids.brand, branchId: ids.branchB });
      expect(
        await code(
          days.close(elsewhere, ids.brand, {
            branchId: ids.branchA,
            day: dubai(-5),
            countedCashMinor: 0,
          }),
        ),
      ).toBe('FORBIDDEN');
    });
  });
});
