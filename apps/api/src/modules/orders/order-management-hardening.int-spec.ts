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
import { AuthorizationService } from '../iam/authorization/authorization.service';
import type { Grant, Scope } from '../iam/authorization/scope';
import { DeliveryBoardService, deliveryBoardQuery } from './delivery-board.service';
import { OrderManagementService } from './order-management.service';
import { OrdersService } from './orders.service';

/**
 * Hardening of order management (Phase 6 step 6.13): the isolation matrix across brand, branch and
 * permission for every write action, and concurrent actions on one order.
 */

const platform = { brandIds: [], platform: true } as const;
const addr = JSON.stringify({ line1: '1 Test Street' });

describe('order management hardening (database)', () => {
  let app: INestApplication;
  let owner: Pool;
  let db: PrismaClient;
  let orders: OrdersService;
  let management: OrderManagementService;
  let board: DeliveryBoardService;
  const ids = {
    brand: uuidv7(),
    otherBrand: uuidv7(),
    market: uuidv7(),
    otherMarket: uuidv7(),
    branchA: uuidv7(),
    branchB: uuidv7(),
    branchOtherMarket: uuidv7(),
  };
  const riders = new Map<string, Grant[]>();
  let seq = 0;

  const scoped = <T>(fn: (tx: Parameters<Parameters<typeof withScope>[2]>[0]) => Promise<T>) =>
    withScope(db, platform, fn);

  const grant = (permissions: string[], scope: Scope = { brandId: ids.brand }): Grant => ({
    assignmentId: uuidv7(),
    roleId: uuidv7(),
    permissions: new Set(permissions),
    scope,
  });
  const staff = (grants: Grant[], staffId = uuidv7()): AdminActor => ({
    staffId,
    sessionId: uuidv7(),
    grants,
  });
  const ALL = [
    'orders.view',
    'orders.edit',
    'orders.assign',
    'delivery.assign',
    'delivery.update',
  ] as const;
  const manager = () => staff([grant([...ALL])]);
  const code = (p: Promise<unknown>) =>
    p.then(
      () => 'OK',
      (e: { code?: string }) => e.code ?? 'ERROR',
    );

  /** A rider is an active staff member whose grants cover the branch. */
  const rider = (scope: Scope = { brandId: ids.brand }) => {
    const staffId = uuidv7();
    riders.set(staffId, [grant(['delivery.update'], scope)]);
    return { staffId, actor: staff([grant(['delivery.update'], scope)], staffId) };
  };

  async function order(
    over: { branchId?: string | null; status?: string; marketId?: string; brandId?: string } = {},
  ) {
    const id = uuidv7();
    seq += 1;
    const brandId = over.brandId ?? ids.brand;
    const marketId = over.marketId ?? ids.market;
    const branchId = over.branchId === undefined ? ids.branchA : over.branchId;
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
        [id, brandId, marketId, `MH-${String(seq).padStart(6, '0')}`, addr, `idem-${id}`],
      );
      await client.query(
        `INSERT INTO order_line (id, brand_id, order_id, position, kind, name, quantity, unit_minor, discount_minor, tax_minor, total_minor)
         VALUES ($1,$2,$3,1,'PRODUCT','{"en":"Test"}',1,1000,0,48,1000)`,
        [uuidv7(), brandId, id],
      );
      await client.query(
        `UPDATE customer_order SET status = 'PENDING_PAYMENT', branch_id = $2 WHERE id = $1`,
        [id, branchId],
      );
      await client.query(
        `UPDATE customer_order SET status = 'CONFIRMED', confirmed_at = now() WHERE id = $1`,
        [id],
      );
      if (over.status && over.status !== 'CONFIRMED') {
        await client.query(`UPDATE customer_order SET status = $2::"OrderStatus" WHERE id = $1`, [
          id,
          over.status,
        ]);
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    return id;
  }
  const row = (id: string) => scoped((tx) => tx.customerOrder.findUniqueOrThrow({ where: { id } }));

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
        `INSERT INTO brand (id, slug, name, status, updated_at) VALUES
          ($1,'mh-a','Hard A','ACTIVE', now()), ($2,'mh-b','Hard B','ACTIVE', now())`,
        [ids.brand, ids.otherBrand],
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
      for (const [branch, market, country] of [
        [ids.branchA, ids.market, ae],
        [ids.branchB, ids.market, ae],
        [ids.branchOtherMarket, ids.otherMarket, other],
      ] as const) {
        await c.query(
          `INSERT INTO branch (id, code, name, country_id, timezone, updated_at) VALUES ($1,$2,$2,$3,'Asia/Dubai', now())`,
          [branch, `mh-${branch}`, country],
        );
        await c.query(
          `INSERT INTO branch_market (branch_id, market_id, country_id) VALUES ($1,$2,$3)`,
          [branch, market, country],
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
    orders = app.get(OrdersService);
    management = app.get(OrderManagementService);
    board = app.get(DeliveryBoardService);
    // Riders are staff users with their own grants; the database role tables are not under test here.
    jest
      .spyOn(app.get(AuthorizationService), 'loadGrants')
      .mockImplementation((id: string) => Promise.resolve(riders.get(id) ?? []));
  });

  afterAll(async () => {
    await app.close();
    await owner.query('TRUNCATE brand, branch, delivery_area CASCADE');
    await owner.query(
      `DELETE FROM staff_user WHERE email LIKE '%@example.test' AND full_name = 'Rider'`,
    );
    await db.$disconnect();
    await owner.end();
  });

  /** Marks staff ids as active staff users for the rider check. */
  const activate = async (...staffIds: string[]) => {
    for (const id of staffIds) {
      await owner.query(
        `INSERT INTO staff_user (id, email, full_name, status, password_hash, mfa_enrolled_at, updated_at) VALUES ($1,$2,'Rider','ACTIVE','x', now(), now())
         ON CONFLICT DO NOTHING`,
        [id, `${id}@example.test`],
      );
    }
  };
  // ------------------------------------------------------------------ isolation matrix

  describe('isolation matrix', () => {
    const forms = (id: string, riderStaffId: string) => ({
      get: (a: AdminActor) => orders.get(a, ids.brand, id),
      timeline: (a: AdminActor) => management.timeline(a, ids.brand, id),
      note: (a: AdminActor) =>
        management.addNote(a, ids.brand, id, { body: 'Hello there', internal: true }),
      hold: (a: AdminActor) => management.hold(a, ids.brand, id, { reason: 'Checking stock' }),
      rider: (a: AdminActor) => management.assignRider(a, ids.brand, id, { riderStaffId }),
      cancel: (a: AdminActor) => management.cancel(a, ids.brand, id, { reason: 'Not wanted' }),
    });
    const every = [
      'orders.view',
      'orders.edit',
      'orders.assign',
      'orders.cancel',
      'delivery.assign',
    ];

    it('hides an order at branch A from every action of a branch B actor (404, never a leak)', async () => {
      const id = await order({ branchId: ids.branchA });
      const r = rider();
      await activate(r.staffId);
      const atB = staff([grant(every, { brandId: ids.brand, branchId: ids.branchB })]);
      for (const [name, run] of Object.entries(forms(id, r.staffId))) {
        expect([name, await code(run(atB))]).toEqual([name, 'ORDER_NOT_FOUND']);
      }
      expect((await row(id)).status).toBe('CONFIRMED');
    });

    it('refuses every action to an actor of another brand, whatever the permissions', async () => {
      const id = await order();
      const r = rider();
      await activate(r.staffId);
      const stranger = staff([grant(every, { brandId: ids.otherBrand })]);
      for (const [name, run] of Object.entries(forms(id, r.staffId))) {
        expect([name, await code(run(stranger))]).toEqual([name, 'FORBIDDEN']);
      }
    });

    it('refuses the write actions to a viewer, and still lets the viewer read', async () => {
      const id = await order();
      const r = rider();
      await activate(r.staffId);
      const viewer = staff([grant(['orders.view'])]);
      const f = forms(id, r.staffId);
      expect(await code(f.get(viewer))).toBe('OK');
      expect(await code(f.timeline(viewer))).toBe('OK');
      for (const name of ['note', 'hold', 'rider', 'cancel'] as const) {
        expect([name, await code(f[name](viewer))]).toEqual([name, 'FORBIDDEN']);
      }
    });

    it('keeps the delivery board and the lists inside the actor scope', async () => {
      const a = await order({ branchId: ids.branchA });
      const b = await order({ branchId: ids.branchB });
      const atB = staff([
        grant(['orders.view', 'delivery.view'], { brandId: ids.brand, branchId: ids.branchB }),
      ]);
      const seen = (await board.board(atB, ids.brand, deliveryBoardQuery.parse({}))).items.map(
        (i: { orderId?: string; id?: string }) => i.orderId ?? i.id,
      );
      expect(seen).not.toContain(a);
      expect(seen.length === 0 || seen.includes(b)).toBe(true);
      const stranger = staff([
        grant(['orders.view', 'delivery.view'], { brandId: ids.otherBrand }),
      ]);
      expect(await code(board.board(stranger, ids.brand, deliveryBoardQuery.parse({})))).toBe(
        'FORBIDDEN',
      );
    });
  });

  // ------------------------------------------------------------------ concurrency

  describe('concurrency', () => {
    const canceller = () => staff([grant([...ALL, 'orders.cancel'])]);

    it('cancels an order once when two people cancel at the same time', async () => {
      const id = await order();
      const results = await Promise.all([
        code(management.cancel(canceller(), ids.brand, id, { reason: 'First person' })),
        code(management.cancel(canceller(), ids.brand, id, { reason: 'Second person' })),
      ]);
      expect(results.sort()).toEqual(['OK', 'ORDER_STATE_CONFLICT']);
      const timeline = await management.timeline(canceller(), ids.brand, id);
      const cancels = JSON.stringify(timeline).match(/CANCELLED/g) ?? [];
      expect(cancels.length).toBeGreaterThan(0);
      expect((await row(id)).status).toBe('CANCELLED');
    });

    it('gives an unassigned order one branch when two people assign at the same time', async () => {
      const id = await order({ branchId: null });
      const results = await Promise.all([
        code(management.assignBranch(manager(), ids.brand, id, { branchId: ids.branchA })),
        code(management.assignBranch(manager(), ids.brand, id, { branchId: ids.branchB })),
      ]);
      expect(results.sort()).toEqual(['OK', 'ORDER_STATE_CONFLICT']);
      expect((await row(id)).branchId).not.toBeNull();
    });

    it('keeps one live delivery assignment when two riders are assigned at the same time', async () => {
      const id = await order();
      const r1 = rider();
      const r2 = rider();
      await activate(r1.staffId, r2.staffId);
      await Promise.allSettled([
        management.assignRider(manager(), ids.brand, id, { riderStaffId: r1.staffId }),
        management.assignRider(manager(), ids.brand, id, { riderStaffId: r2.staffId }),
      ]);
      const detail = await orders.get(manager(), ids.brand, id);
      const live = detail.deliveryAssignments.filter(
        (x) => !['CANCELLED', 'FAILED', 'DELIVERED'].includes(x.status),
      );
      expect(live).toHaveLength(1);
    });

    it('does not cancel and deliver the same order both ways', async () => {
      const id = await order();
      const actor = canceller();
      const r = rider();
      await activate(r.staffId);
      const a = await management.assignRider(actor, ids.brand, id, { riderStaffId: r.staffId });
      await management.updateDelivery(r.actor, ids.brand, id, a.id, { status: 'OUT_FOR_DELIVERY' });
      const results = await Promise.all([
        code(management.updateDelivery(r.actor, ids.brand, id, a.id, { status: 'DELIVERED' })),
        code(management.cancel(actor, ids.brand, id, { reason: 'Changed my mind' })),
      ]);
      expect(results[1]).toBe('ORDER_STATE_CONFLICT');
      expect((await row(id)).status).not.toBe('CANCELLED');
    });
  });
});
