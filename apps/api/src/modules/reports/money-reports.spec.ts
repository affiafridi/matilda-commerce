import type { AdminActor } from '../admin/admin-common';
import type { Tx } from '../admin/brand-access';
import type { Grant } from '../iam/authorization/scope';
import {
  addMoney,
  finishSales,
  moneyTotals,
  owingKind,
  salesTotals,
} from './money-reports.service';
import {
  addDays,
  bucketOf,
  comparisonPeriod,
  instantWindow,
  periodDays,
  yearEarlier,
} from './report-period';
import { ReportsAccess } from './reports-common';

const grant = (permission: string, scope: Grant['scope']): Grant => ({
  assignmentId: 'a',
  roleId: 'r',
  permissions: new Set([permission]),
  scope,
});
const actor = (...grants: Grant[]) => ({ staffId: 's', grants }) as unknown as AdminActor;

describe('report periods (step 9.6)', () => {
  it('counts days with both ends included', () => {
    expect(periodDays({ from: '2026-12-01', to: '2026-12-01' })).toBe(1);
    expect(periodDays({ from: '2026-12-01', to: '2026-12-31' })).toBe(31);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29');
  });

  it('compares with the same number of days just before', () => {
    expect(comparisonPeriod({ from: '2026-12-08', to: '2026-12-14', compare: 'previous' })).toEqual(
      { from: '2026-12-01', to: '2026-12-07' },
    );
    expect(comparisonPeriod({ from: '2026-03-01', to: '2026-03-31', compare: 'previous' })).toEqual(
      { from: '2026-01-29', to: '2026-02-28' },
    );
    expect(comparisonPeriod({ from: '2026-03-01', to: '2026-03-31', compare: 'none' })).toBeNull();
  });

  it('compares with the same dates a year earlier, 29 February becoming 28 February', () => {
    expect(yearEarlier('2025-02-28')).toBe('2024-02-28');
    expect(yearEarlier('2028-02-29')).toBe('2027-02-28');
    expect(
      comparisonPeriod({ from: '2026-12-01', to: '2026-12-31', compare: 'last-year' }),
    ).toEqual({ from: '2025-12-01', to: '2025-12-31' });
  });

  it('puts days into weeks starting Monday and into months', () => {
    expect(bucketOf('2026-12-17', 'day')).toBe('2026-12-17');
    expect(bucketOf('2026-12-17', 'week')).toBe('2026-12-14'); // Thursday → Monday
    expect(bucketOf('2026-12-14', 'week')).toBe('2026-12-14');
    expect(bucketOf('2026-12-20', 'week')).toBe('2026-12-14'); // Sunday ends the week
    expect(bucketOf('2026-12-17', 'month')).toBe('2026-12-01');
  });

  it('searches instants a day wider on each side, whatever the market time zone', () => {
    const w = instantWindow({ from: '2026-12-01', to: '2026-12-02' });
    expect(w.start.toISOString()).toBe('2026-11-30T00:00:00.000Z');
    expect(w.end.toISOString()).toBe('2026-12-04T00:00:00.000Z');
  });
});

describe('money report figures (step 9.6)', () => {
  const day = (over: Partial<ReturnType<typeof base>>) => ({ ...base(), ...over });
  const base = () => ({
    currencyCode: 'AED',
    orders: 0,
    grossMinor: 0,
    discountMinor: 0,
    deliveryFeeMinor: 0,
    taxMinor: 0,
    totalMinor: 0,
    netSalesMinor: 0,
    refundsMinor: 0,
    cancelledOrders: 0,
    cancelledTotalMinor: 0,
    averageOrderMinor: 0,
  });

  it('keeps currencies apart and leaves tax out of net sales', () => {
    const totals = salesTotals([
      day({ orders: 2, totalMinor: 21000, taxMinor: 1000, refundsMinor: 500 }),
      day({ orders: 1, totalMinor: 10500, taxMinor: 500 }),
      day({ currencyCode: 'SAR', orders: 1, totalMinor: 9000 }),
    ]);
    expect(totals).toEqual([
      expect.objectContaining({
        currencyCode: 'AED',
        orders: 3,
        totalMinor: 31500,
        taxMinor: 1500,
        netSalesMinor: 30000,
        refundsMinor: 500,
        averageOrderMinor: 10500,
      }),
      expect.objectContaining({ currencyCode: 'SAR', orders: 1, netSalesMinor: 9000 }),
    ]);
  });

  it('shows no average for a day without orders', () => {
    expect(finishSales(day({ refundsMinor: 300 })).averageOrderMinor).toBe(0);
  });

  it('splits money into received, refunded and adjustments', () => {
    const f = { receivedMinor: 0, refundedMinor: 0, adjustmentsMinor: 0, netMinor: 0, entries: 0 };
    addMoney(f, { currencyCode: 'AED', kind: 'RECEIPT', amountMinor: 10000, entries: 2 });
    addMoney(f, { currencyCode: 'AED', kind: 'REFUND', amountMinor: -2500, entries: 1 });
    addMoney(f, { currencyCode: 'AED', kind: 'CASH_DIFFERENCE', amountMinor: -100, entries: 1 });
    addMoney(f, { currencyCode: 'AED', kind: 'CORRECTION', amountMinor: 40, entries: 1 });
    expect(f).toEqual({
      receivedMinor: 10000,
      refundedMinor: 2500,
      adjustmentsMinor: -60,
      netMinor: 7440,
      entries: 5,
    });
    expect(
      moneyTotals([
        { currencyCode: 'SAR', kind: 'RECEIPT', amountMinor: 1, entries: 1 },
        { currencyCode: 'AED', kind: 'RECEIPT', amountMinor: 2, entries: 1 },
      ]).map((t) => t.currencyCode),
    ).toEqual(['AED', 'SAR']);
  });

  it('says why an order still owes money', () => {
    expect(owingKind('COD_PENDING')).toBe('CASH_TO_COLLECT');
    expect(owingKind('PARTIALLY_PAID')).toBe('PART_PAID');
    expect(owingKind('UNPAID')).toBe('WAITING_FOR_PAYMENT');
    expect(owingKind('PENDING')).toBe('WAITING_FOR_PAYMENT');
  });
});

describe('report scope (step 9.6)', () => {
  /** Runs the report body straight away, without a database. */
  class Probe extends ReportsAccess {
    override runReaching<T>(
      _actor: AdminActor,
      _brandId: string,
      _permissions: readonly string[],
      fn: (tx: Tx) => Promise<T>,
    ): Promise<T> {
      return fn(null as unknown as Tx);
    }
  }
  const access = new Probe(null as never, null as never);
  const sqlOf = (s: { strings: readonly string[] }) => s.strings.join('?').replace(/\s+/g, ' ');
  const brand = '00000000-0000-0000-0000-00000000000b';
  const scopeOf = (a: AdminActor, filter: { marketId?: string; branchId?: string } = {}) =>
    access.open(a, brand, 'tax', filter, (_tx, scope) => Promise.resolve(scope));

  it('limits rows to the brand only for a grant over the whole brand', async () => {
    const scope = await scopeOf(actor(grant('finance.view', { brandId: brand })));
    expect(scope.parts).toBeNull();
    const sql = access.where(scope, 'o');
    expect(sqlOf(sql)).toBe('o.brand_id = ?::uuid');
    expect(sql.values).toEqual([brand]);
  });

  it('keeps the parts of the brand each grant reaches, ignoring other permissions and brands', async () => {
    const scope = await scopeOf(
      actor(
        grant('finance.view', { brandId: brand, marketId: 'm1' }),
        grant('finance.view', { brandId: brand, branchId: 'b1' }),
        grant('reports.view', { brandId: brand }),
        grant('finance.view', { brandId: 'another-brand' }),
      ),
      { branchId: 'b2' },
    );
    expect(scope).toEqual({
      brandId: brand,
      parts: [
        { marketId: 'm1', branchId: null },
        { marketId: null, branchId: 'b1' },
      ],
      marketId: undefined,
      branchId: 'b2',
    });
  });

  it('limits rows to the markets and branches the grants reach', () => {
    const where = access.where(
      {
        brandId: brand,
        parts: [
          { marketId: 'm1', branchId: null },
          { marketId: null, branchId: 'b1' },
        ],
        branchId: 'b2',
      },
      'e',
    );
    expect(sqlOf(where)).toBe(
      'e.brand_id = ?::uuid AND e.branch_id = ?::uuid AND ((e.market_id = ?::uuid) OR (e.branch_id = ?::uuid))',
    );
    expect(where.values).toEqual([brand, 'b2', 'm1', 'b1']);
  });

  it('matches a market through its branches for tables without a market', () => {
    const where = access.where(
      { brandId: brand, parts: [{ marketId: 'm1', branchId: null }] },
      'h',
      false,
    );
    expect(sqlOf(where)).toContain(
      'h.branch_id IN (SELECT bm.branch_id FROM branch_market bm WHERE bm.market_id = ?::uuid)',
    );
  });

  it('finds nothing when no grant reaches the brand part', () => {
    expect(sqlOf(access.where({ brandId: brand, parts: [] }, 'o'))).toBe(
      'o.brand_id = ?::uuid AND FALSE',
    );
  });
});
