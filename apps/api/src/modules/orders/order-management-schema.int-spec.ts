import type { Pool, PoolClient } from 'pg';
import {
  DELIVERY_ASSIGNMENT_STATUSES,
  DOCUMENT_KINDS,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_JOB_STATUSES,
  ORDER_SOURCES,
  PRODUCTION_STATUSES,
  REFUND_STATUSES,
  deliveryAssignmentMachine,
  notificationJobMachine,
  productionMachine,
  refundMachine,
} from '@matilda/validation';
import { uuidv7 } from '../../common/ids/uuid7';
import { createPool, testAppUrl, testOwnerUrl } from '../../test-support/test-db';

/**
 * Order management schema (Phase 6 step 6.2, docs/PHASE-6-SCHEMA-DRAFT.md): amendments, production
 * tasks, delivery assignments, refunds, documents, notifications. Row-level security on every new
 * table, the machines, the amendment path through the order freeze, and the money and numbering
 * safeguards. Database-backed.
 */

const NEW_TABLES = [
  'order_revision',
  'order_note',
  'order_activity',
  'order_policy',
  'production_task',
  'delivery_assignment',
  'refund',
  'order_document',
  'document_counter',
  'notification_template',
  'notification_job',
  'customer_notification_preference',
  'customer_note',
];

interface Ctx {
  brandIds?: string[];
  platform?: boolean;
}

async function inTx<T>(pool: Pool, ctx: Ctx, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `SELECT set_config('app.brand_ids', $1, true), set_config('app.platform', $2, true)`,
      [(ctx.brandIds ?? []).join(','), ctx.platform ? 'on' : ''],
    );
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function ins(c: PoolClient, table: string, row: Record<string, unknown>): Promise<void> {
  const keys = Object.keys(row);
  await c.query(
    `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})`,
    keys.map((k) => row[k]),
  );
}

interface Fixture {
  brand: string;
  market: string;
  branch: string;
  tag: string;
}

const addr = JSON.stringify({ line1: '1 Test Street' });
const totals = (subtotal: number) => ({
  subtotalMinor: subtotal,
  discountMinor: 100,
  deliveryFeeMinor: 50,
  taxMinor: Math.round(subtotal * 0.0435),
  totalMinor: subtotal - 100 + 50,
});

const CHECK = '23514';
const UNIQUE = '23505';
const DENIED = '42501';

describe('order management schema (step 6.2)', () => {
  let owner: Pool;
  let app: Pool;
  const ids = {
    ae: uuidv7(),
    brandA: uuidv7(),
    brandB: uuidv7(),
    marketA: uuidv7(),
    marketB: uuidv7(),
    branchA: uuidv7(),
    branchB: uuidv7(),
  };
  const fa: Fixture = { brand: ids.brandA, market: ids.marketA, branch: ids.branchA, tag: 'a' };
  const fb: Fixture = { brand: ids.brandB, market: ids.marketB, branch: ids.branchB, tag: 'b' };
  const staff = { one: uuidv7(), two: uuidv7(), three: uuidv7(), rider: uuidv7() };
  let seq = 0;

  const asOwner = <T>(fn: (c: PoolClient) => Promise<T>) => inTx(owner, { platform: true }, fn);
  const asBrand = <T>(brandIds: string[], fn: (c: PoolClient) => Promise<T>) =>
    inTx(app, { brandIds }, fn);
  const asNobody = <T>(fn: (c: PoolClient) => Promise<T>) => inTx(app, {}, fn);
  const inA = <T>(fn: (c: PoolClient) => Promise<T>) => asBrand([ids.brandA], fn);
  const rejects = (fn: (c: PoolClient) => Promise<unknown>, code: string | string[]) =>
    expect(inA(fn)).rejects.toMatchObject({
      code: Array.isArray(code) ? expect.stringMatching(code.join('|')) : code,
    });

  /** Runs one statement that must fail, leaving the surrounding transaction usable. */
  const guarded = async (c: PoolClient, sql: string, params: unknown[] = []) => {
    await c.query('SAVEPOINT s');
    try {
      await c.query(sql, params);
    } catch (err) {
      await c.query('ROLLBACK TO SAVEPOINT s');
      throw err;
    }
  };
  const guardedInsert = async (c: PoolClient, table: string, row: Record<string, unknown>) => {
    await c.query('SAVEPOINT s');
    try {
      await ins(c, table, row);
    } catch (err) {
      await c.query('ROLLBACK TO SAVEPOINT s');
      throw err;
    }
  };

  /** A confirmed order of the brand with one product line, at the fixture's branch. */
  async function confirmed(c: PoolClient, f: Fixture, over: Record<string, unknown> = {}) {
    const order = uuidv7();
    const line = uuidv7();
    seq += 1;
    await ins(c, 'customer_order', {
      id: order,
      brand_id: f.brand,
      market_id: f.market,
      number: `OM${f.tag.toUpperCase()}-${String(seq).padStart(6, '0')}`,
      currency_code: 'AED',
      subtotal_minor: 1000,
      discount_minor: 100,
      delivery_fee_minor: 50,
      tax_minor: 43,
      total_minor: 950,
      tax_inclusive: true,
      guest_email: 'guest@example.test',
      guest_phone: '+971500000000',
      contact_name: 'Test Buyer',
      contact_email: 'guest@example.test',
      contact_phone: '+971500000000',
      recipient_name: 'Test Recipient',
      recipient_phone: '+971500000001',
      delivery_address: addr,
      idempotency_key: `idem-${uuidv7()}`,
      updated_at: new Date(),
      ...over,
    });
    await ins(c, 'order_line', {
      id: line,
      brand_id: f.brand,
      order_id: order,
      position: 1,
      kind: 'PRODUCT',
      name: JSON.stringify({ en: 'Test product' }),
      quantity: 1,
      unit_minor: 1000,
      discount_minor: 0,
      tax_minor: 48,
      total_minor: 1000,
    });
    await c.query(
      `UPDATE customer_order SET status = 'PENDING_PAYMENT', branch_id = $2 WHERE id = $1`,
      [order, f.branch],
    );
    await c.query(
      `UPDATE customer_order SET status = 'CONFIRMED', confirmed_at = now() WHERE id = $1`,
      [order],
    );
    return { order, line };
  }

  /** A cash-on-delivery configuration and a payment of the order, optionally with money received. */
  async function paying(c: PoolClient, f: Fixture, order: string, paid = 0) {
    const config = uuidv7();
    const version = (seq += 1);
    await ins(c, 'payment_config', {
      id: config,
      brand_id: f.brand,
      market_id: f.market,
      provider: 'COD',
      version,
      status: 'INACTIVE',
      display_name: JSON.stringify({ en: 'Cash' }),
      enabled_methods: ['cash'],
      cod_zone_ids: [],
    });
    const payment = uuidv7();
    await ins(c, 'payment', {
      id: payment,
      brand_id: f.brand,
      order_id: order,
      provider: 'COD',
      config_id: config,
      config_version: version,
      currency_code: 'AED',
      amount_minor: 950,
      updated_at: new Date(),
    });
    if (paid > 0) {
      await c.query(`UPDATE payment SET paid_minor = $2 WHERE id = $1`, [payment, paid]);
    }
    return { payment, version };
  }

  const task = (f: Fixture, order: string, line: string, over: Record<string, unknown> = {}) => ({
    id: uuidv7(),
    brand_id: f.brand,
    order_id: order,
    order_line_id: line,
    branch_id: f.branch,
    due_at: new Date(Date.now() + 86_400_000),
    updated_at: new Date(),
    ...over,
  });
  const refundRow = (
    f: Fixture,
    order: string,
    payment: string,
    version: number,
    over: Record<string, unknown> = {},
  ) => ({
    id: uuidv7(),
    brand_id: f.brand,
    order_id: order,
    payment_id: payment,
    currency_code: 'AED',
    amount_minor: 100,
    reason: 'Item arrived damaged',
    idempotency_key: `refund-${uuidv7()}`,
    requested_by_staff_id: staff.one,
    payment_config_version: version,
    ...over,
  });
  const documentRow = (f: Fixture, order: string, over: Record<string, unknown> = {}) => ({
    id: uuidv7(),
    brand_id: f.brand,
    market_id: f.market,
    order_id: order,
    kind: 'INVOICE',
    number: `INV-OMA-2026-${String((seq += 1)).padStart(6, '0')}`,
    year: 2026,
    language: 'en',
    currency_code: 'AED',
    totals: JSON.stringify({ totalMinor: 950 }),
    lines: JSON.stringify([]),
    seller: JSON.stringify({ name: 'Seller' }),
    buyer: JSON.stringify({ name: 'Buyer' }),
    content_hash: 'a'.repeat(64),
    ...over,
  });

  /** One row in every new table for a brand. */
  async function seedBrand(c: PoolClient, f: Fixture) {
    const { order, line } = await confirmed(c, f);
    const { payment, version } = await paying(c, f, order, 950);
    const customer = uuidv7();
    await ins(c, 'customer', {
      id: customer,
      brand_id: f.brand,
      email: `seed-${f.tag}@example.test`,
      full_name: 'Seed Customer',
      password_hash: 'x',
      updated_at: new Date(),
    });
    await ins(c, 'order_revision', {
      id: uuidv7(),
      brand_id: f.brand,
      order_id: order,
      revision: 2,
      staff_id: staff.one,
      reason: 'Seed amendment',
      before_totals: JSON.stringify(totals(1000)),
      after_totals: JSON.stringify(totals(1000)),
      price_effect_minor: 0,
    });
    await ins(c, 'order_note', {
      id: uuidv7(),
      brand_id: f.brand,
      order_id: order,
      staff_id: staff.one,
      body: 'Call before delivery',
    });
    await ins(c, 'order_activity', {
      id: uuidv7(),
      brand_id: f.brand,
      order_id: order,
      kind: 'NOTE',
    });
    await ins(c, 'order_policy', {
      id: uuidv7(),
      brand_id: f.brand,
      updated_at: new Date(),
    });
    await ins(c, 'production_task', task(f, order, line));
    await ins(c, 'delivery_assignment', {
      id: uuidv7(),
      brand_id: f.brand,
      order_id: order,
      branch_id: f.branch,
      attempt: 1,
      rider_staff_id: staff.rider,
      assigned_by_staff_id: staff.one,
    });
    await ins(c, 'refund', refundRow(f, order, payment, version));
    await ins(c, 'order_document', documentRow(f, order));
    await ins(c, 'document_counter', {
      brand_id: f.brand,
      market_id: f.market,
      kind: 'RECEIPT',
      year: 2026,
    });
    await ins(c, 'notification_template', {
      id: uuidv7(),
      brand_id: f.brand,
      event: 'ORDER_CONFIRMED',
      channel: 'EMAIL',
      language: 'en',
      version: 1,
      subject: 'Thank you',
      body: 'Order {{orderNumber}}',
    });
    await ins(c, 'notification_job', {
      id: uuidv7(),
      brand_id: f.brand,
      event: 'ORDER_CONFIRMED',
      channel: 'EMAIL',
      order_id: order,
      recipient: 'guest@example.test',
      idempotency_key: `seed-${uuidv7()}`,
    });
    await ins(c, 'customer_notification_preference', {
      brand_id: f.brand,
      customer_id: customer,
      channel: 'EMAIL',
      enabled: true,
      updated_at: new Date(),
    });
    await ins(c, 'customer_note', {
      id: uuidv7(),
      brand_id: f.brand,
      customer_id: customer,
      staff_id: staff.one,
      body: 'Prefers morning delivery',
    });
    await ins(c, 'order_counter', { brand_id: f.brand, prefix: `OM${f.tag.toUpperCase()}` });
  }

  beforeAll(async () => {
    owner = createPool(testOwnerUrl());
    app = createPool(testAppUrl());
    await owner.query('TRUNCATE brand, branch, delivery_area CASCADE');
    await asOwner(async (c) => {
      await c.query(`INSERT INTO currency (code, name, symbol, minor_unit_digits) VALUES
        ('AED','UAE Dirham','AED',2) ON CONFLICT DO NOTHING`);
      await c.query(`INSERT INTO language (code, name, native_name, direction) VALUES
        ('en','English','English','LTR'), ('ar','Arabic','Arabic','RTL') ON CONFLICT DO NOTHING`);
      await c.query(`DELETE FROM country WHERE iso2 = 'AE'`);
      await c.query(
        `INSERT INTO country (id, iso2, iso3, name) VALUES ($1,'AE','ARE','United Arab Emirates')`,
        [ids.ae],
      );
      await c.query(
        `INSERT INTO brand (id, slug, name, status, updated_at) VALUES
          ($1,'om-a','Order A','ACTIVE', now()), ($2,'om-b','Order B','ACTIVE', now())`,
        [ids.brandA, ids.brandB],
      );
      await c.query(
        `INSERT INTO market (id, brand_id, country_id, code, timezone, updated_at) VALUES
          ($1,$2,$3,'ae','Asia/Dubai', now()), ($4,$5,$3,'ae','Asia/Dubai', now())`,
        [ids.marketA, ids.brandA, ids.ae, ids.marketB, ids.brandB],
      );
      await c.query(
        `INSERT INTO market_currency (market_id, currency_code, is_default) VALUES ($1,'AED',true), ($2,'AED',true)`,
        [ids.marketA, ids.marketB],
      );
      for (const [branch, market, code] of [
        [ids.branchA, ids.marketA, 'om-kitchen-a'],
        [ids.branchB, ids.marketB, 'om-kitchen-b'],
      ] as const) {
        await ins(c, 'branch', {
          id: branch,
          code,
          name: code,
          country_id: ids.ae,
          timezone: 'Asia/Dubai',
          updated_at: new Date(),
        });
        await ins(c, 'branch_market', {
          branch_id: branch,
          market_id: market,
          country_id: ids.ae,
        });
      }
      await seedBrand(c, fa);
      await seedBrand(c, fb);
    });
  });

  afterAll(async () => {
    await owner.query('TRUNCATE brand, branch, delivery_area CASCADE');
    await owner.end();
    await app.end();
  });

  // ---------------------------------------------------------------- contracts

  describe('contracts', () => {
    it.each([
      ['production', PRODUCTION_STATUSES, productionMachine],
      ['delivery', DELIVERY_ASSIGNMENT_STATUSES, deliveryAssignmentMachine],
      ['refund', REFUND_STATUSES, refundMachine],
      ['notification', NOTIFICATION_JOB_STATUSES, notificationJobMachine],
    ] as const)(
      'the database %s machine allows exactly the transitions of the shared contract',
      async (name, states, machine) => {
        for (const from of states) {
          for (const to of states) {
            const { rows } = await owner.query('SELECT ordermgmt_transition_ok($1, $2, $3) AS ok', [
              name,
              from,
              to,
            ]);
            expect({ from, to, ok: rows[0].ok }).toEqual({
              from,
              to,
              ok: (machine.can as (a: string, b: string) => boolean)(from, to),
            });
          }
        }
      },
    );

    it('has the same enum values as the shared contracts', async () => {
      const values = async (type: string) =>
        (
          await owner.query(
            `SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
              WHERE t.typname = $1 ORDER BY e.enumsortorder`,
            [type],
          )
        ).rows.map((r) => r.enumlabel);
      expect(await values('OrderSource')).toEqual([...ORDER_SOURCES]);
      expect(await values('ProductionStatus')).toEqual([...PRODUCTION_STATUSES]);
      expect(await values('DeliveryAssignmentStatus')).toEqual([...DELIVERY_ASSIGNMENT_STATUSES]);
      expect(await values('RefundStatus')).toEqual([...REFUND_STATUSES]);
      expect(await values('DocumentKind')).toEqual([...DOCUMENT_KINDS]);
      expect(await values('NotificationChannel')).toEqual([...NOTIFICATION_CHANNELS]);
      expect(await values('NotificationJobStatus')).toEqual([...NOTIFICATION_JOB_STATUSES]);
    });
  });

  // ---------------------------------------------------------------- isolation

  describe('row-level security', () => {
    it.each(NEW_TABLES)(
      '%s: no context sees nothing, a brand sees only its own rows',
      async (table) => {
        expect(
          (await asNobody((c) => c.query(`SELECT count(*)::int AS n FROM ${table}`))).rows[0].n,
        ).toBe(0);
        const own = await inA((c) =>
          c.query(
            `SELECT count(*) FILTER (WHERE brand_id = $1)::int AS own, count(*) FILTER (WHERE brand_id <> $1)::int AS other FROM ${table}`,
            [ids.brandA],
          ),
        );
        expect(own.rows[0].own).toBeGreaterThanOrEqual(1);
        expect(own.rows[0].other).toBe(0);
      },
    );

    it('refuses to write another brand through any new table', async () => {
      await rejects(
        (c) =>
          ins(c, 'order_note', {
            id: uuidv7(),
            brand_id: ids.brandB,
            order_id: uuidv7(),
            staff_id: staff.one,
            body: 'x',
          }),
        DENIED,
      );
      await rejects(
        (c) =>
          ins(c, 'order_policy', { id: uuidv7(), brand_id: ids.brandB, updated_at: new Date() }),
        DENIED,
      );
    });

    it('keeps an order of another brand out of reach of tasks, assignments and refunds', async () => {
      const b = await asOwner(async (c) => {
        const o = await confirmed(c, fb);
        const p = await paying(c, fb, o.order, 950);
        return { ...o, ...p };
      });
      await rejects(
        (c) => ins(c, 'production_task', task(fa, b.order, b.line)),
        ['23503', '23514'],
      );
      await rejects(
        (c) => ins(c, 'refund', refundRow(fa, b.order, b.payment, b.version)),
        ['23503', '23514'],
      );
    });
  });

  // ---------------------------------------------------------------- append-only

  describe('append-only and never-deleted tables', () => {
    it.each(['order_revision', 'order_note', 'order_activity', 'customer_note'])(
      '%s rejects update and delete',
      async (table) => {
        await rejects((c) => c.query(`UPDATE ${table} SET brand_id = brand_id`), DENIED);
        await rejects((c) => c.query(`DELETE FROM ${table}`), DENIED);
      },
    );

    it.each([
      'production_task',
      'delivery_assignment',
      'refund',
      'order_document',
      'notification_job',
      'notification_template',
      'order_policy',
    ])('%s is never deleted', async (table) => {
      await rejects((c) => c.query(`DELETE FROM ${table}`), DENIED);
    });

    it('checks note lengths, revision numbers and the price effect', async () => {
      await rejects(
        (c) =>
          ins(c, 'order_note', {
            id: uuidv7(),
            brand_id: ids.brandA,
            order_id: uuidv7(),
            staff_id: staff.one,
            body: '   ',
          }),
        CHECK,
      );
      const o = await inA(
        async (c) => (await c.query(`SELECT id FROM customer_order LIMIT 1`)).rows[0].id,
      );
      const rev = (over: Record<string, unknown>) => ({
        id: uuidv7(),
        brand_id: ids.brandA,
        order_id: o,
        revision: 3,
        staff_id: staff.one,
        reason: 'Customer changed the date',
        before_totals: JSON.stringify(totals(1000)),
        after_totals: JSON.stringify(totals(2000)),
        price_effect_minor: 1000,
        ...over,
      });
      await rejects((c) => ins(c, 'order_revision', rev({ revision: 1 })), CHECK);
      await rejects((c) => ins(c, 'order_revision', rev({ reason: 'x' })), CHECK);
      await rejects((c) => ins(c, 'order_revision', rev({ price_effect_minor: 5 })), CHECK);
    });
  });

  // ---------------------------------------------------------------- amendments

  describe('order amendments', () => {
    const amend = async (
      c: PoolClient,
      f: Fixture,
      order: string,
      opts: { revision?: number; subtotal?: number; useSetting?: boolean; newTotals?: number } = {},
    ) => {
      const revision = opts.revision ?? 2;
      const subtotal = opts.subtotal ?? 2000;
      const after = totals(subtotal);
      const revisionId = uuidv7();
      await ins(c, 'order_revision', {
        id: revisionId,
        brand_id: f.brand,
        order_id: order,
        revision,
        staff_id: staff.one,
        reason: 'Customer asked for a bigger arrangement',
        before_totals: JSON.stringify(totals(1000)),
        after_totals: JSON.stringify(after),
        price_effect_minor: after.totalMinor - 950,
      });
      if (opts.useSetting !== false) {
        await c.query(`SELECT set_config('app.order_amendment_id', $1, true)`, [revisionId]);
      }
      await ins(c, 'order_line', {
        id: uuidv7(),
        brand_id: f.brand,
        order_id: order,
        revision,
        position: 1,
        kind: 'PRODUCT',
        name: JSON.stringify({ en: 'Test product' }),
        quantity: 1,
        unit_minor: subtotal,
        discount_minor: 0,
        tax_minor: 0,
        total_minor: subtotal,
      });
      const t = totals(opts.newTotals ?? subtotal);
      await c.query(
        `UPDATE customer_order SET subtotal_minor = $2, discount_minor = $3, delivery_fee_minor = $4,
           tax_minor = $5, total_minor = $6, current_revision = $7 WHERE id = $1`,
        [
          order,
          t.subtotalMinor,
          t.discountMinor,
          t.deliveryFeeMinor,
          t.taxMinor,
          t.totalMinor,
          revision,
        ],
      );
    };

    it('adds a new revision of the lines and the totals, and leaves the old revision as it was', async () => {
      const { order } = await inA(async (c) => {
        const o = await confirmed(c, fa);
        await amend(c, fa, o.order);
        return o;
      });
      const rows = await inA((c) =>
        c.query(
          `SELECT revision, unit_minor FROM order_line WHERE order_id = $1 ORDER BY revision`,
          [order],
        ),
      );
      expect(rows.rows).toEqual([
        { revision: 1, unit_minor: 1000 },
        { revision: 2, unit_minor: 2000 },
      ]);
      const head = await inA((c) =>
        c.query(`SELECT current_revision, total_minor FROM customer_order WHERE id = $1`, [order]),
      );
      expect(head.rows[0]).toEqual({ current_revision: 2, total_minor: 1950 });
    });

    it('refuses an amendment that was not recorded, or whose totals differ from the record', async () => {
      await rejects(async (c) => {
        const o = await confirmed(c, fa);
        await amend(c, fa, o.order, { useSetting: false });
      }, CHECK);
      await rejects(async (c) => {
        const o = await confirmed(c, fa);
        await amend(c, fa, o.order, { newTotals: 3000 });
      }, CHECK);
    });

    it('refuses to change a frozen order any other way, with or without an amendment', async () => {
      const o = await inA((c) => confirmed(c, fa));
      await rejects(
        (c) => c.query(`UPDATE customer_order SET total_minor = 1 WHERE id = $1`, [o.order]),
        CHECK,
      );
      await rejects(
        (c) => c.query(`UPDATE customer_order SET current_revision = 2 WHERE id = $1`, [o.order]),
        CHECK,
      );
      await rejects(
        (c) =>
          ins(c, 'order_line', {
            id: uuidv7(),
            brand_id: ids.brandA,
            order_id: o.order,
            revision: 2,
            position: 1,
            kind: 'PRODUCT',
            name: JSON.stringify({ en: 'Sneaked in' }),
            quantity: 1,
            unit_minor: 1,
            discount_minor: 0,
            tax_minor: 0,
            total_minor: 1,
          }),
        CHECK,
      );
    });

    it('refuses an amendment once production has started, and on a cancelled order', async () => {
      await rejects(async (c) => {
        const o = await confirmed(c, fa);
        await ins(c, 'production_task', task(fa, o.order, o.line));
        await c.query(`UPDATE production_task SET status = 'IN_PREPARATION' WHERE order_id = $1`, [
          o.order,
        ]);
        await amend(c, fa, o.order);
      }, CHECK);
      await rejects(async (c) => {
        const o = await confirmed(c, fa);
        await c.query(
          `UPDATE customer_order SET status = 'CANCELLED', cancelled_at = now() WHERE id = $1`,
          [o.order],
        );
        await amend(c, fa, o.order);
      }, CHECK);
    });

    it('needs a reason from staff to cancel', async () => {
      await rejects(async (c) => {
        const o = await confirmed(c, fa);
        await c.query(
          `UPDATE customer_order SET status = 'CANCELLED', cancelled_at = now(), cancelled_by_staff_id = $2 WHERE id = $1`,
          [o.order, staff.one],
        );
      }, CHECK);
      await inA(async (c) => {
        const o = await confirmed(c, fa);
        await c.query(
          `UPDATE customer_order SET status = 'CANCELLED', cancelled_at = now(), cancelled_by_staff_id = $2,
             cancel_reason = 'Customer asked to cancel' WHERE id = $1`,
          [o.order, staff.one],
        );
      });
    });
  });

  // ---------------------------------------------------------------- production

  describe('production', () => {
    const otherBranch = uuidv7();
    beforeAll(async () => {
      await asOwner(async (c) => {
        await ins(c, 'branch', {
          id: otherBranch,
          code: `om-extra-${otherBranch}`,
          name: 'Extra',
          country_id: ids.ae,
          timezone: 'Asia/Dubai',
          updated_at: new Date(),
        });
        await ins(c, 'branch_market', {
          branch_id: otherBranch,
          market_id: ids.marketA,
          country_id: ids.ae,
        });
      });
    });

    it('keeps one live task per line and only for a confirmed order at its branch', async () => {
      await rejects(async (c) => {
        const o = await confirmed(c, fa);
        await ins(c, 'production_task', task(fa, o.order, o.line));
        await ins(c, 'production_task', task(fa, o.order, o.line));
      }, UNIQUE);
      await inA(async (c) => {
        const o = await confirmed(c, fa);
        const first = task(fa, o.order, o.line);
        await ins(c, 'production_task', first);
        await c.query(`UPDATE production_task SET status = 'CANCELLED' WHERE id = $1`, [first.id]);
        await ins(c, 'production_task', task(fa, o.order, o.line));
      });
      await rejects(async (c) => {
        const o = await confirmed(c, fa);
        await c.query(`UPDATE customer_order SET status = 'ON_HOLD' WHERE id = $1`, [o.order]);
        await c.query(
          `UPDATE customer_order SET status = 'CANCELLED', cancelled_at = now(), cancelled_by_staff_id = $2, cancel_reason = 'Customer asked to cancel' WHERE id = $1`,
          [o.order, staff.one],
        );
        await ins(c, 'production_task', task(fa, o.order, o.line));
      }, CHECK);
      await rejects(async (c) => {
        const o = await confirmed(c, fa);
        await ins(c, 'production_task', task(fa, o.order, o.line, { branch_id: otherBranch }));
      }, CHECK);
    });

    it('follows the production machine and keeps the order times in step', async () => {
      await inA(async (c) => {
        const o = await confirmed(c, fa);
        const t = task(fa, o.order, o.line);
        await ins(c, 'production_task', t);
        const head = () =>
          c
            .query(
              `SELECT production_started_at, production_ready_at FROM customer_order WHERE id = $1`,
              [o.order],
            )
            .then((r) => r.rows[0]);
        expect(await head()).toEqual({ production_started_at: null, production_ready_at: null });
        await expect(
          guarded(c, `UPDATE production_task SET status = 'READY' WHERE id = $1`, [t.id]),
        ).rejects.toMatchObject({ code: CHECK });
        await c.query(`UPDATE production_task SET status = 'IN_PREPARATION' WHERE id = $1`, [t.id]);
        expect((await head()).production_started_at).not.toBeNull();
        expect((await head()).production_ready_at).toBeNull();
        await c.query(
          `UPDATE production_task SET status = 'READY', ready_at = now() WHERE id = $1`,
          [t.id],
        );
        expect((await head()).production_ready_at).not.toBeNull();
        await c.query(`UPDATE production_task SET status = 'REWORK' WHERE id = $1`, [t.id]);
        expect((await head()).production_ready_at).toBeNull();
      });
    });

    it('does not let preparation start until the order is paid enough, when the policy asks', async () => {
      await inA(async (c) => {
        await c.query(
          `UPDATE order_policy SET production_min_paid_bps = 5000 WHERE brand_id = $1 AND market_id IS NULL`,
          [ids.brandA],
        );
        const o = await confirmed(c, fa);
        const p = await paying(c, fa, o.order, 400);
        const t = task(fa, o.order, o.line);
        await ins(c, 'production_task', t);
        await expect(
          guarded(c, `UPDATE production_task SET status = 'IN_PREPARATION' WHERE id = $1`, [t.id]),
        ).rejects.toMatchObject({ code: CHECK });
        await c.query(`UPDATE payment SET paid_minor = 475 WHERE id = $1`, [p.payment]);
        await c.query(`UPDATE production_task SET status = 'IN_PREPARATION' WHERE id = $1`, [t.id]);
        // Cash on delivery always qualifies.
        const cod = await confirmed(c, fa);
        await c.query(`UPDATE customer_order SET payment_status = 'COD_PENDING' WHERE id = $1`, [
          cod.order,
        ]);
        const t2 = task(fa, cod.order, cod.line);
        await ins(c, 'production_task', t2);
        await c.query(`UPDATE production_task SET status = 'IN_PREPARATION' WHERE id = $1`, [
          t2.id,
        ]);
        await c.query(
          `UPDATE order_policy SET production_min_paid_bps = 0 WHERE brand_id = $1 AND market_id IS NULL`,
          [ids.brandA],
        );
      });
    });

    it('keeps the order, line, branch and instructions of a task', async () => {
      await rejects(async (c) => {
        const o = await confirmed(c, fa);
        const t = task(fa, o.order, o.line, { instructions: 'Message: Happy birthday' });
        await ins(c, 'production_task', t);
        await c.query(`UPDATE production_task SET instructions = 'Changed' WHERE id = $1`, [t.id]);
      }, CHECK);
    });
  });

  // ---------------------------------------------------------------- delivery

  describe('delivery assignments', () => {
    const assignment = (f: Fixture, order: string, over: Record<string, unknown> = {}) => ({
      id: uuidv7(),
      brand_id: f.brand,
      order_id: order,
      branch_id: f.branch,
      attempt: 1,
      rider_staff_id: staff.rider,
      assigned_by_staff_id: staff.one,
      ...over,
    });

    it('allows one open assignment per order and numbers the attempts', async () => {
      await rejects(async (c) => {
        const o = await confirmed(c, fa);
        await ins(c, 'delivery_assignment', assignment(fa, o.order));
        await ins(c, 'delivery_assignment', assignment(fa, o.order, { attempt: 2 }));
      }, UNIQUE);
      await rejects(async (c) => {
        const o = await confirmed(c, fa);
        await ins(c, 'delivery_assignment', assignment(fa, o.order, { attempt: 2 }));
      }, CHECK);
      await inA(async (c) => {
        const o = await confirmed(c, fa);
        const first = assignment(fa, o.order);
        await ins(c, 'delivery_assignment', first);
        await c.query(
          `UPDATE delivery_assignment SET status = 'OUT_FOR_DELIVERY', out_for_delivery_at = now() WHERE id = $1`,
          [first.id],
        );
        await c.query(
          `UPDATE delivery_assignment SET status = 'FAILED', finished_at = now(), failure_reason = 'Nobody home' WHERE id = $1`,
          [first.id],
        );
        await ins(c, 'delivery_assignment', assignment(fa, o.order, { attempt: 2 }));
      });
    });

    it('follows the machine, needs a reason to fail and keeps rider changes before the trip', async () => {
      await rejects(async (c) => {
        const o = await confirmed(c, fa);
        const a = assignment(fa, o.order);
        await ins(c, 'delivery_assignment', a);
        await c.query(
          `UPDATE delivery_assignment SET status = 'DELIVERED', finished_at = now() WHERE id = $1`,
          [a.id],
        );
      }, CHECK);
      await rejects(async (c) => {
        const o = await confirmed(c, fa);
        const a = assignment(fa, o.order);
        await ins(c, 'delivery_assignment', a);
        await c.query(
          `UPDATE delivery_assignment SET status = 'OUT_FOR_DELIVERY', out_for_delivery_at = now() WHERE id = $1`,
          [a.id],
        );
        await c.query(
          `UPDATE delivery_assignment SET status = 'FAILED', finished_at = now() WHERE id = $1`,
          [a.id],
        );
      }, CHECK);
      await rejects(async (c) => {
        const o = await confirmed(c, fa);
        const a = assignment(fa, o.order);
        await ins(c, 'delivery_assignment', a);
        await c.query(
          `UPDATE delivery_assignment SET status = 'OUT_FOR_DELIVERY', out_for_delivery_at = now() WHERE id = $1`,
          [a.id],
        );
        await c.query(`UPDATE delivery_assignment SET rider_staff_id = $2 WHERE id = $1`, [
          a.id,
          staff.two,
        ]);
      }, CHECK);
      await inA(async (c) => {
        const o = await confirmed(c, fa);
        const a = assignment(fa, o.order);
        await ins(c, 'delivery_assignment', a);
        await c.query(`UPDATE delivery_assignment SET rider_staff_id = $2 WHERE id = $1`, [
          a.id,
          staff.two,
        ]);
      });
    });
  });

  // ---------------------------------------------------------------- refunds

  describe('refunds', () => {
    const ready = async (c: PoolClient, paid = 950) => {
      const o = await confirmed(c, fa);
      const p = await paying(c, fa, o.order, paid);
      return { ...o, ...p };
    };
    const approve = (c: PoolClient, id: string, extra = '') =>
      c.query(
        `UPDATE refund SET status = 'APPROVED', approved_by_staff_id = $2, decided_at = now() ${extra} WHERE id = $1`,
        [id, staff.two],
      );

    it('never refunds more than was paid, counting refunds that are still open', async () => {
      await rejects(async (c) => {
        const r = await ready(c, 950);
        await ins(c, 'refund', refundRow(fa, r.order, r.payment, r.version, { amount_minor: 951 }));
      }, CHECK);
      await rejects(async (c) => {
        const r = await ready(c, 950);
        await ins(c, 'refund', refundRow(fa, r.order, r.payment, r.version, { amount_minor: 600 }));
        await ins(c, 'refund', refundRow(fa, r.order, r.payment, r.version, { amount_minor: 400 }));
      }, CHECK);
      await rejects(async (c) => {
        const r = await ready(c, 0);
        await ins(c, 'refund', refundRow(fa, r.order, r.payment, r.version));
      }, CHECK);
      await inA(async (c) => {
        const r = await ready(c, 950);
        await ins(c, 'refund', refundRow(fa, r.order, r.payment, r.version, { amount_minor: 600 }));
        await ins(c, 'refund', refundRow(fa, r.order, r.payment, r.version, { amount_minor: 350 }));
      });
    });

    it('keeps a rejected refund from holding money, and takes one idempotency key once', async () => {
      await inA(async (c) => {
        const r = await ready(c, 950);
        const first = refundRow(fa, r.order, r.payment, r.version, { amount_minor: 950 });
        await ins(c, 'refund', first);
        await c.query(
          `UPDATE refund SET status = 'REJECTED', approved_by_staff_id = NULL, decided_at = now(), rejection_reason = 'Not eligible' WHERE id = $1`,
          [first.id],
        );
        await ins(c, 'refund', refundRow(fa, r.order, r.payment, r.version, { amount_minor: 950 }));
      });
      await rejects(async (c) => {
        const r = await ready(c, 950);
        const key = `refund-${uuidv7()}`;
        await ins(
          c,
          'refund',
          refundRow(fa, r.order, r.payment, r.version, { idempotency_key: key }),
        );
        await ins(
          c,
          'refund',
          refundRow(fa, r.order, r.payment, r.version, { idempotency_key: key }),
        );
      }, UNIQUE);
    });

    it('needs a different approver and follows the machine to completion, adding to the refunded total', async () => {
      await rejects(async (c) => {
        const r = await ready(c);
        const x = refundRow(fa, r.order, r.payment, r.version);
        await ins(c, 'refund', x);
        await c.query(
          `UPDATE refund SET status = 'APPROVED', approved_by_staff_id = $2, decided_at = now() WHERE id = $1`,
          [x.id, staff.one],
        );
      }, CHECK);
      await rejects(async (c) => {
        const r = await ready(c);
        const x = refundRow(fa, r.order, r.payment, r.version);
        await ins(c, 'refund', x);
        await c.query(`UPDATE refund SET status = 'PROCESSING' WHERE id = $1`, [x.id]);
      }, CHECK);
      await inA(async (c) => {
        const r = await ready(c);
        const x = refundRow(fa, r.order, r.payment, r.version, { amount_minor: 300 });
        await ins(c, 'refund', x);
        await approve(c, x.id);
        await c.query(`UPDATE refund SET status = 'PROCESSING' WHERE id = $1`, [x.id]);
        await c.query(
          `UPDATE refund SET status = 'COMPLETED', completed_at = now() WHERE id = $1`,
          [x.id],
        );
        const pay = await c.query(`SELECT refunded_minor FROM payment WHERE id = $1`, [r.payment]);
        expect(pay.rows[0].refunded_minor).toBe(300);
        // The completed refund now counts against what can still be refunded.
        await expect(
          guardedInsert(
            c,
            'refund',
            refundRow(fa, r.order, r.payment, r.version, { amount_minor: 651 }),
          ),
        ).rejects.toMatchObject({ code: CHECK });
      });
    });

    it('keeps the original payment configuration and the amount of a refund', async () => {
      await rejects(async (c) => {
        const r = await ready(c);
        await ins(c, 'refund', refundRow(fa, r.order, r.payment, r.version + 1));
      }, CHECK);
      await rejects(async (c) => {
        const r = await ready(c);
        const x = refundRow(fa, r.order, r.payment, r.version);
        await ins(c, 'refund', x);
        await c.query(`UPDATE refund SET amount_minor = 1 WHERE id = $1`, [x.id]);
      }, CHECK);
    });

    it('needs a second approver above the policy threshold', async () => {
      await inA(async (c) => {
        await c.query(
          `UPDATE order_policy SET refund_second_approval_minor = 500 WHERE brand_id = $1 AND market_id IS NULL`,
          [ids.brandA],
        );
        const r = await ready(c);
        const big = refundRow(fa, r.order, r.payment, r.version, { amount_minor: 600 });
        await ins(c, 'refund', big);
        await expect(
          guarded(
            c,
            `UPDATE refund SET status = 'APPROVED', approved_by_staff_id = $2, decided_at = now() WHERE id = $1`,
            [big.id, staff.two],
          ),
        ).rejects.toMatchObject({ code: CHECK });
        await approve(c, big.id, `, second_approved_by_staff_id = '${staff.three}'`);
        await c.query(
          `UPDATE order_policy SET refund_second_approval_minor = NULL WHERE brand_id = $1 AND market_id IS NULL`,
          [ids.brandA],
        );
      });
    });
  });

  // ---------------------------------------------------------------- documents

  describe('documents', () => {
    const numberOf = (c: PoolClient, kind = 'INVOICE', year = 2026) =>
      c
        .query(`SELECT ordermgmt_issue_document_number($1, $2, $3::"DocumentKind", $4) AS n`, [
          ids.brandA,
          ids.marketA,
          kind,
          year,
        ])
        .then((r) => r.rows[0].n as string);

    it('issues sequential numbers per brand, market, kind and year, with the brand prefix', async () => {
      const first = await inA((c) => numberOf(c, 'INVOICE', 2031));
      const second = await inA((c) => numberOf(c, 'INVOICE', 2031));
      const receipt = await inA((c) => numberOf(c, 'RECEIPT', 2031));
      const next = await inA((c) => numberOf(c, 'INVOICE', 2032));
      expect(first).toBe('INV-OMA-2031-000001');
      expect(second).toBe('INV-OMA-2031-000002');
      expect(receipt).toBe('RCT-OMA-2031-000001');
      expect(next).toBe('INV-OMA-2032-000001');
    });

    it('gives a rolled-back number back, so there are no gaps', async () => {
      await expect(
        inA(async (c) => {
          expect(await numberOf(c, 'INVOICE', 2033)).toBe('INV-OMA-2033-000001');
          throw new Error('rollback');
        }),
      ).rejects.toThrow('rollback');
      expect(await inA((c) => numberOf(c, 'INVOICE', 2033))).toBe('INV-OMA-2033-000001');
    });

    it('never repeats a number when issues run at the same time', async () => {
      const issued = await Promise.all(
        Array.from({ length: 8 }, () => inA((c) => numberOf(c, 'INVOICE', 2034))),
      );
      expect(new Set(issued).size).toBe(8);
      expect([...issued].sort()).toEqual(
        Array.from({ length: 8 }, (_, i) => `INV-OMA-2034-${String(i + 1).padStart(6, '0')}`),
      );
    });

    it('holds an invoice to the order total, one per order, and never changes it', async () => {
      await rejects(async (c) => {
        const o = await confirmed(c, fa);
        await ins(
          c,
          'order_document',
          documentRow(fa, o.order, { totals: JSON.stringify({ totalMinor: 1 }) }),
        );
      }, CHECK);
      await rejects(async (c) => {
        const o = await confirmed(c, fa);
        await ins(c, 'order_document', documentRow(fa, o.order));
        await ins(c, 'order_document', documentRow(fa, o.order));
      }, UNIQUE);
      await rejects(async (c) => {
        const o = await confirmed(c, fa);
        const d = documentRow(fa, o.order);
        await ins(c, 'order_document', d);
        await c.query(`UPDATE order_document SET language = 'ar' WHERE id = $1`, [d.id]);
      }, CHECK);
      await inA(async (c) => {
        const o = await confirmed(c, fa);
        const d = documentRow(fa, o.order);
        await ins(c, 'order_document', d);
        await c.query(`UPDATE order_document SET file_key = 'documents/x.pdf' WHERE id = $1`, [
          d.id,
        ]);
        await expect(
          guarded(c, `UPDATE order_document SET file_key = 'documents/y.pdf' WHERE id = $1`, [
            d.id,
          ]),
        ).rejects.toMatchObject({ code: CHECK });
      });
    });

    it('issues a credit note only for a completed refund of the same order and amount', async () => {
      await rejects(async (c) => {
        const o = await confirmed(c, fa);
        const p = await paying(c, fa, o.order, 950);
        const x = refundRow(fa, o.order, p.payment, p.version, { amount_minor: 200 });
        await ins(c, 'refund', x);
        await ins(
          c,
          'order_document',
          documentRow(fa, o.order, {
            kind: 'CREDIT_NOTE',
            number: `CRN-OMA-2026-${String((seq += 1)).padStart(6, '0')}`,
            refund_id: x.id,
            totals: JSON.stringify({ totalMinor: 200 }),
          }),
        );
      }, CHECK);
      await inA(async (c) => {
        const o = await confirmed(c, fa);
        const p = await paying(c, fa, o.order, 950);
        const x = refundRow(fa, o.order, p.payment, p.version, { amount_minor: 200 });
        await ins(c, 'refund', x);
        await approve2(c, x.id);
        await ins(
          c,
          'order_document',
          documentRow(fa, o.order, {
            kind: 'CREDIT_NOTE',
            number: `CRN-OMA-2026-${String((seq += 1)).padStart(6, '0')}`,
            refund_id: x.id,
            totals: JSON.stringify({ totalMinor: 200 }),
          }),
        );
      });
    });

    const approve2 = async (c: PoolClient, id: string) => {
      await c.query(
        `UPDATE refund SET status = 'APPROVED', approved_by_staff_id = $2, decided_at = now() WHERE id = $1`,
        [id, staff.two],
      );
      await c.query(`UPDATE refund SET status = 'PROCESSING' WHERE id = $1`, [id]);
      await c.query(`UPDATE refund SET status = 'COMPLETED', completed_at = now() WHERE id = $1`, [
        id,
      ]);
    };
  });

  // ---------------------------------------------------------------- notifications

  describe('notifications', () => {
    const template = (over: Record<string, unknown> = {}) => ({
      id: uuidv7(),
      brand_id: ids.brandA,
      event: 'ORDER_READY',
      channel: 'EMAIL',
      language: 'en',
      version: 1,
      subject: 'Ready',
      body: 'Your order {{orderNumber}} is ready',
      ...over,
    });
    const job = (over: Record<string, unknown> = {}) => ({
      id: uuidv7(),
      brand_id: ids.brandA,
      event: 'ORDER_READY',
      channel: 'EMAIL',
      recipient: 'guest@example.test',
      idempotency_key: `job-${uuidv7()}`,
      ...over,
    });

    it('keeps one active template per event, channel and language, and never edits a version', async () => {
      await rejects(async (c) => {
        await ins(c, 'notification_template', template());
        await ins(c, 'notification_template', template({ version: 2 }));
      }, UNIQUE);
      await inA(async (c) => {
        const v1 = template({ event: 'ORDER_DELIVERED' });
        await ins(c, 'notification_template', v1);
        await c.query(`UPDATE notification_template SET status = 'INACTIVE' WHERE id = $1`, [
          v1.id,
        ]);
        await ins(c, 'notification_template', template({ event: 'ORDER_DELIVERED', version: 2 }));
      });
      await rejects(async (c) => {
        const v = template({ event: 'PAYMENT_FAILED' });
        await ins(c, 'notification_template', v);
        await c.query(`UPDATE notification_template SET body = 'Changed' WHERE id = $1`, [v.id]);
      }, CHECK);
    });

    it('sends one message per idempotency key and follows the job machine', async () => {
      await rejects(async (c) => {
        const key = `job-${uuidv7()}`;
        await ins(c, 'notification_job', job({ idempotency_key: key }));
        await ins(c, 'notification_job', job({ idempotency_key: key }));
      }, UNIQUE);
      await rejects(async (c) => {
        const j = job();
        await ins(c, 'notification_job', j);
        await c.query(
          `UPDATE notification_job SET status = 'SENT', sent_at = now() WHERE id = $1`,
          [j.id],
        );
      }, CHECK);
      await inA(async (c) => {
        const j = job();
        await ins(c, 'notification_job', j);
        await c.query(
          `UPDATE notification_job SET status = 'SENDING', attempts = 1 WHERE id = $1`,
          [j.id],
        );
        await c.query(
          `UPDATE notification_job SET status = 'FAILED', last_error = 'timeout' WHERE id = $1`,
          [j.id],
        );
        await c.query(
          `UPDATE notification_job SET status = 'SENDING', attempts = 2 WHERE id = $1`,
          [j.id],
        );
        await c.query(
          `UPDATE notification_job SET status = 'SENT', sent_at = now() WHERE id = $1`,
          [j.id],
        );
      });
    });

    it('clears the recipient and variables only after the message is finished, and keeps its identity', async () => {
      await rejects(async (c) => {
        const j = job();
        await ins(c, 'notification_job', j);
        await c.query(
          `UPDATE notification_job SET recipient = NULL, variables = '{}' WHERE id = $1`,
          [j.id],
        );
      }, CHECK);
      await rejects(async (c) => {
        const j = job();
        await ins(c, 'notification_job', j);
        await c.query(`UPDATE notification_job SET event = 'ORDER_CANCELLED' WHERE id = $1`, [
          j.id,
        ]);
      }, CHECK);
      await inA(async (c) => {
        const j = job({ variables: JSON.stringify({ orderNumber: 'X' }) });
        await ins(c, 'notification_job', j);
        await c.query(`UPDATE notification_job SET status = 'SENDING' WHERE id = $1`, [j.id]);
        await c.query(
          `UPDATE notification_job SET status = 'SENT', sent_at = now() WHERE id = $1`,
          [j.id],
        );
        await c.query(
          `UPDATE notification_job SET recipient = NULL, variables = '{}' WHERE id = $1`,
          [j.id],
        );
      });
    });
  });

  // ---------------------------------------------------------------- policy

  describe('order policy', () => {
    it('allows one brand default and one per market, with sensible limits', async () => {
      await rejects(
        (c) =>
          ins(c, 'order_policy', { id: uuidv7(), brand_id: ids.brandA, updated_at: new Date() }),
        UNIQUE,
      );
      await rejects(
        (c) =>
          ins(c, 'order_policy', {
            id: uuidv7(),
            brand_id: ids.brandA,
            market_id: ids.marketA,
            production_min_paid_bps: 10001,
            updated_at: new Date(),
          }),
        CHECK,
      );
      await rejects(
        (c) =>
          ins(c, 'order_policy', {
            id: uuidv7(),
            brand_id: ids.brandA,
            market_id: ids.marketA,
            cancel_free_until: 'NEVER',
            updated_at: new Date(),
          }),
        CHECK,
      );
      await inA((c) =>
        ins(c, 'order_policy', {
          id: uuidv7(),
          brand_id: ids.brandA,
          market_id: ids.marketA,
          production_min_paid_bps: 5000,
          updated_at: new Date(),
        }),
      );
      await rejects(
        (c) =>
          ins(c, 'order_policy', {
            id: uuidv7(),
            brand_id: ids.brandA,
            market_id: ids.marketA,
            updated_at: new Date(),
          }),
        UNIQUE,
      );
    });
  });
});
