import type { Pool, PoolClient } from 'pg';
import {
  CASH_COLLECTION_STATUSES,
  CASH_HANDOVER_STATUSES,
  DAY_CLOSE_STATUSES,
  EXPORT_KINDS,
  EXPORT_STATUSES,
  FINANCE_ENTRY_KINDS,
  MONEY_METHODS,
  cashCollectionMachine,
  cashHandoverMachine,
  dayCloseMachine,
  exportMachine,
} from '@matilda/validation';
import { uuidv7 } from '../../common/ids/uuid7';
import { createPool, testAppUrl, testOwnerUrl } from '../../test-support/test-db';

/**
 * Finance and reporting schema (Phase 9 step 9.2, docs/PHASE-9-SCHEMA-DRAFT.md): brand isolation
 * on every new table, the append-only money record and its business day, cash on delivery rules,
 * day close, the matching check, and agreement with the shared contracts. Database-backed.
 */

const NEW_TABLES = [
  'finance_entry',
  'cash_collection',
  'cash_handover',
  'branch_finance_setting',
  'branch_day_close',
  'daily_sales_summary',
  'export_job',
];

async function inTx<T>(
  pool: Pool,
  ctx: { brandIds?: string[]; platform?: boolean },
  fn: (c: PoolClient) => Promise<T>,
): Promise<T> {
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

const CHECK = '23514';
const UNIQUE = '23505';
const DENIED = '42501';
const addr = JSON.stringify({ line1: '1 Test Street' });
const dubaiDay = (offsetDays = 0) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(
    new Date(Date.now() + offsetDays * 86_400_000),
  );

describe('finance and reporting schema (step 9.2)', () => {
  let owner: Pool;
  let app: Pool;
  const ae = uuidv7();
  const a: Fixture = { brand: uuidv7(), market: uuidv7(), branch: uuidv7(), tag: 'a' };
  const b: Fixture = { brand: uuidv7(), market: uuidv7(), branch: uuidv7(), tag: 'b' };
  const staff = { counter: uuidv7(), approver: uuidv7(), rider: uuidv7(), other: uuidv7() };
  let seq = 0;

  const asOwner = <T>(fn: (c: PoolClient) => Promise<T>) => inTx(owner, { platform: true }, fn);
  const asBrand = <T>(brandIds: string[], fn: (c: PoolClient) => Promise<T>) =>
    inTx(app, { brandIds }, fn);
  const inA = <T>(fn: (c: PoolClient) => Promise<T>) => asBrand([a.brand], fn);
  const rejects = (fn: (c: PoolClient) => Promise<unknown>, code: string, why = /./) =>
    expect(inA(fn)).rejects.toMatchObject({ code, message: expect.stringMatching(why) });

  /** A confirmed cash-on-delivery order at the fixture's branch, with its payment and a rider trip. */
  async function trip(c: PoolClient, f: Fixture, rider = staff.rider) {
    const order = uuidv7();
    seq += 1;
    await ins(c, 'customer_order', {
      id: order,
      brand_id: f.brand,
      market_id: f.market,
      number: `FN${f.tag.toUpperCase()}-${String(seq).padStart(6, '0')}`,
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
    });
    await ins(c, 'order_line', {
      id: uuidv7(),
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
    const config = uuidv7();
    seq += 1;
    await ins(c, 'payment_config', {
      id: config,
      brand_id: f.brand,
      market_id: f.market,
      provider: 'COD',
      version: seq,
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
      config_version: seq,
      currency_code: 'AED',
      amount_minor: 950,
      updated_at: new Date(),
    });
    const assignment = uuidv7();
    await ins(c, 'delivery_assignment', {
      id: assignment,
      brand_id: f.brand,
      order_id: order,
      branch_id: f.branch,
      attempt: 1,
      rider_staff_id: rider,
      assigned_by_staff_id: staff.other,
    });
    return { order, payment, assignment };
  }

  const entry = (f: Fixture, over: Record<string, unknown> = {}) => ({
    id: uuidv7(),
    brand_id: f.brand,
    market_id: f.market,
    branch_id: f.branch,
    currency_code: 'AED',
    kind: 'RECEIPT',
    method: 'CASH',
    amount_minor: 950,
    occurred_at: new Date(),
    source_key: `test:${uuidv7()}`,
    ...over,
  });
  const collection = (
    f: Fixture,
    t: { order: string; assignment: string },
    over: Record<string, unknown> = {},
  ) => ({
    id: uuidv7(),
    brand_id: f.brand,
    branch_id: f.branch,
    order_id: t.order,
    delivery_assignment_id: t.assignment,
    rider_staff_id: staff.rider,
    currency_code: 'AED',
    due_minor: 950,
    collected_minor: 950,
    collected_at: new Date(),
    updated_at: new Date(),
    ...over,
  });
  const handover = (
    f: Fixture,
    expected: number,
    counted: number,
    over: Record<string, unknown> = {},
  ) => ({
    id: uuidv7(),
    brand_id: f.brand,
    branch_id: f.branch,
    rider_staff_id: staff.rider,
    currency_code: 'AED',
    expected_minor: expected,
    counted_minor: counted,
    difference_minor: counted - expected,
    status: counted === expected ? 'COUNTED' : 'NEEDS_APPROVAL',
    idempotency_key: `idem-${uuidv7()}`,
    counted_by_staff_id: staff.counter,
    counted_at: new Date(),
    updated_at: new Date(),
    ...over,
  });
  /** Cash collected on a new trip and handed over in a new handover, counted as given. */
  async function handedOver(c: PoolClient, f: Fixture, counted = 950) {
    const t = await trip(c, f);
    const cash = collection(f, t);
    await ins(c, 'cash_collection', cash);
    const h = handover(f, 950, counted);
    await ins(c, 'cash_handover', h);
    await c.query(
      `UPDATE cash_collection SET status = 'HANDED_OVER', cash_handover_id = $2 WHERE id = $1`,
      [cash.id, h.id],
    );
    return { trip: t, cash: cash.id, handover: h.id };
  }
  const dayClose = (f: Fixture, day: string, over: Record<string, unknown> = {}) => ({
    id: uuidv7(),
    brand_id: f.brand,
    market_id: f.market,
    branch_id: f.branch,
    business_day: day,
    currency_code: 'AED',
    totals: JSON.stringify({ CASH: 950 }),
    expected_cash_minor: 950,
    counted_cash_minor: 950,
    difference_minor: 0,
    closed_by_staff_id: staff.counter,
    closed_at: new Date(),
    updated_at: new Date(),
    ...over,
  });

  /** One row in every new table for a brand. */
  async function seedBrand(c: PoolClient, f: Fixture) {
    const done = await handedOver(c, f);
    await ins(
      c,
      'finance_entry',
      entry(f, {
        order_id: done.trip.order,
        payment_id: done.trip.payment,
        cash_handover_id: done.handover,
      }),
    );
    await ins(c, 'branch_finance_setting', {
      brand_id: f.brand,
      branch_id: f.branch,
      currency_code: 'AED',
      rider_cash_limit_minor: 200000,
      updated_at: new Date(),
    });
    await ins(c, 'branch_day_close', dayClose(f, dubaiDay(-30)));
    await ins(c, 'daily_sales_summary', {
      id: uuidv7(),
      brand_id: f.brand,
      market_id: f.market,
      branch_id: f.branch,
      business_day: dubaiDay(-30),
      currency_code: 'AED',
      source: 'WEBSITE',
      orders_count: 1,
      items_count: 1,
      subtotal_minor: 1000,
      discount_minor: 100,
      delivery_fee_minor: 50,
      tax_minor: 43,
      total_minor: 950,
      cancelled_count: 0,
      cancelled_total_minor: 0,
      new_customer_orders: 1,
    });
    await ins(c, 'export_job', {
      id: uuidv7(),
      brand_id: f.brand,
      kind: 'sales-summary',
      filter: JSON.stringify({ from: '2026-12-01', to: '2026-12-31' }),
      requested_by_staff_id: staff.counter,
    });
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
        [ae],
      );
      await c.query(
        `INSERT INTO brand (id, slug, name, status, updated_at) VALUES
          ($1,'fn-a','Finance A','ACTIVE', now()), ($2,'fn-b','Finance B','ACTIVE', now())`,
        [a.brand, b.brand],
      );
      await c.query(
        `INSERT INTO market (id, brand_id, country_id, code, timezone, updated_at) VALUES
          ($1,$2,$3,'ae','Asia/Dubai', now()), ($4,$5,$3,'ae','Asia/Dubai', now())`,
        [a.market, a.brand, ae, b.market, b.brand],
      );
      await c.query(
        `INSERT INTO market_currency (market_id, currency_code, is_default) VALUES ($1,'AED',true), ($2,'AED',true)`,
        [a.market, b.market],
      );
      for (const f of [a, b]) {
        await ins(c, 'branch', {
          id: f.branch,
          code: `fn-${f.tag}`,
          name: `fn-${f.tag}`,
          country_id: ae,
          timezone: 'Asia/Dubai',
          updated_at: new Date(),
        });
        await ins(c, 'branch_market', { branch_id: f.branch, market_id: f.market, country_id: ae });
      }
      await seedBrand(c, a);
      await seedBrand(c, b);
    });
  });

  afterAll(async () => {
    await owner.query('TRUNCATE brand, branch, delivery_area CASCADE');
    await owner.end();
    await app.end();
  });

  describe('brand isolation', () => {
    it.each(NEW_TABLES)('%s shows a brand only its own rows', async (table) => {
      const rows = await asBrand([b.brand], (c) =>
        c.query<{ brand_id: string }>(`SELECT brand_id FROM ${table}`),
      );
      expect(rows.rows.length).toBeGreaterThan(0);
      expect(rows.rows.every((r) => r.brand_id === b.brand)).toBe(true);
    });

    it('refuses a row written for another brand', async () => {
      await expect(
        asBrand([b.brand], (c) =>
          ins(c, 'export_job', {
            id: uuidv7(),
            brand_id: a.brand,
            kind: 'tax',
            filter: '{}',
            requested_by_staff_id: staff.counter,
          }),
        ),
      ).rejects.toMatchObject({ code: DENIED });
    });
  });

  describe('the money record', () => {
    it('is never edited or deleted', async () => {
      await rejects((c) => c.query(`UPDATE finance_entry SET amount_minor = 1`), DENIED);
      await rejects((c) => c.query(`DELETE FROM finance_entry`), DENIED);
    });

    it('records one event once', async () => {
      const key = `test:${uuidv7()}`;
      await rejects(async (c) => {
        await ins(c, 'finance_entry', entry(a, { source_key: key }));
        await ins(c, 'finance_entry', entry(a, { source_key: key }));
      }, UNIQUE);
    });

    it('keeps signs and reasons', async () => {
      await rejects((c) => ins(c, 'finance_entry', entry(a, { amount_minor: -950 })), CHECK);
      await rejects((c) => ins(c, 'finance_entry', entry(a, { kind: 'REFUND' })), CHECK);
      await rejects((c) => ins(c, 'finance_entry', entry(a, { amount_minor: 0 })), CHECK);
      await rejects(
        (c) => ins(c, 'finance_entry', entry(a, { kind: 'CORRECTION', amount_minor: -5 })),
        CHECK,
      );
      await rejects((c) => ins(c, 'finance_entry', entry(a, { method: 'ONLINE_CARD' })), CHECK);
    });

    it('puts money on the Dubai day it moved, midnight to midnight', async () => {
      const days = await inA(async (c) => {
        const late = entry(a, { occurred_at: new Date('2026-12-14T19:59:00Z') });
        const early = entry(a, { occurred_at: new Date('2026-12-14T20:00:00Z') });
        await ins(c, 'finance_entry', late);
        await ins(c, 'finance_entry', early);
        const r = await c.query<{ id: string; day: string }>(
          `SELECT id, business_day::text AS day FROM finance_entry WHERE id = ANY ($1)`,
          [[late.id, early.id]],
        );
        return Object.fromEntries(r.rows.map((x) => [x.id === late.id ? 'late' : 'early', x.day]));
      });
      expect(days).toEqual({ late: '2026-12-14', early: '2026-12-15' });
    });

    it('lets a correction name a past day but not a future one', async () => {
      const correction = (day: string) =>
        entry(a, {
          kind: 'CORRECTION',
          amount_minor: -500,
          reason: 'Counted twice',
          business_day: day,
        });
      await inA((c) => ins(c, 'finance_entry', correction(dubaiDay(-3))));
      await rejects((c) => ins(c, 'finance_entry', correction(dubaiDay(2))), CHECK, /future/);
    });

    it('lists orders whose money record differs from their payment', async () => {
      const mismatched = await inA(async (c) => {
        const t = await trip(c, a);
        await c.query(`UPDATE payment SET paid_minor = 950 WHERE id = $1`, [t.payment]);
        const before = await c.query(
          `SELECT 1 FROM finance_ledger_mismatches() WHERE order_id = $1`,
          [t.order],
        );
        await ins(c, 'finance_entry', entry(a, { order_id: t.order, payment_id: t.payment }));
        const after = await c.query(
          `SELECT 1 FROM finance_ledger_mismatches() WHERE order_id = $1`,
          [t.order],
        );
        return { before: before.rowCount, after: after.rowCount };
      });
      expect(mismatched).toEqual({ before: 1, after: 0 });
    });
  });

  describe('cash on delivery', () => {
    it('matches the trip and asks why when the amount differs', async () => {
      await rejects(
        async (c) => {
          const t = await trip(c, a);
          await ins(c, 'cash_collection', collection(a, t, { rider_staff_id: staff.other }));
        },
        CHECK,
        /rider/,
      );
      await rejects(async (c) => {
        const t = await trip(c, a);
        await ins(c, 'cash_collection', collection(a, t, { collected_minor: 900 }));
      }, CHECK);
      await inA(async (c) => {
        const t = await trip(c, a);
        await ins(
          c,
          'cash_collection',
          collection(a, t, { collected_minor: 900, reason: 'No change' }),
        );
      });
    });

    it('freezes the amounts once entered', async () => {
      await rejects(
        async (c) => {
          const t = await trip(c, a);
          const cash = collection(a, t);
          await ins(c, 'cash_collection', cash);
          await c.query(`UPDATE cash_collection SET collected_minor = 1 WHERE id = $1`, [cash.id]);
        },
        CHECK,
        /edited/,
      );
    });

    it('expects exactly the cash attached to a handover', async () => {
      await rejects(
        async (c) => {
          const t = await trip(c, a);
          const cash = collection(a, t);
          await ins(c, 'cash_collection', cash);
          const h = handover(a, 2000, 2000);
          await ins(c, 'cash_handover', h);
          await c.query(
            `UPDATE cash_collection SET status = 'HANDED_OVER', cash_handover_id = $2 WHERE id = $1`,
            [cash.id, h.id],
          );
        },
        CHECK,
        /adds? up/,
      );
    });

    it('is final when the count matches and waits for someone else otherwise', async () => {
      await rejects(
        (c) => ins(c, 'cash_handover', handover(a, 950, 900, { status: 'COUNTED' })),
        CHECK,
      );
      const short = await inA((c) => handedOver(c, a, 900));
      await rejects(
        (c) =>
          c.query(
            `UPDATE cash_handover SET status = 'APPROVED', decided_by_staff_id = $2, decided_at = now(),
               decision_note = 'Rider paid the difference' WHERE id = $1`,
            [short.handover, staff.counter],
          ),
        CHECK,
      );
      await inA((c) =>
        c.query(
          `UPDATE cash_handover SET status = 'APPROVED', decided_by_staff_id = $2, decided_at = now(),
             decision_note = 'Rider paid the difference' WHERE id = $1`,
          [short.handover, staff.approver],
        ),
      );
      await rejects(
        (c) =>
          c.query(`UPDATE cash_handover SET status = 'CANCELLED' WHERE id = $1`, [short.handover]),
        CHECK,
      );
    });

    it('gives cash back to the rider only after the handover is cancelled', async () => {
      const done = await inA((c) => handedOver(c, a));
      await rejects(
        (c) =>
          c.query(
            `UPDATE cash_collection SET status = 'WITH_RIDER', cash_handover_id = NULL WHERE id = $1`,
            [done.cash],
          ),
        CHECK,
        /cancel/,
      );
      const recount = await inA((c) => handedOver(c, a, 1000));
      await inA(async (c) => {
        await c.query(
          `UPDATE cash_handover SET status = 'CANCELLED', decided_by_staff_id = $2, decided_at = now(),
             decision_note = 'Count again tomorrow' WHERE id = $1`,
          [recount.handover, staff.approver],
        );
        await c.query(
          `UPDATE cash_collection SET status = 'WITH_RIDER', cash_handover_id = NULL WHERE id = $1`,
          [recount.cash],
        );
      });
    });
  });

  describe('day close', () => {
    it('closes only a day that has ended, with a note for a difference', async () => {
      const other = { ...a };
      await rejects(
        (c) => ins(c, 'branch_day_close', dayClose(other, dubaiDay(0))),
        CHECK,
        /ended/,
      );
      await rejects(
        (c) =>
          ins(
            c,
            'branch_day_close',
            dayClose(other, dubaiDay(-2), { counted_cash_minor: 900, difference_minor: -50 }),
          ),
        CHECK,
      );
      await inA((c) => ins(c, 'branch_day_close', dayClose(other, dubaiDay(-2))));
    });

    it('reopens only with a reason and keeps its branch and day', async () => {
      const day = dayClose(a, dubaiDay(-5));
      await inA((c) => ins(c, 'branch_day_close', day));
      await rejects(
        (c) => c.query(`UPDATE branch_day_close SET status = 'REOPENED' WHERE id = $1`, [day.id]),
        CHECK,
      );
      await rejects(
        (c) =>
          c.query(`UPDATE branch_day_close SET business_day = business_day - 1 WHERE id = $1`, [
            day.id,
          ]),
        CHECK,
      );
      await inA((c) =>
        c.query(
          `UPDATE branch_day_close SET status = 'REOPENED', reopened_by_staff_id = $2, reopened_at = now(),
             reopen_reason = 'Late card machine slip' WHERE id = $1`,
          [day.id, staff.approver],
        ),
      );
    });
  });

  describe('agreement with the shared contracts', () => {
    const enumValues = async (name: string) =>
      (
        await owner.query<{ v: string }>(
          `SELECT e.enumlabel AS v FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
           WHERE t.typname = $1 ORDER BY e.enumsortorder`,
          [name],
        )
      ).rows.map((r) => r.v);

    it.each([
      ['FinanceEntryKind', FINANCE_ENTRY_KINDS],
      ['MoneyMethod', MONEY_METHODS],
      ['CashCollectionStatus', CASH_COLLECTION_STATUSES],
      ['CashHandoverStatus', CASH_HANDOVER_STATUSES],
      ['DayCloseStatus', DAY_CLOSE_STATUSES],
      ['ExportStatus', EXPORT_STATUSES],
    ] as const)('%s has the same values', async (name, values) => {
      expect(await enumValues(name)).toEqual([...values]);
    });

    it.each([
      ['cash_collection', CASH_COLLECTION_STATUSES, cashCollectionMachine],
      ['cash_handover', CASH_HANDOVER_STATUSES, cashHandoverMachine],
      ['day_close', DAY_CLOSE_STATUSES, dayCloseMachine],
      ['export', EXPORT_STATUSES, exportMachine],
    ] as const)('the %s transitions are the same', async (machine, states, contract) => {
      for (const from of states) {
        for (const to of states) {
          if (from === to) continue;
          const r = await owner.query<{ ok: boolean }>(
            `SELECT phase9_transition_ok($1, $2, $3) AS ok`,
            [machine, from, to],
          );
          expect([from, to, r.rows[0]?.ok]).toEqual([
            from,
            to,
            (contract.can as (f: string, t: string) => boolean)(from, to),
          ]);
        }
      }
    });

    it('accepts exactly the export kinds of the contract', async () => {
      const def =
        (
          await owner.query<{ d: string }>(
            `SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conname = 'export_job_kind'`,
          )
        ).rows[0]?.d ?? '';
      const listed = [...def.matchAll(/'([a-z-]+)'/g)].map((m) => m[1]).sort();
      expect(listed).toEqual([...EXPORT_KINDS].sort());
    });
  });
});
