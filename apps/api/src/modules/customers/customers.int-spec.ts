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
import { NotificationsService } from '../notifications/notifications.service';
import { CustomerOrdersService } from '../orders/customer-orders.service';
import { CustomersService } from './customers.service';

/**
 * Staff customers and the customer order API (Phase 6 step 6.11) against a real database: the list
 * and profile with their scope, edits and notes, a customer's own orders, the guest lookup, the
 * in-app inbox and the channel switches.
 */

const platform = { brandIds: [], platform: true } as const;
const addr = JSON.stringify({ line1: '1 Test Street' });

describe('customers and customer orders (database)', () => {
  let app: INestApplication;
  let owner: Pool;
  let db: PrismaClient;
  let customers: CustomersService;
  let customerOrders: CustomerOrdersService;
  let notifications: NotificationsService;
  const ids = { brand: uuidv7(), market: uuidv7(), branchA: uuidv7(), branchB: uuidv7() };
  let seq = 0;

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
  const code = (p: Promise<unknown>) =>
    p.then(
      () => 'OK',
      (e: { code?: string }) => e.code ?? 'ERROR',
    );

  async function customer(over: { name?: string; email?: string; language?: string } = {}) {
    const c = await scoped((tx) =>
      tx.customer.create({
        data: {
          brandId: ids.brand,
          email: over.email ?? `c${uuidv7()}@example.test`,
          passwordHash: 'secret-hash',
          fullName: over.name ?? 'Test Customer',
          preferredLanguage: over.language ?? null,
        },
      }),
    );
    return c.id;
  }

  async function order(
    over: {
      customerId?: string | null;
      email?: string;
      branchId?: string;
      draft?: boolean;
      cancelled?: boolean;
    } = {},
  ) {
    const id = uuidv7();
    seq += 1;
    const number = `CU-${String(seq).padStart(6, '0')}`;
    const client = await owner.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.platform', 'on', true)`);
      await client.query(
        `INSERT INTO customer_order (id, brand_id, market_id, number, currency_code, subtotal_minor, discount_minor,
           delivery_fee_minor, tax_minor, total_minor, tax_inclusive, customer_id, guest_email, guest_phone, contact_name,
           contact_email, contact_phone, recipient_name, recipient_phone, delivery_address, idempotency_key, updated_at)
         VALUES ($1,$2,$3,$4,'AED',1000,0,0,48,1000,true,$5,$6,'+971500000000','Test Buyer',
           $7,'+971500000000','Test Recipient','+971500000001',$8,$9, now())`,
        [
          id,
          ids.brand,
          ids.market,
          number,
          over.customerId ?? null,
          over.customerId ? null : (over.email ?? 'guest@example.test'),
          over.email ?? (over.customerId ? 'member@example.test' : 'guest@example.test'),
          addr,
          `idem-${id}`,
        ],
      );
      await client.query(
        `INSERT INTO order_line (id, brand_id, order_id, position, kind, name, quantity, unit_minor, discount_minor, tax_minor, total_minor)
         VALUES ($1,$2,$3,1,'PRODUCT','{"en":"Rose bouquet"}',2,500,0,48,1000)`,
        [uuidv7(), ids.brand, id],
      );
      if (!over.draft) {
        await client.query(
          `UPDATE customer_order SET status = 'PENDING_PAYMENT', branch_id = $2 WHERE id = $1`,
          [id, over.branchId ?? ids.branchA],
        );
        await client.query(
          `UPDATE customer_order SET status = 'CONFIRMED', confirmed_at = now() WHERE id = $1`,
          [id],
        );
        if (over.cancelled) {
          await client.query(
            `UPDATE customer_order SET status = 'CANCELLED', cancelled_at = now(), cancel_reason = 'Internal reason' WHERE id = $1`,
            [id],
          );
        }
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    return { id, number };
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
    const c = await owner.connect();
    try {
      await c.query('BEGIN');
      await c.query(`SELECT set_config('app.platform', 'on', true)`);
      await c.query(
        `INSERT INTO brand (id, slug, name, status, updated_at) VALUES ($1,'cu-a','Customers A','ACTIVE', now())`,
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
          [branch, `cu-${branch}`, ae],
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
    customers = app.get(CustomersService);
    customerOrders = app.get(CustomerOrdersService);
    notifications = app.get(NotificationsService);
  });

  afterAll(async () => {
    await app.close();
    await owner.query('TRUNCATE brand, branch, delivery_area CASCADE');
    await db.$disconnect();
    await owner.end();
  });

  // ------------------------------------------------------------------ staff

  describe('staff list and profile', () => {
    it('lists customers with order counts, filters and pages, without secrets', async () => {
      const ayla = await customer({ name: 'Ayla Zebra', email: 'ayla.zebra@example.test' });
      await order({ customerId: ayla });
      await order({ customerId: ayla });
      await order({ customerId: ayla, cancelled: true });
      await order({ customerId: ayla, draft: true });
      const viewer = staff(['customers.view']);
      const found = await customers.list(viewer, ids.brand, { q: 'zebra', page: 1, limit: 25 });
      expect(found.total).toBe(1);
      expect(found.items[0]).toMatchObject({ id: ayla, fullName: 'Ayla Zebra', orderCount: 2 });
      expect(found.items[0]!.lastOrderAt).not.toBeNull();
      expect(JSON.stringify(found)).not.toContain('secret-hash');
      const byEmail = await customers.list(viewer, ids.brand, {
        q: 'AYLA.ZEBRA',
        page: 1,
        limit: 25,
      });
      expect(byEmail.total).toBe(1);
      await customer();
      await customer();
      const paged = await customers.list(viewer, ids.brand, { page: 1, limit: 2 });
      expect(paged.items).toHaveLength(2);
      expect(paged.total).toBeGreaterThanOrEqual(3);
      expect(
        (await customers.list(viewer, ids.brand, { status: 'SUSPENDED', page: 1, limit: 25 }))
          .total,
      ).toBe(0);
    });

    it('needs the permission over the whole brand', async () => {
      expect(
        await code(customers.list(staff(['orders.view']), ids.brand, { page: 1, limit: 5 })),
      ).toBe('FORBIDDEN');
      const branchOnly = staff(['customers.view'], { brandId: ids.brand, branchId: ids.branchA });
      expect(await code(customers.list(branchOnly, ids.brand, { page: 1, limit: 5 }))).toBe(
        'FORBIDDEN',
      );
    });

    it('shows a profile, with only the orders the staff member may see', async () => {
      const id = await customer({ name: 'Profile Person' });
      const atA = await order({ customerId: id, branchId: ids.branchA });
      const atB = await order({ customerId: id, branchId: ids.branchB });
      await scoped((tx) =>
        tx.customerNotificationPreference.create({
          data: { brandId: ids.brand, customerId: id, channel: 'EMAIL', enabled: false },
        }),
      );
      const everything = staff(['customers.view', 'orders.view']);
      const full = await customers.get(everything, ids.brand, id);
      expect(full.orders.map((o) => o.id).sort()).toEqual([atA.id, atB.id].sort());
      expect(full.notificationPreferences).toEqual([{ channel: 'EMAIL', enabled: false }]);
      expect(JSON.stringify(full)).not.toContain('secret-hash');
      const limited = {
        staffId: uuidv7(),
        sessionId: uuidv7(),
        grants: [
          grant(['customers.view']),
          grant(['orders.view'], { brandId: ids.brand, branchId: ids.branchB }),
        ],
      };
      const partial = await customers.get(limited, ids.brand, id);
      expect(partial.orders.map((o) => o.id)).toEqual([atB.id]);
      const noOrders = await customers.get(staff(['customers.view']), ids.brand, id);
      expect(noOrders.orders).toEqual([]);
      expect(await code(customers.get(everything, ids.brand, uuidv7()))).toBe('CUSTOMER_NOT_FOUND');
    });

    it('corrects name, phone and language, and audits which fields changed', async () => {
      const id = await customer({ name: 'Before Name' });
      const editor = staff(['customers.edit']);
      const done = await customers.update(editor, ids.brand, id, {
        fullName: 'After Name',
        phone: '+971500000009',
        preferredLanguage: 'ar',
      });
      expect(done).toMatchObject({
        fullName: 'After Name',
        phone: '+971500000009',
        preferredLanguage: 'ar',
      });
      const audit = await scoped((tx) =>
        tx.auditLog.findFirstOrThrow({
          where: { action: 'customer.update', targetId: id },
          orderBy: { occurredAt: 'desc' },
        }),
      );
      expect(JSON.stringify(audit.after)).toContain('fullName');
      expect(JSON.stringify(audit.after)).not.toContain('971500000009');
      expect(
        await code(customers.update(staff(['customers.view']), ids.brand, id, { fullName: 'X' })),
      ).toBe('FORBIDDEN');
      expect(await code(customers.update(editor, ids.brand, uuidv7(), { fullName: 'X' }))).toBe(
        'CUSTOMER_NOT_FOUND',
      );
    });

    it('keeps internal notes on a customer', async () => {
      const id = await customer();
      const noter = staff(['customers.notes', 'customers.view']);
      const note = await customers.addNote(noter, ids.brand, id, {
        body: 'Prefers morning delivery',
      });
      expect(note).toMatchObject({ body: 'Prefers morning delivery', staffId: noter.staffId });
      const profile = await customers.get(noter, ids.brand, id);
      expect(profile.notes.map((n) => n.body)).toEqual(['Prefers morning delivery']);
      expect(
        await code(customers.addNote(staff(['customers.view']), ids.brand, id, { body: 'x' })),
      ).toBe('FORBIDDEN');
    });
  });

  // ------------------------------------------------------------------ customer orders

  describe("a customer's own orders", () => {
    it('lists only their own placed orders, and opens them without staff details', async () => {
      const mine = await customer();
      const theirs = await customer();
      const a = await order({ customerId: mine });
      await order({ customerId: mine, draft: true });
      const other = await order({ customerId: theirs });
      const list = await customerOrders.list(ids.brand, mine, 1, 10);
      expect(list.items.map((o) => o.id)).toEqual([a.id]);
      expect(list.items[0]).toMatchObject({ number: a.number, lines: [{ quantity: 2 }] });
      const detail = await customerOrders.get(ids.brand, mine, a.id);
      expect(detail).toMatchObject({
        number: a.number,
        status: 'CONFIRMED',
        totals: { totalMinor: 1000, currency: 'AED', paidMinor: 0 },
        lines: [{ quantity: 2, totalMinor: 1000 }],
      });
      for (const hidden of [
        'contact',
        'notes',
        'branchId',
        'cancelReason',
        'customerId',
        'payment',
      ]) {
        expect(detail).not.toHaveProperty(hidden);
      }
      expect(await code(customerOrders.get(ids.brand, mine, other.id))).toBe('ORDER_NOT_FOUND');
      expect(await code(customerOrders.get(uuidv7(), mine, a.id))).toBe('ORDER_NOT_FOUND');
    });

    it('does not show why an order was cancelled internally', async () => {
      const mine = await customer();
      const cancelled = await order({ customerId: mine, cancelled: true });
      const detail = await customerOrders.get(ids.brand, mine, cancelled.id);
      expect(detail.status).toBe('CANCELLED');
      expect(JSON.stringify(detail)).not.toContain('Internal reason');
    });

    it('finds a guest order by number and email, and answers the same for anything else', async () => {
      const guest = await order({ email: 'Guest.Person@example.test' });
      const found = await customerOrders.lookup(ids.brand, {
        number: guest.number,
        email: 'guest.person@example.test',
      });
      expect(found.number).toBe(guest.number);
      const wrongEmail = await code(
        customerOrders.lookup(ids.brand, { number: guest.number, email: 'someone@else.test' }),
      );
      const unknown = await code(
        customerOrders.lookup(ids.brand, {
          number: 'ZZ-999999',
          email: 'guest.person@example.test',
        }),
      );
      const member = await order({
        customerId: await customer(),
        email: 'member.only@example.test',
      });
      const memberOrder = await code(
        customerOrders.lookup(ids.brand, {
          number: member.number,
          email: 'member.only@example.test',
        }),
      );
      const otherBrand = await code(
        customerOrders.lookup(uuidv7(), {
          number: guest.number,
          email: 'guest.person@example.test',
        }),
      );
      expect([wrongEmail, unknown, memberOrder, otherBrand]).toEqual(
        Array(4).fill('ORDER_NOT_FOUND'),
      );
    });
  });

  // ------------------------------------------------------------------ inbox and switches

  describe('messages and channel switches', () => {
    const queue = (orderId: string, key = 'inbox') =>
      scoped((tx) =>
        notifications.publish(tx, {
          brandId: ids.brand,
          orderId,
          event: 'ORDER_CONFIRMED',
          key,
        }),
      );

    it('shows the in-app message worded for the order, and marks it read', async () => {
      const me = await customer();
      const placed = await order({ customerId: me });
      await queue(placed.id);
      await notifications.dispatch(new Date(Date.now() + 1000));
      const inbox = await notifications.inbox(ids.brand, me);
      expect(inbox.unread).toBe(1);
      expect(inbox.items[0]).toMatchObject({
        orderId: placed.id,
        subject: `Order ${placed.number} confirmed`,
        readAt: null,
      });
      await notifications.markRead(ids.brand, me, inbox.items[0]!.id);
      const after = await notifications.inbox(ids.brand, me);
      expect(after.unread).toBe(0);
      expect(after.items[0]!.readAt).not.toBeNull();
    });

    it("never shows or changes another customer's messages", async () => {
      const me = await customer();
      const you = await customer();
      const yours = await order({ customerId: you });
      await queue(yours.id);
      await notifications.dispatch(new Date(Date.now() + 1000));
      expect((await notifications.inbox(ids.brand, me)).items).toEqual([]);
      const [message] = (await notifications.inbox(ids.brand, you)).items;
      expect(await code(notifications.markRead(ids.brand, me, message!.id))).toBe(
        'MESSAGE_NOT_FOUND',
      );
    });

    it('lets a customer switch a channel off, after which nothing is queued on it', async () => {
      const me = await customer();
      expect((await notifications.preferences(ids.brand, me)).channels).toEqual([
        { channel: 'EMAIL', enabled: true },
        { channel: 'IN_APP', enabled: true },
      ]);
      const changed = await notifications.setPreference(ids.brand, me, 'EMAIL', false);
      expect(changed.channels.find((c) => c.channel === 'EMAIL')?.enabled).toBe(false);
      const placed = await order({ customerId: me });
      expect(await queue(placed.id, 'switch')).toBe(1);
      const back = await notifications.setPreference(ids.brand, me, 'EMAIL', true);
      expect(back.channels.every((c) => c.enabled)).toBe(true);
    });
  });
});
