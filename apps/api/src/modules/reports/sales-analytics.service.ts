import { Injectable } from '@nestjs/common';
import type { ReportFilter } from '@matilda/validation';
import { Prisma } from '../../generated/prisma/client';
import type { AdminActor } from '../admin/admin-common';
import type { Tx } from '../admin/brand-access';
import { can } from '../iam/authorization/scope';
import { type SalesDayRow, confirmedDaySql, salesDayRows } from './daily-summary';
import { bucketOf, instantWindow } from './report-period';
import { accumulate, average, num } from './report-shape';
import { type ReportScope, ReportsAccess } from './reports-common';

/** Rows listed in the product and customer tables at most. */
const TOP = 200;
const TOP_CUSTOMERS = 20;

/** Items per order with two decimals (a ratio, not money). */
export const perOrder = (items: number, orders: number): number =>
  orders > 0 ? Math.round((items / orders) * 100) / 100 : 0;

const valueFigures = () => ({ orders: 0, items: 0, totalMinor: 0, netSalesMinor: 0 });
type ValueFigures = ReturnType<typeof valueFigures>;

export function addValue(f: ValueFigures, r: SalesDayRow): void {
  f.orders += r.ordersCount;
  f.items += r.itemsCount;
  f.totalMinor += r.totalMinor;
  f.netSalesMinor += r.totalMinor - r.taxMinor;
}

/** Average order and items per order; net sales leave out tax. */
export const finishValue = <T extends ValueFigures>(f: T) => ({
  ...f,
  averageOrderMinor: average(f.totalMinor, f.orders),
  itemsPerOrder: perOrder(f.items, f.orders),
});

/** The `limit` largest items of each currency, currencies in order, largest first. */
export function topPerCurrency<T>(
  items: readonly T[],
  currency: (item: T) => string,
  size: (item: T) => number,
  limit: number,
): T[] {
  const sorted = [...items].sort(
    (a, b) => currency(a).localeCompare(currency(b)) || size(b) - size(a),
  );
  const seen = new Map<string, number>();
  return sorted.filter((item) => {
    const n = (seen.get(currency(item)) ?? 0) + 1;
    seen.set(currency(item), n);
    return n <= limit;
  });
}

/** A line name in English, or in the first language it has. */
const lineName = Prisma.sql`COALESCE(l.name->>'en', (SELECT x.value FROM jsonb_each_text(l.name) x LIMIT 1))`;

/**
 * Sales analytics of Phase 9 step 9.8 (docs/PHASE-9-PLAN.md section 5, sales 11 to 14), behind
 * `reports.view` and the person's market and branch reach. Orders count on the day they were
 * confirmed and never when cancelled; ended days come from the daily summary, today live (D9-08).
 * Customer names appear only for people who also hold `customers.view`.
 */
@Injectable()
export class SalesAnalyticsService {
  constructor(private readonly access: ReportsAccess) {}

  /** Best sellers by quantity and money: products, sizes, extras, categories and collections. */
  products(actor: AdminActor, brandId: string, filter: ReportFilter) {
    return this.access.open(actor, brandId, 'products', filter, async (tx, scope) => {
      const lines = await tx.$queryRaw<
        {
          kind: string;
          product_id: string | null;
          variation_id: string | null;
          currency: string;
          name: string | null;
          sku: string | null;
          quantity: bigint;
          orders: bigint;
          sales: bigint | null;
          whole: number;
        }[]
      >(Prisma.sql`
        WITH line AS (${this.lines(scope, filter)})
        SELECT kind, product_id, variation_id, currency, MAX(name) AS name, MAX(sku) AS sku,
               SUM(quantity) AS quantity, COUNT(DISTINCT order_id) AS orders, SUM(total_minor) AS sales,
               GROUPING(variation_id) AS whole
          FROM line
         GROUP BY GROUPING SETS ((kind, product_id, variation_id, currency), (kind, product_id, currency))
         ORDER BY sales DESC NULLS LAST`);
      const groups = async (table: 'category' | 'collection') => {
        const link =
          table === 'category' ? Prisma.raw('product_category') : Prisma.raw('product_collection');
        const key = table === 'category' ? Prisma.raw('category_id') : Prisma.raw('collection_id');
        const names =
          table === 'category'
            ? Prisma.raw('category_translation')
            : Prisma.raw('collection_translation');
        return tx.$queryRaw<
          {
            id: string;
            currency: string;
            name: string | null;
            quantity: bigint;
            orders: bigint;
            sales: bigint | null;
          }[]
        >(Prisma.sql`
          WITH line AS (${this.lines(scope, filter)})
          SELECT g.${key} AS id, line.currency,
                 (SELECT t.name FROM ${names} t WHERE t.${key} = g.${key} AND t.brand_id = ${brandId}::uuid
                   ORDER BY (t.language = 'en') DESC, t.language LIMIT 1) AS name,
                 SUM(line.quantity) AS quantity, COUNT(DISTINCT line.order_id) AS orders,
                 SUM(line.total_minor) AS sales
            FROM line
            JOIN ${link} g ON g.product_id = line.product_id AND g.brand_id = ${brandId}::uuid
           WHERE line.kind = 'PRODUCT'
           GROUP BY g.${key}, line.currency
           ORDER BY sales DESC NULLS LAST
           LIMIT ${this.access.listLimit(TOP)}`);
      };
      const shape = (rows: typeof lines) =>
        rows.slice(0, this.access.listLimit(TOP)).map((r) => ({
          productId: r.product_id,
          variationId: r.variation_id,
          name: r.name,
          sku: r.sku,
          currencyCode: r.currency,
          quantity: num(r.quantity),
          orders: num(r.orders),
          salesMinor: num(r.sales),
        }));
      // `whole` rows add up every size of a product; the others are one size each.
      const whole = (kind: string) => lines.filter((l) => l.kind === kind && num(l.whole) === 1);
      const groupShape = (rows: Awaited<ReturnType<typeof groups>>) =>
        rows.map((r) => ({
          id: r.id,
          name: r.name,
          currencyCode: r.currency,
          quantity: num(r.quantity),
          orders: num(r.orders),
          salesMinor: num(r.sales),
        }));
      return {
        report: 'products' as const,
        period: { from: filter.from, to: filter.to },
        products: shape(whole('PRODUCT')).map(({ variationId: _size, ...p }) => p),
        sizes: shape(
          lines.filter((l) => l.kind === 'PRODUCT' && num(l.whole) === 0 && l.variation_id),
        ),
        extras: shape(whole('ADD_ON')).map(({ variationId: _size, ...p }) => p),
        gifts: shape(whole('GIFT')).map(({ variationId: _size, ...p }) => p),
        categories: groupShape(await groups('category')),
        collections: groupShape(await groups('collection')),
      };
    });
  }

  /** New against returning customers, repeat rate, and the top customers of the period. */
  customers(actor: AdminActor, brandId: string, filter: ReportFilter) {
    return this.access.open(actor, brandId, 'customers', filter, async (tx, scope) => {
      const days = await this.days(tx, scope, filter);
      const byPeriod = new Map<
        string,
        { bucket: string; orders: number; newCustomerOrders: number; returningOrders: number }
      >();
      for (const d of days) {
        const bucket = bucketOf(d.day, filter.groupBy);
        accumulate(
          byPeriod,
          bucket,
          () => ({ bucket, orders: 0, newCustomerOrders: 0, returningOrders: 0 }),
          (r) => {
            r.orders += d.ordersCount;
            r.newCustomerOrders += d.newCustomerOrders;
            r.returningOrders += d.ordersCount - d.newCustomerOrders;
          },
        );
      }
      const w = instantWindow(filter);
      const buyers = await tx.$queryRaw<
        {
          key: string;
          customer_id: string | null;
          currency: string;
          orders: bigint;
          total: bigint | null;
          name: string | null;
        }[]
      >(Prisma.sql`
        SELECT COALESCE(o.customer_id::text, 'guest:' || lower(o.contact_email)) AS key,
               o.customer_id, o.currency_code AS currency, COUNT(*) AS orders,
               SUM(o.total_minor) AS total,
               (array_agg(o.contact_name ORDER BY o.confirmed_at DESC))[1] AS name
          FROM customer_order o
          JOIN market m ON m.id = o.market_id
         WHERE ${this.confirmed(scope, filter, w)}
         GROUP BY 1, 2, 3`);
      const people = new Map<string, number>();
      for (const b of buyers) people.set(b.key, (people.get(b.key) ?? 0) + num(b.orders));
      const showNames = can(actor.grants, 'customers.view', { brandId });
      const totals = days.reduce(
        (t, d) => ({
          orders: t.orders + d.ordersCount,
          newCustomerOrders: t.newCustomerOrders + d.newCustomerOrders,
        }),
        { orders: 0, newCustomerOrders: 0 },
      );
      return {
        report: 'customers' as const,
        period: { from: filter.from, to: filter.to, groupBy: filter.groupBy },
        totals: {
          ...totals,
          returningOrders: totals.orders - totals.newCustomerOrders,
          customers: people.size,
          repeatCustomers: [...people.values()].filter((n) => n >= 2).length,
        },
        rows: [...byPeriod.values()].sort((a, b) => a.bucket.localeCompare(b.bucket)),
        namesShown: showNames,
        topCustomers: topPerCurrency(
          buyers,
          (b) => b.currency,
          (b) => num(b.total),
          this.access.listLimit(TOP_CUSTOMERS),
        ).map((b) => ({
          customerId: b.customer_id,
          guest: b.customer_id === null,
          name: showNames ? b.name : null,
          currencyCode: b.currency,
          orders: num(b.orders),
          totalMinor: num(b.total),
        })),
      };
    });
  }

  /**
   * Orders and sales by how they were taken (website, WhatsApp, phone, walk-in), where website
   * shoppers came from, and coupons and promotions used with the discount they cost.
   */
  channels(actor: AdminActor, brandId: string, filter: ReportFilter) {
    return this.access.open(actor, brandId, 'channels', filter, async (tx, scope) => {
      const days = await this.days(tx, scope, filter);
      const bySource = new Map<string, ValueFigures & { source: string; currencyCode: string }>();
      for (const d of days) {
        accumulate(
          bySource,
          `${d.source}|${d.currencyCode}`,
          () => ({ source: d.source, currencyCode: d.currencyCode, ...valueFigures() }),
          (f) => addValue(f, d),
        );
      }
      const w = instantWindow(filter);
      const origins = await tx.$queryRaw<
        { origin: string | null; currency: string; orders: bigint; total: bigint | null }[]
      >(Prisma.sql`
        SELECT o.origin_channel AS origin, o.currency_code AS currency, COUNT(*) AS orders,
               SUM(o.total_minor) AS total
          FROM customer_order o
          JOIN market m ON m.id = o.market_id
         WHERE ${this.confirmed(scope, filter, w)} AND o.source = 'WEBSITE'
         GROUP BY 1, 2
         ORDER BY orders DESC`);
      const promotions = await tx.$queryRaw<
        {
          promotion_id: string | null;
          coupon_code: string | null;
          kind: string;
          name: string | null;
          currency: string;
          orders: bigint;
          discount: bigint | null;
        }[]
      >(Prisma.sql`
        SELECT p.promotion_id, upper(p.coupon_code) AS coupon_code, p.kind::text AS kind,
               MAX(COALESCE(p.name->>'en', (SELECT x.value FROM jsonb_each_text(p.name) x LIMIT 1))) AS name,
               o.currency_code AS currency, COUNT(DISTINCT o.id) AS orders, SUM(p.amount_minor) AS discount
          FROM customer_order o
          JOIN market m ON m.id = o.market_id
          JOIN order_promotion p ON p.order_id = o.id AND p.brand_id = o.brand_id
                                AND p.revision = o.current_revision
         WHERE ${this.confirmed(scope, filter, w)}
         GROUP BY p.promotion_id, upper(p.coupon_code), p.kind, o.currency_code
         ORDER BY discount DESC NULLS LAST`);
      return {
        report: 'channels' as const,
        period: { from: filter.from, to: filter.to },
        bySource: [...bySource.values()].sort((a, b) => b.orders - a.orders).map(finishValue),
        websiteOrigins: origins.map((o) => ({
          origin: o.origin,
          currencyCode: o.currency,
          orders: num(o.orders),
          totalMinor: num(o.total),
        })),
        promotions: promotions.map((p) => ({
          promotionId: p.promotion_id,
          couponCode: p.coupon_code,
          kind: p.kind,
          name: p.name,
          currencyCode: p.currency,
          orders: num(p.orders),
          discountMinor: num(p.discount),
        })),
      };
    });
  }

  /** Average order value and items per order, by channel, branch and period. */
  orderValue(actor: AdminActor, brandId: string, filter: ReportFilter) {
    return this.access.open(actor, brandId, 'order-value', filter, async (tx, scope) => {
      const days = await this.days(tx, scope, filter);
      type Keyed = ValueFigures & { currencyCode: string };
      const bySource = new Map<string, Keyed & { source: string }>();
      const byBranch = new Map<string, Keyed & { branchId: string | null }>();
      const byPeriod = new Map<string, Keyed & { bucket: string }>();
      const totals = new Map<string, Keyed>();
      for (const d of days) {
        const c = d.currencyCode;
        const add = (f: ValueFigures) => addValue(f, d);
        accumulate(
          bySource,
          `${d.source}|${c}`,
          () => ({ source: d.source, currencyCode: c, ...valueFigures() }),
          add,
        );
        accumulate(
          byBranch,
          `${d.branchId ?? ''}|${c}`,
          () => ({ branchId: d.branchId, currencyCode: c, ...valueFigures() }),
          add,
        );
        const bucket = bucketOf(d.day, filter.groupBy);
        accumulate(
          byPeriod,
          `${bucket}|${c}`,
          () => ({ bucket, currencyCode: c, ...valueFigures() }),
          add,
        );
        accumulate(totals, c, () => ({ currencyCode: c, ...valueFigures() }), add);
      }
      const byOrders = (a: { orders: number }, b: { orders: number }) => b.orders - a.orders;
      return {
        report: 'order-value' as const,
        period: { from: filter.from, to: filter.to, groupBy: filter.groupBy },
        totals: [...totals.values()]
          .sort((a, b) => a.currencyCode.localeCompare(b.currencyCode))
          .map(finishValue),
        bySource: [...bySource.values()].sort(byOrders).map(finishValue),
        byBranch: [...byBranch.values()].sort(byOrders).map(finishValue),
        rows: [...byPeriod.values()]
          .sort(
            (a, b) =>
              a.bucket.localeCompare(b.bucket) || a.currencyCode.localeCompare(b.currencyCode),
          )
          .map(finishValue),
      };
    });
  }

  // ------------------------------------------------------------------ queries

  private days(tx: Tx, scope: ReportScope, filter: ReportFilter) {
    return salesDayRows(
      tx,
      { o: this.access.where(scope, 'o'), ds: this.access.where(scope, 'ds') },
      filter,
      instantWindow(filter),
    );
  }

  /** Orders (`o`, market `m`) confirmed in the period, not cancelled, inside the scope. */
  private confirmed(scope: ReportScope, filter: ReportFilter, w: { start: Date; end: Date }) {
    return Prisma.sql`${this.access.where(scope, 'o')}
      AND o.status NOT IN ('DRAFT', 'CANCELLED') AND o.confirmed_at IS NOT NULL
      AND o.confirmed_at >= ${w.start} AND o.confirmed_at < ${w.end}
      AND ${confirmedDaySql} BETWEEN ${filter.from}::date AND ${filter.to}::date`;
  }

  /** The current lines of the orders confirmed in the period. */
  private lines(scope: ReportScope, filter: ReportFilter) {
    return Prisma.sql`
      SELECT l.kind::text AS kind, l.product_id, l.variation_id, o.currency_code AS currency,
             o.id AS order_id, ${lineName} AS name, l.sku, l.quantity, l.total_minor
        FROM customer_order o
        JOIN market m ON m.id = o.market_id
        JOIN order_line l ON l.order_id = o.id AND l.brand_id = o.brand_id
                         AND l.revision = o.current_revision
       WHERE ${this.confirmed(scope, filter, instantWindow(filter))}`;
  }
}
