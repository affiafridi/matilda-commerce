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
import { PaymentConfigsService } from '../payments/payment-configs.service';
import { PaymentProviders } from '../payments/payment-provider';
import { RefundsService } from './refunds.service';

/**
 * Refunds (Phase 6 step 6.8) against a real database: request, separated approval with a second
 * approver above the threshold, rejection, offline and online processing, and the money rules.
 */

const platform = { brandIds: [], platform: true } as const;
const addr = JSON.stringify({ line1: '1 Test Street' });

describe('refunds (database)', () => {
  let app: INestApplication;
  let owner: Pool;
  let db: PrismaClient;
  let refunds: RefundsService;
  const ids = {
    brand: uuidv7(),
    market: uuidv7(),
    otherMarket: uuidv7(),
    branchA: uuidv7(),
    branchB: uuidv7(),
  };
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
  const clerk = () => staff(['refunds.create', 'orders.view']);
  const approver = () => staff(['refunds.approve']);
  const code = (p: Promise<unknown>) =>
    p.then(
      () => 'OK',
      (e: { code?: string }) => e.code ?? 'ERROR',
    );
  const key = () => `refund-${uuidv7()}`;
  const ask = (actor: AdminActor, orderId: string, amountMinor: number, idempotencyKey = key()) =>
    refunds.request(actor, ids.brand, orderId, {
      amountMinor,
      reason: 'Item arrived damaged',
      idempotencyKey,
    });

  /** A confirmed order of 1000 with a payment, optionally paid in full. */
  async function paidOrder(
    over: { provider?: 'MANUAL' | 'COD' | 'CCAVENUE'; paid?: number; branchId?: string } = {},
  ) {
    const id = uuidv7();
    seq += 1;
    const client = await owner.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.platform', 'on', true)`);
      await client.query(
        `INSERT INTO customer_order (id, brand_id, market_id, number, currency_code, subtotal_minor, discount_minor,
           delivery_fee_minor, tax_minor, total_minor, tax_inclusive, guest_email, guest_phone, contact_name,
           contact_email, contact_phone, recipient_name, recipient_phone, delivery_address, idempotency_key, updated_at)
         VALUES ($1,$2,$3,$4,'AED',1000,0,0,48,1000,true,'g@example.test','+971500000000','Test Buyer',
           'g@example.test','+971500000000','Test Recipient','+971500000001',$5,$6, now())`,
        [id, ids.brand, ids.market, `RF-${String(seq).padStart(6, '0')}`, addr, `idem-${id}`],
      );
      await client.query(
        `INSERT INTO order_line (id, brand_id, order_id, position, kind, name, quantity, unit_minor, discount_minor, tax_minor, total_minor)
         VALUES ($1,$2,$3,1,'PRODUCT','{"en":"Test"}',2,500,0,48,1000)`,
        [uuidv7(), ids.brand, id],
      );
      await client.query(
        `UPDATE customer_order SET status = 'PENDING_PAYMENT', branch_id = $2 WHERE id = $1`,
        [id, over.branchId ?? ids.branchA],
      );
      await client.query(
        `UPDATE customer_order SET status = 'CONFIRMED', confirmed_at = now() WHERE id = $1`,
        [id],
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    const provider = over.provider ?? 'MANUAL';
    const paid = over.paid ?? 1000;
    const config = await newConfig(provider);
    await scoped(async (tx) => {
      const payment = await tx.payment.create({
        data: {
          brandId: ids.brand,
          orderId: id,
          provider,
          configId: config.id,
          configVersion: config.version,
          currencyCode: 'AED',
          amountMinor: 1000,
        },
      });
      if (paid > 0) {
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: 'PAID', paidMinor: paid },
        });
        await tx.customerOrder.update({ where: { id }, data: { paymentStatus: 'PAID' } });
        await tx.paymentAttempt.create({
          data: {
            brandId: ids.brand,
            paymentId: payment.id,
            reference: `ATT-${id}`,
            status: 'SUCCEEDED',
            amountMinor: paid,
            currencyCode: 'AED',
            providerReference: 'PROV-1',
            idempotencyKey: `att-${id}`,
            expiresAt: new Date(Date.now() + 3_600_000),
            verifiedAt: new Date(),
          },
        });
      }
    });
    return id;
  }

  const row = (id: string) => scoped((tx) => tx.customerOrder.findUniqueOrThrow({ where: { id } }));
  const paymentOf = (orderId: string) =>
    scoped((tx) => tx.payment.findFirstOrThrow({ where: { orderId } }));
  const refundRow = (id: string) => scoped((tx) => tx.refund.findUniqueOrThrow({ where: { id } }));
  const setThreshold = (minor: number | null) =>
    scoped(async (tx) => {
      const existing = await tx.orderPolicy.findFirst({
        where: { brandId: ids.brand, marketId: null },
      });
      if (existing) {
        await tx.orderPolicy.update({
          where: { id: existing.id },
          data: { refundSecondApprovalMinor: minor },
        });
      } else {
        await tx.orderPolicy.create({
          data: { brandId: ids.brand, refundSecondApprovalMinor: minor },
        });
      }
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
    const other = (
      await db.country.upsert({
        where: { iso2: 'SA' },
        update: {},
        create: { iso2: 'SA', iso3: 'SAU', name: 'Saudi Arabia' },
      })
    ).id;
    const c = await owner.connect();
    try {
      await c.query('BEGIN');
      await c.query(`SELECT set_config('app.platform', 'on', true)`);
      await c.query(
        `INSERT INTO brand (id, slug, name, status, updated_at) VALUES ($1,'rf-a','Refunds A','ACTIVE', now())`,
        [ids.brand],
      );
      await c.query(
        `INSERT INTO market (id, brand_id, country_id, code, timezone, updated_at) VALUES
          ($1,$3,$4,'ae','Asia/Dubai', now()), ($2,$3,$5,'xx','Asia/Dubai', now())`,
        [ids.market, ids.otherMarket, ids.brand, ae, other],
      );
      await c.query(
        `INSERT INTO market_currency (market_id, currency_code, is_default) VALUES ($1,'AED',true), ($2,'AED',true)`,
        [ids.market, ids.otherMarket],
      );
      for (const branch of [ids.branchA, ids.branchB]) {
        await c.query(
          `INSERT INTO branch (id, code, name, country_id, timezone, updated_at) VALUES ($1,$2,$2,$3,'Asia/Dubai', now())`,
          [branch, `rf-${branch}`, ae],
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
    refunds = app.get(RefundsService);
  });

  afterEach(async () => {
    await setThreshold(null);
  });

  afterAll(async () => {
    await app.close();
    await owner.query('TRUNCATE brand, branch, delivery_area CASCADE');
    await db.$disconnect();
    await owner.end();
  });

  // The configuration a payment was taken with; refunds must keep using it.
  async function newConfig(provider: 'MANUAL' | 'COD' | 'CCAVENUE') {
    version += 1;
    return scoped((tx) =>
      tx.paymentConfig.create({
        data: {
          brandId: ids.brand,
          marketId: ids.market,
          provider,
          version,
          status: 'INACTIVE',
          displayName: { en: provider },
          enabledMethods: [],
          ...(provider === 'CCAVENUE' ? { credentialsEncrypted: 'v1.AAAA.BBBB.CCCC' } : {}),
        },
      }),
    );
  }

  // ------------------------------------------------------------------ request

  describe('requesting', () => {
    it('records a request with the original payment configuration version', async () => {
      const id = await paidOrder();
      const done = await ask(clerk(), id, 400);
      const payment = await paymentOf(id);
      expect(done).toMatchObject({
        replayed: false,
        status: 'REQUESTED',
        amountMinor: 400,
        currency: 'AED',
        provider: 'MANUAL',
      });
      expect((await refundRow(done.id)).paymentConfigVersion).toBe(payment.configVersion);
    });

    it('asks once for the same idempotency key, and refuses a changed amount', async () => {
      const id = await paidOrder();
      const actor = clerk();
      const k = key();
      const first = await ask(actor, id, 300, k);
      const again = await ask(actor, id, 300, k);
      expect(again).toMatchObject({ replayed: true, id: first.id });
      expect(await code(ask(actor, id, 350, k))).toBe('IDEMPOTENCY_CONFLICT');
    });

    it('never lets requests add up to more than was paid', async () => {
      const id = await paidOrder({ paid: 1000 });
      const actor = clerk();
      await ask(actor, id, 700);
      expect(await code(ask(actor, id, 400))).toBe('REFUND_EXCEEDS_PAID');
      expect(await code(ask(actor, id, 300))).toBe('OK');
    });

    it('has nothing to refund when nothing was paid', async () => {
      const id = await paidOrder({ paid: 0 });
      expect(await code(ask(clerk(), id, 100))).toBe('ORDER_STATE_CONFLICT');
    });

    it('checks permission and scope on the order', async () => {
      const id = await paidOrder({ branchId: ids.branchA });
      expect(await code(ask(staff(['orders.view']), id, 100))).toBe('FORBIDDEN');
      const atB = staff(['refunds.create', 'orders.view'], {
        brandId: ids.brand,
        branchId: ids.branchB,
      });
      expect(await code(ask(atB, id, 100))).toBe('ORDER_NOT_FOUND');
      const viewOnlyHere: AdminActor = {
        staffId: uuidv7(),
        sessionId: uuidv7(),
        grants: [
          grant(['orders.view']),
          grant(['refunds.create'], { brandId: ids.brand, branchId: ids.branchB }),
        ],
      };
      expect(await code(ask(viewOnlyHere, id, 100))).toBe('FORBIDDEN');
    });
  });

  // ------------------------------------------------------------------ approval

  describe('approval', () => {
    it('refuses approval by the person who asked, and accepts someone else', async () => {
      const id = await paidOrder();
      const both = staff(['refunds.create', 'refunds.approve', 'orders.view']);
      const made = await ask(both, id, 200);
      expect(await code(refunds.approve(both, ids.brand, made.id))).toBe('REFUND_SELF_APPROVAL');
      const approved = await refunds.approve(approver(), ids.brand, made.id);
      expect(approved).toMatchObject({ status: 'APPROVED', needsSecondApproval: false });
      expect((await refundRow(made.id)).decidedAt).not.toBeNull();
      expect(await code(refunds.approve(approver(), ids.brand, made.id))).toBe(
        'ORDER_STATE_CONFLICT',
      );
    });

    it('needs a second, different person above the threshold', async () => {
      await setThreshold(500);
      const id = await paidOrder();
      const asker = staff(['refunds.create', 'refunds.approve', 'orders.view']);
      const made = await ask(asker, id, 600);
      expect(made.needsSecondApproval).toBe(true);
      const first = approver();
      const afterFirst = await refunds.approve(first, ids.brand, made.id);
      expect(afterFirst).toMatchObject({
        status: 'REQUESTED',
        awaitingSecondApproval: true,
        approvedByStaffId: first.staffId,
      });
      expect(await code(refunds.approve(first, ids.brand, made.id))).toBe('ORDER_STATE_CONFLICT');
      expect(await code(refunds.approve(asker, ids.brand, made.id))).toBe('REFUND_SELF_APPROVAL');
      expect(await code(refunds.process(first, ids.brand, made.id, { reference: 'TRF-1' }))).toBe(
        'ORDER_STATE_CONFLICT',
      );
      const second = approver();
      const done = await refunds.approve(second, ids.brand, made.id);
      expect(done).toMatchObject({
        status: 'APPROVED',
        approvedByStaffId: first.staffId,
        secondApprovedByStaffId: second.staffId,
      });
    });

    it('needs one approver at or below the threshold', async () => {
      await setThreshold(500);
      const id = await paidOrder();
      const made = await ask(clerk(), id, 500);
      expect((await refunds.approve(approver(), ids.brand, made.id)).status).toBe('APPROVED');
    });

    it('rejects with a reason, after which it cannot be approved and the money is free again', async () => {
      const id = await paidOrder();
      const actor = clerk();
      const made = await ask(actor, id, 900);
      expect(await code(ask(actor, id, 200))).toBe('REFUND_EXCEEDS_PAID');
      const done = await refunds.reject(approver(), ids.brand, made.id, {
        reason: 'Not covered by policy',
      });
      expect(done).toMatchObject({ status: 'REJECTED', rejectionReason: 'Not covered by policy' });
      expect(await code(refunds.approve(approver(), ids.brand, made.id))).toBe(
        'ORDER_STATE_CONFLICT',
      );
      expect(await code(ask(actor, id, 900))).toBe('OK');
    });

    it('lets only one of two simultaneous approvers decide', async () => {
      const id = await paidOrder();
      const made = await ask(clerk(), id, 100);
      const results = await Promise.all([
        code(refunds.approve(approver(), ids.brand, made.id)),
        code(refunds.approve(approver(), ids.brand, made.id)),
      ]);
      expect(results.sort()).toEqual(['OK', 'ORDER_STATE_CONFLICT']);
    });

    it('checks the approval permission and the scope of the order', async () => {
      const id = await paidOrder({ branchId: ids.branchA });
      const made = await ask(clerk(), id, 100);
      expect(await code(refunds.approve(clerk(), ids.brand, made.id))).toBe('FORBIDDEN');
      const atB = staff(['refunds.approve'], { brandId: ids.brand, branchId: ids.branchB });
      expect(await code(refunds.approve(atB, ids.brand, made.id))).toBe('REFUND_NOT_FOUND');
    });
  });

  // ------------------------------------------------------------------ processing

  describe('processing', () => {
    const approved = async (orderId: string, amount: number) => {
      const made = await ask(clerk(), orderId, amount);
      await refunds.approve(approver(), ids.brand, made.id);
      return made.id;
    };

    it('records a manual refund with its reference and marks the payment partly refunded', async () => {
      const id = await paidOrder();
      const refund = await approved(id, 400);
      const actor = approver();
      expect(await code(refunds.process(actor, ids.brand, refund, {}))).toBe('VALIDATION_FAILED');
      const done = await refunds.process(actor, ids.brand, refund, { reference: 'BANK-TRF-77' });
      expect(done).toMatchObject({ status: 'COMPLETED', providerReference: 'BANK-TRF-77' });
      expect(await paymentOf(id)).toMatchObject({
        refundedMinor: 400,
        status: 'PARTIALLY_REFUNDED',
      });
      expect((await row(id)).paymentStatus).toBe('PARTIALLY_REFUNDED');
    });

    it('marks the payment refunded once everything is returned, and never twice', async () => {
      const id = await paidOrder();
      const first = await approved(id, 400);
      const second = await approved(id, 600);
      await refunds.process(approver(), ids.brand, first, { reference: 'TRF-A' });
      await refunds.process(approver(), ids.brand, second, { reference: 'TRF-B' });
      expect(await paymentOf(id)).toMatchObject({ refundedMinor: 1000, status: 'REFUNDED' });
      expect((await row(id)).paymentStatus).toBe('REFUNDED');
      expect(
        await code(refunds.process(approver(), ids.brand, second, { reference: 'TRF-C' })),
      ).toBe('ORDER_STATE_CONFLICT');
      // Each completed refund is one row of the money record, money out (step 9.3).
      const entries = await scoped((tx) =>
        tx.financeEntry.findMany({ where: { orderId: id }, orderBy: { amountMinor: 'asc' } }),
      );
      expect(entries.map((e) => [e.kind, e.amountMinor, e.refundId])).toEqual([
        ['REFUND', -600, second],
        ['REFUND', -400, first],
      ]);
    });

    it('processes a refund once when asked twice at the same time', async () => {
      const id = await paidOrder();
      const refund = await approved(id, 250);
      const results = await Promise.all([
        code(refunds.process(approver(), ids.brand, refund, { reference: 'TRF-1' })),
        code(refunds.process(approver(), ids.brand, refund, { reference: 'TRF-1' })),
      ]);
      expect(results.sort()).toEqual(['OK', 'ORDER_STATE_CONFLICT']);
      expect((await paymentOf(id)).refundedMinor).toBe(250);
      expect(await scoped((tx) => tx.financeEntry.count({ where: { refundId: refund } }))).toBe(1);
    });

    it('will not process a refund that is not approved', async () => {
      const id = await paidOrder();
      const made = await ask(clerk(), id, 100);
      expect(
        await code(refunds.process(approver(), ids.brand, made.id, { reference: 'X-1' })),
      ).toBe('ORDER_STATE_CONFLICT');
    });

    it('keeps an online refund approved when the provider is not available yet', async () => {
      const id = await paidOrder({ provider: 'CCAVENUE' });
      const refund = await approved(id, 300);
      expect(await code(refunds.process(approver(), ids.brand, refund, {}))).toBe(
        'PAYMENT_NOT_SUPPORTED',
      );
      expect((await refundRow(refund)).status).toBe('APPROVED');
    });

    it('calls the online provider with the original configuration, and can retry after a failure', async () => {
      const providerRefund = jest
        .fn()
        .mockRejectedValueOnce(new Error('Gateway timeout'))
        .mockResolvedValue({ providerReference: 'GW-REFUND-9' });
      app.get(PaymentProviders).register({
        code: 'CCAVENUE',
        reference: () => null,
        initiate: () => Promise.resolve({ kind: 'NONE' as const }),
        verify: () => Promise.reject(new Error('unused')),
        status: () => Promise.reject(new Error('unused')),
        refund: providerRefund,
      });
      const opened: number[] = [];
      jest.spyOn(app.get(PaymentConfigsService), 'open').mockImplementation((r) => {
        opened.push(r.version);
        return { id: r.id, version: r.version, testMode: true, credentials: { workingKey: 'k' } };
      });
      const id = await paidOrder({ provider: 'CCAVENUE' });
      const originalVersion = (await paymentOf(id)).configVersion;
      // A newer configuration is created afterwards; the refund must not use it.
      await newConfig('CCAVENUE');
      const refund = await approved(id, 300);
      const failed = await refunds.process(approver(), ids.brand, refund, {});
      expect(failed).toMatchObject({ status: 'FAILED', failureReason: 'Gateway timeout' });
      expect((await paymentOf(id)).refundedMinor).toBe(0);
      const done = await refunds.process(approver(), ids.brand, refund, {});
      expect(done).toMatchObject({ status: 'COMPLETED', providerReference: 'GW-REFUND-9' });
      expect(providerRefund).toHaveBeenCalledWith(
        { reference: expect.stringMatching(/^ATT-/), providerReference: 'PROV-1' },
        300,
        expect.objectContaining({ version: originalVersion }),
      );
      expect(opened).toEqual([originalVersion, originalVersion]);
      expect(await paymentOf(id)).toMatchObject({
        refundedMinor: 300,
        status: 'PARTIALLY_REFUNDED',
      });
    });
  });

  // ------------------------------------------------------------------ reads

  describe('reads', () => {
    it('lists refunds within the actor scope and filters by status', async () => {
      const a = await paidOrder({ branchId: ids.branchA });
      const b = await paidOrder({ branchId: ids.branchB });
      const ra = await ask(clerk(), a, 100);
      const rb = await ask(clerk(), b, 100);
      await refunds.reject(approver(), ids.brand, rb.id, { reason: 'Not eligible' });
      const atA = staff(['refunds.create'], { brandId: ids.brand, branchId: ids.branchA });
      const seen = (await refunds.list(atA, ids.brand, {})).items.map((r) => r.id);
      expect(seen).toContain(ra.id);
      expect(seen).not.toContain(rb.id);
      const rejected = await refunds.list(approver(), ids.brand, { status: 'REJECTED' });
      expect(rejected.items.map((r) => r.id)).toContain(rb.id);
      expect(rejected.items.map((r) => r.id)).not.toContain(ra.id);
      expect(await code(refunds.get(atA, ids.brand, rb.id))).toBe('REFUND_NOT_FOUND');
      expect(await code(refunds.list(staff(['orders.view']), ids.brand, {}))).toBe('FORBIDDEN');
    });

    it('writes the timeline of the order as the refund moves', async () => {
      const id = await paidOrder();
      const made = await ask(clerk(), id, 100);
      await refunds.approve(approver(), ids.brand, made.id);
      await refunds.process(approver(), ids.brand, made.id, { reference: 'TRF-T' });
      const steps = await scoped((tx) =>
        tx.orderActivity.findMany({
          where: { orderId: id, kind: 'REFUND_STATUS' },
          orderBy: { createdAt: 'asc' },
        }),
      );
      expect(steps.map((s) => s.toStatus)).toEqual([
        'REQUESTED',
        'APPROVED',
        'PROCESSING',
        'COMPLETED',
      ]);
    });
  });
});
