import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import { PrismaPg } from '@prisma/adapter-pg';
import type { Pool } from 'pg';
import { assignBranchSchema, deliveryUpdateSchema, orderReasonSchema } from '@matilda/validation';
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
import { DeliveryBoardService } from './delivery-board.service';
import { OrderManagementService } from './order-management.service';
import { OrdersService, orderListQuery } from './orders.service';
import { OverviewService } from './overview.service';

/**
 * Order management API (Phase 6 step 6.3) against a real database: scope of orders by market and
 * branch, notes, the timeline, hold and resume, branch assignment, and the rider and delivery
 * assignment. Orders are inserted directly in the state under test.
 */

const platform = { brandIds: [], platform: true } as const;
const addr = JSON.stringify({ line1: '1 Test Street' });

describe('order management (database)', () => {
  let app: INestApplication;
  let owner: Pool;
  let db: PrismaClient;
  let orders: OrdersService;
  let management: OrderManagementService;
  let board: DeliveryBoardService;
  let overview: OverviewService;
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
        [id, brandId, marketId, `MG-${String(seq).padStart(6, '0')}`, addr, `idem-${id}`],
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
          ($1,'mg-a','Mgmt A','ACTIVE', now()), ($2,'mg-b','Mgmt B','ACTIVE', now())`,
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
          [branch, `mg-${branch}`, country],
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
    overview = app.get(OverviewService);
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

  // ------------------------------------------------------------------ scope

  describe('scope of orders', () => {
    it('shows a brand-wide viewer every placed order, with the new filters', async () => {
      const a = await order({ branchId: ids.branchA });
      const b = await order({ branchId: ids.branchB });
      const viewer = staff([grant(['orders.view'])]);
      const all = await orders.list(viewer, ids.brand, orderListQuery.parse({ limit: 100 }));
      expect(all.items.map((o) => o.id)).toEqual(expect.arrayContaining([a, b]));
      const onlyB = await orders.list(
        viewer,
        ids.brand,
        orderListQuery.parse({ branchId: ids.branchB, source: 'WEBSITE' }),
      );
      expect(onlyB.items.map((o) => o.id)).toEqual([b]);
      expect(onlyB.items[0]).toMatchObject({ branchId: ids.branchB, source: 'WEBSITE' });
      const none = await orders.list(viewer, ids.brand, orderListQuery.parse({ source: 'PHONE' }));
      expect(none.total).toBe(0);
    });

    it('limits a branch-scoped viewer to the orders of their branch', async () => {
      const a = await order({ branchId: ids.branchA });
      const b = await order({ branchId: ids.branchB });
      const unassigned = await order({ branchId: null });
      const atB = staff([grant(['orders.view'], { brandId: ids.brand, branchId: ids.branchB })]);
      const list = await orders.list(atB, ids.brand, orderListQuery.parse({ limit: 100 }));
      const seen = list.items.map((o) => o.id);
      expect(seen).toContain(b);
      expect(seen).not.toContain(a);
      expect(seen).not.toContain(unassigned);
      expect(await code(orders.get(atB, ids.brand, b))).toBe('OK');
      expect(await code(orders.get(atB, ids.brand, a))).toBe('ORDER_NOT_FOUND');
      expect(await code(orders.get(atB, ids.brand, unassigned))).toBe('ORDER_NOT_FOUND');
    });

    it('limits a market-scoped viewer to the orders of their market', async () => {
      const here = await order({ branchId: ids.branchA });
      const there = await order({
        branchId: ids.branchOtherMarket,
        marketId: ids.otherMarket,
      });
      const atMarket = staff([
        grant(['orders.view'], { brandId: ids.brand, marketId: ids.otherMarket }),
      ]);
      const list = await orders.list(atMarket, ids.brand, orderListQuery.parse({ limit: 100 }));
      expect(list.items.map((o) => o.id)).toEqual([there]);
      expect(await code(orders.get(atMarket, ids.brand, here))).toBe('ORDER_NOT_FOUND');
    });

    it('refuses a viewer of another brand, and an actor without the permission', async () => {
      const id = await order();
      const stranger = staff([grant(['orders.view'], { brandId: ids.otherBrand })]);
      expect(await code(orders.list(stranger, ids.brand, orderListQuery.parse({})))).toBe(
        'FORBIDDEN',
      );
      const noView = staff([grant(['orders.edit'])]);
      expect(await code(orders.list(noView, ids.brand, orderListQuery.parse({})))).toBe(
        'FORBIDDEN',
      );
      expect(await code(orders.get(stranger, ids.brand, id))).toBe('FORBIDDEN');
    });

    it('hides the lines of old revisions, and shows notes and assignments in the detail', async () => {
      const id = await order();
      const detail = await orders.get(manager(), ids.brand, id);
      expect(detail).toMatchObject({
        currentRevision: 1,
        source: 'WEBSITE',
        notes: [],
        deliveryAssignments: [],
      });
      expect(detail.lines).toHaveLength(1);
    });
  });

  // ------------------------------------------------------------------ notes and timeline

  describe('notes and timeline', () => {
    it('adds a note, which shows in the detail and the timeline and is audited without its text', async () => {
      const id = await order();
      const actor = manager();
      const note = await management.addNote(actor, ids.brand, id, {
        body: 'Call the recipient before arriving, secret-door-code-1234',
        internal: true,
      });
      expect(note).toMatchObject({ internal: true, staffId: actor.staffId });
      const detail = await orders.get(actor, ids.brand, id);
      expect(detail.notes.map((n) => n.id)).toEqual([note.id]);
      const timeline = await management.timeline(actor, ids.brand, id);
      expect(timeline.entries.map((e) => e.type)).toEqual(expect.arrayContaining(['NOTE']));
      const audit = await scoped((tx) =>
        tx.auditLog.findMany({ where: { action: 'order.note_added', targetId: id } }),
      );
      expect(audit).toHaveLength(1);
      expect(
        JSON.stringify(audit, (_k, v: unknown) => (typeof v === 'bigint' ? Number(v) : v)),
      ).not.toContain('secret-door-code');
    });

    it('needs permission over the order: a staff member of another branch cannot add a note', async () => {
      const id = await order({ branchId: ids.branchA });
      const atB = staff([
        grant(['orders.view', 'orders.edit'], { brandId: ids.brand, branchId: ids.branchB }),
      ]);
      expect(
        await code(management.addNote(atB, ids.brand, id, { body: 'x', internal: true })),
      ).toBe('ORDER_NOT_FOUND');
      const viewOnly = staff([grant(['orders.view'])]);
      expect(
        await code(management.addNote(viewOnly, ids.brand, id, { body: 'x', internal: true })),
      ).toBe('FORBIDDEN');
      // Sees the order (brand-wide view) but may edit only at branch B.
      const split = staff([
        grant(['orders.view']),
        grant(['orders.edit'], { brandId: ids.brand, branchId: ids.branchB }),
      ]);
      expect(
        await code(management.addNote(split, ids.brand, id, { body: 'x', internal: true })),
      ).toBe('FORBIDDEN');
    });

    it('orders the timeline oldest first, with status changes and the reason', async () => {
      const id = await order();
      const actor = manager();
      await management.hold(actor, ids.brand, id, { reason: 'Waiting for the customer' });
      await management.addNote(actor, ids.brand, id, { body: 'Called, no answer', internal: true });
      const { entries } = await management.timeline(actor, ids.brand, id);
      const times = entries.map((e) => e.at);
      expect([...times].sort()).toEqual(times);
      expect(entries.find((e) => e.type === 'STATUS' && e.to === 'ON_HOLD')).toMatchObject({
        dimension: 'ORDER',
        from: 'CONFIRMED',
        reason: 'Waiting for the customer',
        actorStaffId: actor.staffId,
      });
    });
  });

  // ------------------------------------------------------------------ hold and resume

  describe('hold and resume', () => {
    it('puts a confirmed order on hold and resumes it, recording who and why', async () => {
      const id = await order();
      const actor = manager();
      expect(
        await management.hold(actor, ids.brand, id, { reason: 'Customer asked to wait' }),
      ).toEqual({
        id,
        status: 'ON_HOLD',
      });
      expect((await row(id)).status).toBe('ON_HOLD');
      expect(await code(management.hold(actor, ids.brand, id, { reason: 'Again please' }))).toBe(
        'ORDER_STATE_CONFLICT',
      );
      expect(
        await management.resume(actor, ids.brand, id, { reason: 'Customer is ready' }),
      ).toEqual({
        id,
        status: 'CONFIRMED',
      });
      const audit = await scoped((tx) =>
        tx.auditLog.findMany({
          where: { targetId: id, action: { in: ['order.hold', 'order.resume'] } },
        }),
      );
      expect(audit.map((a) => a.action).sort()).toEqual(['order.hold', 'order.resume']);
    });

    it('resumes an order whose production started to in progress', async () => {
      const id = await order({ status: 'IN_PROGRESS' });
      const actor = manager();
      await management.hold(actor, ids.brand, id, { reason: 'Oven broke down' });
      await scoped(
        (tx) =>
          tx.$executeRaw`UPDATE customer_order SET production_started_at = now() WHERE id = ${id}::uuid`,
      );
      expect(
        (await management.resume(actor, ids.brand, id, { reason: 'Oven repaired' })).status,
      ).toBe('IN_PROGRESS');
    });

    it('refuses closed orders, resuming an order not on hold, and a missing reason', async () => {
      const done = await order({ status: 'IN_PROGRESS' });
      await scoped(
        (tx) =>
          tx.$executeRaw`UPDATE customer_order SET status = 'COMPLETED' WHERE id = ${done}::uuid`,
      );
      const actor = manager();
      expect(await code(management.hold(actor, ids.brand, done, { reason: 'Too late now' }))).toBe(
        'ORDER_STATE_CONFLICT',
      );
      const live = await order();
      expect(await code(management.resume(actor, ids.brand, live, { reason: 'Not on hold' }))).toBe(
        'ORDER_STATE_CONFLICT',
      );
      expect(orderReasonSchema.safeParse({ reason: ' ' }).success).toBe(false);
      expect(orderReasonSchema.safeParse({ reason: 'ok' }).success).toBe(false);
    });
  });

  // ------------------------------------------------------------------ branch assignment

  describe('branch assignment', () => {
    it('gives an unassigned order its branch, once, only from a branch that serves the market', async () => {
      const id = await order({ branchId: null });
      const actor = manager();
      expect(
        await code(
          management.assignBranch(actor, ids.brand, id, { branchId: ids.branchOtherMarket }),
        ),
      ).toBe('ORDER_STATE_CONFLICT');
      expect(
        await management.assignBranch(actor, ids.brand, id, {
          branchId: ids.branchB,
          reason: 'Closest kitchen',
        }),
      ).toEqual({ id, branchId: ids.branchB });
      expect((await row(id)).branchId).toBe(ids.branchB);
      expect(
        await code(management.assignBranch(actor, ids.brand, id, { branchId: ids.branchA })),
      ).toBe('ORDER_STATE_CONFLICT');
      expect(assignBranchSchema.safeParse({ branchId: 'nope' }).success).toBe(false);
    });

    it('does not let a branch-limited actor assign an order to another branch', async () => {
      const id = await order({ branchId: null });
      const onlyA = staff([
        grant(['orders.view'], { brandId: ids.brand, marketId: ids.market }),
        grant(['orders.assign'], {
          brandId: ids.brand,
          marketId: ids.market,
          branchId: ids.branchA,
        }),
      ]);
      // An unassigned order is outside a branch-limited assign grant, so it is refused.
      expect(
        await code(management.assignBranch(onlyA, ids.brand, id, { branchId: ids.branchA })),
      ).toBe('FORBIDDEN');
    });
  });

  // ------------------------------------------------------------------ riders and delivery

  describe('riders and delivery', () => {
    it('assigns a rider, follows the trip to delivered, and completes an order in progress', async () => {
      const id = await order({ status: 'IN_PROGRESS' });
      const dispatcher = manager();
      const r = rider();
      await activate(r.staffId);
      const first = await management.assignRider(dispatcher, ids.brand, id, {
        riderStaffId: r.staffId,
      });
      expect(first).toMatchObject({ attempt: 1, status: 'ASSIGNED' });
      expect((await row(id)).fulfillmentStatus).toBe('ASSIGNED');

      expect(
        await code(
          management.updateDelivery(r.actor, ids.brand, id, first.id, { status: 'DELIVERED' }),
        ),
      ).toBe('ORDER_STATE_CONFLICT');
      await management.updateDelivery(r.actor, ids.brand, id, first.id, {
        status: 'OUT_FOR_DELIVERY',
      });
      expect((await row(id)).fulfillmentStatus).toBe('OUT_FOR_DELIVERY');
      const done = await management.updateDelivery(r.actor, ids.brand, id, first.id, {
        status: 'DELIVERED',
        proofNote: 'Handed to the recipient',
      });
      expect(done.status).toBe('DELIVERED');
      const after = await row(id);
      expect(after).toMatchObject({ fulfillmentStatus: 'DELIVERED', status: 'COMPLETED' });
      const detail = await orders.get(dispatcher, ids.brand, id);
      expect(detail.deliveryAssignments[0]).toMatchObject({
        status: 'DELIVERED',
        proofNote: 'Handed to the recipient',
      });
    });

    it('gives a failed delivery a reason and a new attempt', async () => {
      const id = await order();
      const dispatcher = manager();
      const r = rider();
      await activate(r.staffId);
      const first = await management.assignRider(dispatcher, ids.brand, id, {
        riderStaffId: r.staffId,
      });
      await management.updateDelivery(r.actor, ids.brand, id, first.id, {
        status: 'OUT_FOR_DELIVERY',
      });
      expect(deliveryUpdateSchema.safeParse({ status: 'FAILED' }).success).toBe(false);
      await management.updateDelivery(r.actor, ids.brand, id, first.id, {
        status: 'FAILED',
        failureReason: 'Nobody at the address',
      });
      expect((await row(id)).fulfillmentStatus).toBe('FAILED_DELIVERY');
      const second = await management.assignRider(dispatcher, ids.brand, id, {
        riderStaffId: r.staffId,
      });
      expect(second.attempt).toBe(2);
      expect((await row(id)).fulfillmentStatus).toBe('ASSIGNED');
    });

    it('changes the rider before departure, not after, and takes a rider off by cancelling', async () => {
      const id = await order();
      const dispatcher = manager();
      const one = rider();
      const two = rider();
      await activate(one.staffId, two.staffId);
      const a = await management.assignRider(dispatcher, ids.brand, id, {
        riderStaffId: one.staffId,
      });
      expect(
        await code(
          management.assignRider(dispatcher, ids.brand, id, { riderStaffId: one.staffId }),
        ),
      ).toBe('ORDER_STATE_CONFLICT');
      const changed = await management.assignRider(dispatcher, ids.brand, id, {
        riderStaffId: two.staffId,
      });
      expect(changed.id).toBe(a.id);
      // The rider cannot cancel; a dispatcher can.
      expect(
        await code(
          management.updateDelivery(two.actor, ids.brand, id, a.id, { status: 'CANCELLED' }),
        ),
      ).toBe('FORBIDDEN');
      await management.updateDelivery(dispatcher, ids.brand, id, a.id, { status: 'CANCELLED' });
      expect((await row(id)).fulfillmentStatus).toBe('UNASSIGNED');
      const b = await management.assignRider(dispatcher, ids.brand, id, {
        riderStaffId: one.staffId,
      });
      await management.updateDelivery(one.actor, ids.brand, id, b.id, {
        status: 'OUT_FOR_DELIVERY',
      });
      expect(
        await code(
          management.assignRider(dispatcher, ids.brand, id, { riderStaffId: two.staffId }),
        ),
      ).toBe('ORDER_STATE_CONFLICT');
    });

    it('accepts only an active rider who may deliver at the branch, and only the assigned rider moves the trip', async () => {
      const id = await order({ branchId: ids.branchA });
      const dispatcher = manager();
      const stranger = rider({ brandId: ids.brand, branchId: ids.branchB });
      const nobody = uuidv7();
      const suspended = rider();
      await activate(stranger.staffId, nobody, suspended.staffId);
      await owner.query(`UPDATE staff_user SET status = 'SUSPENDED' WHERE id = $1`, [
        suspended.staffId,
      ]);
      for (const riderStaffId of [stranger.staffId, nobody, suspended.staffId]) {
        expect(
          await code(management.assignRider(dispatcher, ids.brand, id, { riderStaffId })),
        ).toBe('ORDER_STATE_CONFLICT');
      }
      const good = rider({ brandId: ids.brand, branchId: ids.branchA });
      const other = rider({ brandId: ids.brand, branchId: ids.branchA });
      await activate(good.staffId, other.staffId);
      const a = await management.assignRider(dispatcher, ids.brand, id, {
        riderStaffId: good.staffId,
      });
      expect(
        await code(
          management.updateDelivery(other.actor, ids.brand, id, a.id, {
            status: 'OUT_FOR_DELIVERY',
          }),
        ),
      ).toBe('FORBIDDEN');
      // A rider cannot assign riders.
      expect(
        await code(
          management.assignRider(good.actor, ids.brand, id, { riderStaffId: other.staffId }),
        ),
      ).toBe('FORBIDDEN');
    });

    it('needs a branch and a live order before a rider can be assigned', async () => {
      const r = rider();
      await activate(r.staffId);
      const dispatcher = manager();
      const noBranch = await order({ branchId: null });
      expect(
        await code(
          management.assignRider(dispatcher, ids.brand, noBranch, { riderStaffId: r.staffId }),
        ),
      ).toBe('ORDER_STATE_CONFLICT');
      const held = await order();
      await management.hold(dispatcher, ids.brand, held, { reason: 'Customer on holiday' });
      expect(
        await code(
          management.assignRider(dispatcher, ids.brand, held, { riderStaffId: r.staffId }),
        ),
      ).toBe('ORDER_STATE_CONFLICT');
    });
  });

  // ------------------------------------------------------------------ cancel and amend

  describe('cancel and amend', () => {
    const canceller = () => staff([grant([...ALL, 'orders.cancel'])]);

    it('cancels an order and takes a rider who has not left off it', async () => {
      const id = await order();
      const actor = canceller();
      const r = rider();
      await activate(r.staffId);
      const a = await management.assignRider(actor, ids.brand, id, { riderStaffId: r.staffId });
      const done = await management.cancel(actor, ids.brand, id, { reason: 'Customer cancelled' });
      expect(done).toMatchObject({ status: 'CANCELLED', refundDueMinor: 0 });
      expect(await row(id)).toMatchObject({
        status: 'CANCELLED',
        fulfillmentStatus: 'UNASSIGNED',
        cancelledByStaffId: actor.staffId,
      });
      const detail = await orders.get(actor, ids.brand, id);
      expect(detail.deliveryAssignments.find((x) => x.id === a.id)?.status).toBe('CANCELLED');
      expect(detail.cancelReason).toBe('Customer cancelled');
    });

    it('will not cancel an order that is out for delivery or already closed', async () => {
      const id = await order();
      const actor = canceller();
      const r = rider();
      await activate(r.staffId);
      const a = await management.assignRider(actor, ids.brand, id, { riderStaffId: r.staffId });
      await management.updateDelivery(r.actor, ids.brand, id, a.id, { status: 'OUT_FOR_DELIVERY' });
      expect(await code(management.cancel(actor, ids.brand, id, { reason: 'Too late now' }))).toBe(
        'ORDER_STATE_CONFLICT',
      );
      await management.updateDelivery(r.actor, ids.brand, id, a.id, { status: 'DELIVERED' });
      expect(await code(management.cancel(actor, ids.brand, id, { reason: 'Already done' }))).toBe(
        'ORDER_STATE_CONFLICT',
      );
    });

    it('checks the permission over the order for both actions', async () => {
      const id = await order({ branchId: ids.branchA });
      const atB = staff([
        grant(['orders.view', 'orders.edit', 'orders.cancel'], {
          brandId: ids.brand,
          branchId: ids.branchB,
        }),
      ]);
      expect(await code(management.cancel(atB, ids.brand, id, { reason: 'Not my branch' }))).toBe(
        'ORDER_NOT_FOUND',
      );
      expect(
        await code(
          management.amend(atB, ids.brand, id, { reason: 'Not my branch', instructions: 'x' }),
        ),
      ).toBe('ORDER_NOT_FOUND');
      const viewOnly = staff([grant(['orders.view'])]);
      expect(await code(management.cancel(viewOnly, ids.brand, id, { reason: 'View only' }))).toBe(
        'FORBIDDEN',
      );
    });

    it('amends an order on hold, and records the revision in the timeline', async () => {
      const id = await order();
      const actor = canceller();
      await management.hold(actor, ids.brand, id, { reason: 'Waiting for the customer' });
      const done = await management.amend(actor, ids.brand, id, {
        reason: 'Customer sent the right phone number',
        contact: { phone: '+971500000099' },
      });
      expect(done).toMatchObject({ revision: 2, fields: ['contactPhone'] });
      expect(await row(id)).toMatchObject({
        currentRevision: 2,
        contactPhone: '+971500000099',
        status: 'ON_HOLD',
      });
      const { entries } = await management.timeline(actor, ids.brand, id);
      expect(entries.find((e) => e.type === 'REVISION')).toMatchObject({
        actorStaffId: actor.staffId,
      });
    });
  });

  // ------------------------------------------------------------------ delivery board, return, pickup (6.7)

  describe('delivery board, return and pickup', () => {
    const dispatcher = () => staff([grant([...ALL, 'delivery.view'])]);
    const outForDelivery = (r: ReturnType<typeof rider>, id: string, assignmentId: string) =>
      management.updateDelivery(r.actor, ids.brand, id, assignmentId, {
        status: 'OUT_FOR_DELIVERY',
      });

    it('shows a rider only their own open trips, with what they need to deliver', async () => {
      const id = await order({ branchId: ids.branchA });
      const actor = dispatcher();
      const mine = rider();
      const other = rider();
      await activate(mine.staffId, other.staffId);
      await management.assignRider(actor, ids.brand, id, { riderStaffId: mine.staffId });
      const list = await board.mine(mine.actor, ids.brand);
      expect(list.items.map((i) => i.order.id)).toEqual([id]);
      expect(list.items[0]).toMatchObject({
        status: 'ASSIGNED',
        order: { recipientName: 'Test Recipient', recipientPhone: '+971500000001', collect: null },
      });
      expect((await board.mine(other.actor, ids.brand)).items).toEqual([]);
    });

    it('tells the rider how much cash to collect on a cash on delivery order', async () => {
      const id = await order();
      await scoped((tx) =>
        tx.customerOrder.update({ where: { id }, data: { paymentStatus: 'COD_PENDING' } }),
      );
      const mine = rider();
      await activate(mine.staffId);
      await management.assignRider(dispatcher(), ids.brand, id, { riderStaffId: mine.staffId });
      const [trip] = (await board.mine(mine.actor, ids.brand)).items;
      expect(trip!.order.collect).toEqual({ amountMinor: 1000, currency: 'AED' });
    });

    it('limits the dispatcher board by branch scope and filters', async () => {
      const a = await order({ branchId: ids.branchA });
      const b = await order({ branchId: ids.branchB });
      const actor = dispatcher();
      const r = rider();
      await activate(r.staffId);
      await management.assignRider(actor, ids.brand, a, { riderStaffId: r.staffId });
      await management.assignRider(actor, ids.brand, b, { riderStaffId: r.staffId });
      const atB = staff([grant(['delivery.view'], { brandId: ids.brand, branchId: ids.branchB })]);
      const seen = (await board.board(atB, ids.brand, {})).items.map((i) => i.order.id);
      expect(seen).toContain(b);
      expect(seen).not.toContain(a);
      const byBranch = await board.board(actor, ids.brand, { branchId: ids.branchA });
      expect(byBranch.items.map((i) => i.order.id)).toContain(a);
      expect(byBranch.items.map((i) => i.order.id)).not.toContain(b);
      expect(await code(board.board(staff([grant(['orders.view'])]), ids.brand, {}))).toBe(
        'FORBIDDEN',
      );
    });

    it('keeps goods in the branch until production is finished', async () => {
      const id = await order({ status: 'IN_PROGRESS' });
      const line = await scoped((tx) => tx.orderLine.findFirstOrThrow({ where: { orderId: id } }));
      const task = await scoped((tx) =>
        tx.productionTask.create({
          data: {
            brandId: ids.brand,
            orderId: id,
            orderLineId: line.id,
            branchId: ids.branchA,
            dueAt: new Date(),
          },
        }),
      );
      const r = rider();
      await activate(r.staffId);
      const a = await management.assignRider(dispatcher(), ids.brand, id, {
        riderStaffId: r.staffId,
      });
      expect(await code(outForDelivery(r, id, a.id))).toBe('ORDER_STATE_CONFLICT');
      await scoped((tx) =>
        tx.productionTask.update({ where: { id: task.id }, data: { status: 'IN_PREPARATION' } }),
      );
      await scoped((tx) =>
        tx.productionTask.update({ where: { id: task.id }, data: { status: 'READY' } }),
      );
      expect(await code(outForDelivery(r, id, a.id))).toBe('OK');
    });

    it('marks a failed delivery as returned, and only then', async () => {
      const id = await order();
      const actor = dispatcher();
      const r = rider();
      await activate(r.staffId);
      const a = await management.assignRider(actor, ids.brand, id, { riderStaffId: r.staffId });
      expect(
        await code(management.markReturned(actor, ids.brand, id, { reason: 'Not yet failed' })),
      ).toBe('ORDER_STATE_CONFLICT');
      await outForDelivery(r, id, a.id);
      await management.updateDelivery(r.actor, ids.brand, id, a.id, {
        status: 'FAILED',
        failureReason: 'Nobody home',
      });
      expect(
        await code(management.markReturned(r.actor, ids.brand, id, { reason: 'Rider cannot' })),
      ).toBe('FORBIDDEN');
      const done = await management.markReturned(actor, ids.brand, id, {
        reason: 'Recipient unreachable, back at the branch',
      });
      expect(done.fulfillmentStatus).toBe('RETURNED');
      expect((await row(id)).fulfillmentStatus).toBe('RETURNED');
    });

    it('runs pickup: ready, then picked up, which completes an order in progress', async () => {
      const id = await order({ status: 'IN_PROGRESS' });
      const actor = dispatcher();
      expect(await code(management.pickup(actor, ids.brand, id, { status: 'PICKED_UP' }))).toBe(
        'ORDER_STATE_CONFLICT',
      );
      await management.pickup(actor, ids.brand, id, { status: 'PICKUP_READY' });
      expect((await row(id)).fulfillmentStatus).toBe('PICKUP_READY');
      await management.pickup(actor, ids.brand, id, { status: 'PICKED_UP' });
      expect(await row(id)).toMatchObject({ fulfillmentStatus: 'PICKED_UP', status: 'COMPLETED' });
    });

    it('will not mark pickup ready while a rider is assigned, or without a branch', async () => {
      const actor = dispatcher();
      const id = await order();
      const r = rider();
      await activate(r.staffId);
      await management.assignRider(actor, ids.brand, id, { riderStaffId: r.staffId });
      expect(await code(management.pickup(actor, ids.brand, id, { status: 'PICKUP_READY' }))).toBe(
        'ORDER_STATE_CONFLICT',
      );
      const noBranch = await order({ branchId: null });
      expect(
        await code(management.pickup(actor, ids.brand, noBranch, { status: 'PICKUP_READY' })),
      ).toBe('ORDER_STATE_CONFLICT');
    });
  });

  it('reports the Home figures only for the orders the person may see', async () => {
    const before = await overview.get(manager(), ids.brand, {});
    const atBranchB = staff([
      grant(['orders.view'], { brandId: ids.brand, branchId: ids.branchB }),
    ]);
    const branchBefore = await overview.get(atBranchB, ids.brand, {});

    await order({ branchId: ids.branchA });
    await order({ branchId: ids.branchB });
    await order({ branchId: ids.branchB, status: 'CANCELLED' });

    const after = await overview.get(manager(), ids.brand, {});
    expect(after.today.orders).toBe(before.today.orders + 2);

    const orders = app.get(OrdersService);
    const base = { page: 1, limit: 100 };
    const all = await orders.list(manager(), ids.brand, base);
    const waiting = await orders.list(manager(), ids.brand, { ...base, view: 'needs_action' });
    expect(waiting.total).toBe(all.counts.needsAction);
    const later = await orders.list(manager(), ids.brand, {
      ...base,
      view: 'scheduled',
      sort: 'delivery',
      today: '2000-01-01',
    });
    for (const o of later.items) expect(o.status).not.toBe('CANCELLED');
    expect(after.previous.orders).toBe(before.previous.orders);
    for (const s of after.slots) {
      expect(s.delivered + s.out + s.preparing + s.waiting).toBe(s.total);
    }
    const total = (o: typeof after) => o.today.sales[0]?.totalMinor ?? 0;
    expect(total(after)).toBe(total(before) + 2000);
    // No catalog grant, so the catalog figure is withheld rather than reported as zero.
    expect(after.attention.productsWithoutPrice).toBeNull();

    const branchAfter = await overview.get(atBranchB, ids.brand, {});
    expect(branchAfter.today.orders).toBe(branchBefore.today.orders + 1);
    expect(branchAfter.branches.map((b) => b.branchId)).toEqual([ids.branchB]);
    // Asking for a branch outside the grant gives nothing, not that branch's figures.
    const other = await overview.get(atBranchB, ids.brand, { branchId: ids.branchA });
    expect(other.today.orders).toBe(0);

    await expect(overview.get(manager(), ids.otherBrand, {})).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });
});
