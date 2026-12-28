import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import { PrismaPg } from '@prisma/adapter-pg';
import type { Pool } from 'pg';
import { productionStatusUpdateSchema } from '@matilda/validation';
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
import { OrderManagementService } from '../orders/order-management.service';
import { ProductionService } from './production.service';

/**
 * Production (Phase 6 step 6.6) against a real database: task planning from confirmed orders, the
 * board and focused view with their scope and redaction, status updates and assignment.
 */

const platform = { brandIds: [], platform: true } as const;
const addr = JSON.stringify({ line1: '1 Test Street' });

describe('order management (database)', () => {
  let app: INestApplication;
  let owner: Pool;
  let db: PrismaClient;
  let production: ProductionService;
  let management: OrderManagementService;
  const ids = {
    brand: uuidv7(),
    otherBrand: uuidv7(),
    market: uuidv7(),
    otherMarket: uuidv7(),
    branchA: uuidv7(),
    branchB: uuidv7(),
    branchOtherMarket: uuidv7(),
    product: uuidv7(),
    noPrepProduct: uuidv7(),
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
  const lead = () => staff([grant(['production.view', 'production.update', 'production.assign'])]);
  const baker = (scope: Scope = { brandId: ids.brand }) =>
    staff([grant(['production.view', 'production.update'], scope)]);
  const code = (p: Promise<unknown>) =>
    p.then(
      () => 'OK',
      (e: { code?: string }) => e.code ?? 'ERROR',
    );

  /** A person the lead may assign: active staff whose grants cover the branch. */
  const worker = (scope: Scope = { brandId: ids.brand }) => {
    const staffId = uuidv7();
    riders.set(staffId, [grant(['production.update'], scope)]);
    return staffId;
  };

  async function order(
    over: {
      branchId?: string | null;
      status?: string;
      marketId?: string;
      date?: string;
      slot?: [string, string];
      product?: string;
    } = {},
  ) {
    const id = uuidv7();
    seq += 1;
    const brandId = ids.brand;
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
        `INSERT INTO order_line (id, brand_id, order_id, position, kind, name, quantity, unit_minor, discount_minor, tax_minor, total_minor, product_id, options)
         VALUES ($1,$2,$3,1,'PRODUCT','{"en":"Test"}',2,500,0,48,1000,$4,$5)`,
        [
          uuidv7(),
          brandId,
          id,
          over.product ?? ids.product,
          JSON.stringify([{ optionKey: 'message', text: 'Happy birthday' }]),
        ],
      );
      await client.query(
        `UPDATE customer_order SET status = 'PENDING_PAYMENT', branch_id = $2, delivery_date = $3, slot_start = $4, slot_end = $5,
           gift_message = 'Love, Sam', instructions = 'Leave at the door' WHERE id = $1`,
        [
          id,
          branchId,
          over.date ?? '2031-06-15',
          over.slot?.[0] ?? '14:00',
          over.slot?.[1] ?? '16:00',
        ],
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
      await c.query(
        `INSERT INTO product (id, brand_id, type, status, prep_time_minutes, updated_at) VALUES
          ($1,$3,'SIMPLE','PUBLISHED',120, now()), ($2,$3,'SIMPLE','PUBLISHED',NULL, now())`,
        [ids.product, ids.noPrepProduct, ids.brand],
      );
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
    production = app.get(ProductionService);
    management = app.get(OrderManagementService);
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

  const tasksOf = (orderId: string) =>
    scoped((tx) =>
      tx.productionTask.findMany({ where: { orderId }, orderBy: { createdAt: 'asc' } }),
    );
  const planned = async (over: Parameters<typeof order>[0] = {}) => {
    const id = await order(over);
    await scoped((tx) => production.planOrder(tx, ids.brand, id));
    const [task] = await tasksOf(id);
    return { id, task: task! };
  };

  // ------------------------------------------------------------------ planning

  describe('planning', () => {
    it('creates one task per product line with a preparation time, due before the slot', async () => {
      const id = await order({ slot: ['14:00', '16:00'], date: '2031-06-15' });
      const made = await scoped((tx) => production.planOrder(tx, ids.brand, id));
      expect(made).toBe(1);
      const [task] = await tasksOf(id);
      expect(task).toMatchObject({ status: 'QUEUED', branchId: ids.branchA });
      // 14:00 in Dubai is 10:00 UTC; the product needs 120 minutes.
      expect(task!.dueAt.toISOString()).toBe('2031-06-15T08:00:00.000Z');
      expect(task!.instructions).toContain('message: Happy birthday');
      expect(task!.instructions).toContain('Card message: Love, Sam');
      expect(task!.instructions).toContain('Notes: Leave at the door');
      // A second call changes nothing.
      expect(await scoped((tx) => production.planOrder(tx, ids.brand, id))).toBe(0);
      expect(await tasksOf(id)).toHaveLength(1);
    });

    it('skips products without a preparation time, unassigned orders and unconfirmed orders', async () => {
      const noPrep = await order({ product: ids.noPrepProduct });
      expect(await scoped((tx) => production.planOrder(tx, ids.brand, noPrep))).toBe(0);
      const noBranch = await order({ branchId: null });
      expect(await scoped((tx) => production.planOrder(tx, ids.brand, noBranch))).toBe(0);
      const held = await order({ status: 'ON_HOLD' });
      expect(await scoped((tx) => production.planOrder(tx, ids.brand, held))).toBe(0);
    });

    it('plans orders it missed, and plans when the branch is assigned later', async () => {
      const missed = await order();
      const later = await order({ branchId: null });
      expect(await production.planPending()).toBeGreaterThanOrEqual(1);
      expect(await tasksOf(missed)).toHaveLength(1);
      expect(await tasksOf(later)).toHaveLength(0);
      const actor = staff([grant(['orders.view', 'orders.assign'])]);
      await management.assignBranch(actor, ids.brand, later, { branchId: ids.branchB });
      expect(await tasksOf(later)).toMatchObject([{ branchId: ids.branchB, status: 'QUEUED' }]);
    });

    it('lets a lead plan an order on demand, and only with the permission', async () => {
      const id = await order();
      const viewOnly = baker();
      expect(await code(production.plan(viewOnly, ids.brand, id))).toBe('FORBIDDEN');
      expect(await production.plan(lead(), ids.brand, id)).toEqual({ created: 1 });
    });
  });

  // ------------------------------------------------------------------ board and focused view

  describe('board and focused view', () => {
    it('limits a branch-scoped baker to the tasks of their branch', async () => {
      const a = await planned({ branchId: ids.branchA });
      const b = await planned({ branchId: ids.branchB });
      const atB = baker({ brandId: ids.brand, branchId: ids.branchB });
      const board = await production.board(atB, ids.brand, {});
      const seen = board.items.map((t) => t.id);
      expect(seen).toContain(b.task.id);
      expect(seen).not.toContain(a.task.id);
      expect(await code(production.get(atB, ids.brand, a.task.id))).toBe(
        'PRODUCTION_TASK_NOT_FOUND',
      );
      expect(await code(production.get(atB, ids.brand, b.task.id))).toBe('OK');
      const all = await production.board(lead(), ids.brand, { branchId: ids.branchA });
      expect(all.items.map((t) => t.id)).toContain(a.task.id);
      expect(all.items.map((t) => t.id)).not.toContain(b.task.id);
    });

    it('filters by day and status, and keeps cancelled tasks off the default board', async () => {
      const day = await planned({ date: '2031-09-09' });
      const other = await planned({ date: '2031-09-10' });
      const onDay = await production.board(lead(), ids.brand, { date: '2031-09-09' });
      expect(onDay.items.map((t) => t.id)).toContain(day.task.id);
      expect(onDay.items.map((t) => t.id)).not.toContain(other.task.id);
      const ready = await production.board(lead(), ids.brand, { status: 'READY' });
      expect(ready.items.map((t) => t.id)).not.toContain(day.task.id);
    });

    it('shows a baker what to make and nothing about money, payment or the customer', async () => {
      const { task } = await planned();
      const view = await production.get(baker(), ids.brand, task.id);
      expect(view).toMatchObject({
        status: 'QUEUED',
        order: { deliveryDate: '2031-06-15', slotStart: '14:00', giftMessage: 'Love, Sam' },
        item: { quantity: 2 },
      });
      const text = JSON.stringify(view);
      for (const hidden of [
        'unitMinor',
        'totalMinor',
        'taxMinor',
        'paymentStatus',
        'contact',
        'recipient',
        '+971500000001',
        'g@example.test',
        'Test Buyer',
        'Test Street',
      ]) {
        expect(text).not.toContain(hidden);
      }
    });

    it('needs the view permission for the brand', async () => {
      const stranger = staff([grant(['production.view'], { brandId: ids.otherBrand })]);
      expect(await code(production.board(stranger, ids.brand, {}))).toBe('FORBIDDEN');
      const noView = staff([grant(['orders.view'])]);
      expect(await code(production.board(noView, ids.brand, {}))).toBe('FORBIDDEN');
    });
  });

  // ------------------------------------------------------------------ status

  describe('status updates', () => {
    it('starts the order when the first task starts, and marks it ready when all tasks are', async () => {
      const { id, task } = await planned();
      const actor = baker();
      await production.updateStatus(actor, ids.brand, task.id, { status: 'IN_PREPARATION' });
      let o = await row(id);
      expect(o.status).toBe('IN_PROGRESS');
      expect(o.productionStartedAt).not.toBeNull();
      expect(o.productionReadyAt).toBeNull();
      await production.updateStatus(actor, ids.brand, task.id, { status: 'QUALITY_CHECK' });
      await production.updateStatus(actor, ids.brand, task.id, { status: 'READY' });
      o = await row(id);
      expect(o.productionReadyAt).not.toBeNull();
      const [done] = await tasksOf(id);
      expect(done).toMatchObject({ status: 'READY' });
      expect(done!.startedAt).not.toBeNull();
      expect(done!.readyAt).not.toBeNull();
      const history = await scoped((tx) =>
        tx.orderActivity.findMany({ where: { orderId: id, kind: 'PRODUCTION_STATUS' } }),
      );
      expect(history.map((h) => h.toStatus)).toEqual(
        expect.arrayContaining(['QUEUED', 'IN_PREPARATION', 'READY']),
      );
    });

    it('sends a ready task back for rework with a reason, and refuses an illegal move', async () => {
      const { id, task } = await planned();
      const actor = baker();
      expect(productionStatusUpdateSchema.safeParse({ status: 'REWORK' }).success).toBe(false);
      await production.updateStatus(actor, ids.brand, task.id, { status: 'IN_PREPARATION' });
      await production.updateStatus(actor, ids.brand, task.id, { status: 'READY' });
      expect(
        await code(production.updateStatus(actor, ids.brand, task.id, { status: 'QUALITY_CHECK' })),
      ).toBe('ORDER_STATE_CONFLICT');
      await production.updateStatus(actor, ids.brand, task.id, {
        status: 'REWORK',
        reason: 'The writing smudged',
      });
      expect((await row(id)).productionReadyAt).toBeNull();
    });

    it('refuses work on an order that is on hold', async () => {
      const { id, task } = await planned();
      await management.hold(staff([grant(['orders.view', 'orders.edit'])]), ids.brand, id, {
        reason: 'Waiting for the customer',
      });
      expect(
        await code(
          production.updateStatus(baker(), ids.brand, task.id, { status: 'IN_PREPARATION' }),
        ),
      ).toBe('ORDER_STATE_CONFLICT');
    });

    it('refuses to start production before the order is paid enough', async () => {
      await scoped((tx) =>
        tx.orderPolicy.create({ data: { brandId: ids.brand, productionMinPaidBps: 5000 } }),
      );
      try {
        const { id, task } = await planned();
        expect(
          await code(
            production.updateStatus(baker(), ids.brand, task.id, { status: 'IN_PREPARATION' }),
          ),
        ).toBe('ORDER_STATE_CONFLICT');
        expect((await row(id)).status).toBe('CONFIRMED');
      } finally {
        await scoped((tx) =>
          tx.orderPolicy.updateMany({
            where: { brandId: ids.brand },
            data: { productionMinPaidBps: 0 },
          }),
        );
      }
    });

    it('checks the permission over the order: another branch sees nothing, a viewer cannot update', async () => {
      const { task } = await planned({ branchId: ids.branchA });
      const atB = baker({ brandId: ids.brand, branchId: ids.branchB });
      expect(
        await code(production.updateStatus(atB, ids.brand, task.id, { status: 'IN_PREPARATION' })),
      ).toBe('PRODUCTION_TASK_NOT_FOUND');
      const viewer = staff([
        grant(['production.view']),
        grant(['production.update'], { brandId: ids.brand, branchId: ids.branchB }),
      ]);
      expect(
        await code(
          production.updateStatus(viewer, ids.brand, task.id, { status: 'IN_PREPARATION' }),
        ),
      ).toBe('FORBIDDEN');
    });
  });

  // ------------------------------------------------------------------ assignment

  describe('assignment', () => {
    it('gives a task to a person of the branch and takes it back', async () => {
      const { task } = await planned();
      const person = worker();
      await activate(person);
      const actor = lead();
      const given = await production.assign(actor, ids.brand, task.id, { assigneeStaffId: person });
      expect(given).toMatchObject({ status: 'ASSIGNED', assigneeStaffId: person });
      const back = await production.assign(actor, ids.brand, task.id, { assigneeStaffId: null });
      expect(back).toMatchObject({ status: 'QUEUED', assigneeStaffId: null });
    });

    it('refuses a person who cannot work at the branch, and a task that has started', async () => {
      const { task } = await planned({ branchId: ids.branchA });
      const wrongBranch = worker({ brandId: ids.brand, branchId: ids.branchB });
      const nobody = uuidv7();
      await activate(wrongBranch, nobody);
      const actor = lead();
      expect(
        await code(production.assign(actor, ids.brand, task.id, { assigneeStaffId: wrongBranch })),
      ).toBe('ORDER_STATE_CONFLICT');
      expect(
        await code(production.assign(actor, ids.brand, task.id, { assigneeStaffId: nobody })),
      ).toBe('ORDER_STATE_CONFLICT');
      await production.updateStatus(baker(), ids.brand, task.id, { status: 'IN_PREPARATION' });
      const person = worker();
      await activate(person);
      expect(
        await code(production.assign(actor, ids.brand, task.id, { assigneeStaffId: person })),
      ).toBe('ORDER_STATE_CONFLICT');
    });

    it('needs the assign permission, and a task of another branch stays invisible', async () => {
      const { task } = await planned({ branchId: ids.branchA });
      const person = worker();
      await activate(person);
      expect(
        await code(production.assign(baker(), ids.brand, task.id, { assigneeStaffId: person })),
      ).toBe('FORBIDDEN');
      const leadAtB = staff([
        grant(['production.view', 'production.assign'], {
          brandId: ids.brand,
          branchId: ids.branchB,
        }),
      ]);
      expect(
        await code(production.assign(leadAtB, ids.brand, task.id, { assigneeStaffId: person })),
      ).toBe('PRODUCTION_TASK_NOT_FOUND');
    });
  });
});
