import { Prisma } from '../../generated/prisma/client';
import type { Tx } from '../admin/brand-access';

/**
 * The daily sales summary (D9-08): orders taken per brand, market, branch, market-local day,
 * currency and source, by the day the order was confirmed (D9-03). Only days before the market's
 * today are kept; reports read today and yesterday live, so a day that has just ended is right
 * before the next run has built it. Rebuilding a day replaces its rows, so it can run as often as
 * needed. Plain functions over a transaction, so the job, the rebuild route and the day
 * close share them without module wiring.
 */

/**
 * True for an order that is its customer's first: no earlier confirmed, not cancelled order of the
 * same account, or, for a guest, of the same email without an account.
 */
// Two separate lookups (not one CASE inside the condition) so each can use its index:
// `customer_order_first_by_customer_idx` and `customer_order_first_by_guest_email_idx`. Emails are saved
// in lower case, and are compared as they are: under row-level security an index over lower() is not used.
export const firstOrderSql = Prisma.sql`(CASE WHEN o.customer_id IS NOT NULL THEN NOT EXISTS (
  SELECT 1 FROM customer_order p
   WHERE p.brand_id = o.brand_id AND p.customer_id = o.customer_id
     AND p.confirmed_at < o.confirmed_at AND p.id <> o.id
     AND p.status NOT IN ('DRAFT', 'CANCELLED'))
  ELSE NOT EXISTS (
  SELECT 1 FROM customer_order p
   WHERE p.brand_id = o.brand_id AND p.customer_id IS NULL
     AND p.contact_email = o.contact_email
     AND p.confirmed_at < o.confirmed_at AND p.id <> o.id
     AND p.status NOT IN ('DRAFT', 'CANCELLED')) END)`;

/** The market-local day an order was confirmed on (needs `o` and its market `m`). */
export const confirmedDaySql = Prisma.sql`(o.confirmed_at AT TIME ZONE m.timezone)::date`;

/**
 * Confirmed orders matching `where` (written over `o` and `m`), grouped like the summary table.
 * Cancelled orders are counted apart and never in the sales figures.
 */
export const orderDaySelect = (where: Prisma.Sql) => Prisma.sql`
  SELECT o.brand_id, o.market_id, o.branch_id, ${confirmedDaySql} AS business_day,
         o.currency_code, o.source,
         (COUNT(*) FILTER (WHERE o.status <> 'CANCELLED'))::int AS orders_count,
         COALESCE(SUM(li.items) FILTER (WHERE o.status <> 'CANCELLED'), 0)::int AS items_count,
         COALESCE(SUM(o.subtotal_minor) FILTER (WHERE o.status <> 'CANCELLED'), 0)::bigint AS subtotal_minor,
         COALESCE(SUM(o.discount_minor) FILTER (WHERE o.status <> 'CANCELLED'), 0)::bigint AS discount_minor,
         COALESCE(SUM(o.delivery_fee_minor) FILTER (WHERE o.status <> 'CANCELLED'), 0)::bigint AS delivery_fee_minor,
         COALESCE(SUM(o.tax_minor) FILTER (WHERE o.status <> 'CANCELLED'), 0)::bigint AS tax_minor,
         COALESCE(SUM(o.total_minor) FILTER (WHERE o.status <> 'CANCELLED'), 0)::bigint AS total_minor,
         (COUNT(*) FILTER (WHERE o.status = 'CANCELLED'))::int AS cancelled_count,
         COALESCE(SUM(o.total_minor) FILTER (WHERE o.status = 'CANCELLED'), 0)::bigint AS cancelled_total_minor,
         (COUNT(*) FILTER (WHERE o.status <> 'CANCELLED' AND ${firstOrderSql}))::int AS new_customer_orders
    FROM customer_order o
    JOIN market m ON m.id = o.market_id
    LEFT JOIN LATERAL (
      SELECT SUM(l.quantity) AS items FROM order_line l
       WHERE l.order_id = o.id AND l.brand_id = o.brand_id
         AND l.revision = o.current_revision AND l.kind = 'PRODUCT') li ON TRUE
   WHERE o.confirmed_at IS NOT NULL AND o.status <> 'DRAFT' AND ${where}
   GROUP BY 1, 2, 3, 4, 5, 6`;

/** One group of orders taken: a summary row, or the same figures read live for today. */
export interface SalesDayRow {
  day: string;
  marketId: string;
  branchId: string | null;
  currencyCode: string;
  source: string;
  ordersCount: number;
  itemsCount: number;
  subtotalMinor: number;
  discountMinor: number;
  deliveryFeeMinor: number;
  taxMinor: number;
  totalMinor: number;
  cancelledCount: number;
  cancelledTotalMinor: number;
  newCustomerOrders: number;
}

interface RawDayRow {
  business_day: string;
  market_id: string;
  branch_id: string | null;
  currency_code: string;
  source: string;
  orders_count: number;
  items_count: number;
  subtotal_minor: bigint;
  discount_minor: bigint;
  delivery_fee_minor: bigint;
  tax_minor: bigint;
  total_minor: bigint;
  cancelled_count: number;
  cancelled_total_minor: bigint;
  new_customer_orders: number;
}

const toDayRow = (r: RawDayRow): SalesDayRow => ({
  day: r.business_day,
  marketId: r.market_id,
  branchId: r.branch_id,
  currencyCode: r.currency_code,
  source: r.source,
  ordersCount: Number(r.orders_count),
  itemsCount: Number(r.items_count),
  subtotalMinor: Number(r.subtotal_minor),
  discountMinor: Number(r.discount_minor),
  deliveryFeeMinor: Number(r.delivery_fee_minor),
  taxMinor: Number(r.tax_minor),
  totalMinor: Number(r.total_minor),
  cancelledCount: Number(r.cancelled_count),
  cancelledTotalMinor: Number(r.cancelled_total_minor),
  newCustomerOrders: Number(r.new_customer_orders),
});

/** The first market-local day reports read live, not from the summary: yesterday (needs `m`). */
const liveFromSql = Prisma.sql`((now() AT TIME ZONE m.timezone)::date - 1)`;

/**
 * Orders taken in a period (market-local days, both included): older days from the summary table,
 * yesterday and today read live (D9-08). `scope` gives the person's reach over `o` (orders) and
 * `ds` (summary rows); `window` holds instants surely covering the period.
 */
export async function salesDayRows(
  tx: Tx,
  scope: { o: Prisma.Sql; ds: Prisma.Sql },
  period: { from: string; to: string },
  window: { start: Date; end: Date },
): Promise<SalesDayRow[]> {
  const past = await tx.$queryRaw<RawDayRow[]>(Prisma.sql`
    SELECT ds.business_day::text AS business_day, ds.market_id, ds.branch_id, ds.currency_code,
           ds.source::text AS source, ds.orders_count, ds.items_count, ds.subtotal_minor,
           ds.discount_minor, ds.delivery_fee_minor, ds.tax_minor, ds.total_minor,
           ds.cancelled_count, ds.cancelled_total_minor, ds.new_customer_orders
      FROM daily_sales_summary ds
      JOIN market m ON m.id = ds.market_id
     WHERE ${scope.ds}
       AND ds.business_day BETWEEN ${period.from}::date AND ${period.to}::date
       AND ds.business_day < ${liveFromSql}`);
  const live = await tx.$queryRaw<RawDayRow[]>(Prisma.sql`
    SELECT r.business_day::text AS business_day, r.market_id, r.branch_id, r.currency_code,
           r.source::text AS source, r.orders_count, r.items_count, r.subtotal_minor,
           r.discount_minor, r.delivery_fee_minor, r.tax_minor, r.total_minor,
           r.cancelled_count, r.cancelled_total_minor, r.new_customer_orders
      FROM (${orderDaySelect(Prisma.sql`${scope.o}
        AND o.confirmed_at >= ${window.start} AND o.confirmed_at < ${window.end}
        AND ${confirmedDaySql} BETWEEN ${period.from}::date AND ${period.to}::date
        AND ${confirmedDaySql} >= ${liveFromSql}`)}) r`);
  return [...past, ...live].map(toDayRow);
}

/** Replaces the summary rows of the (brand, market, day) keys `target` yields. */
async function replace(tx: Tx, target: Prisma.Sql): Promise<number> {
  // The days are worked out once and handed over as values. Orders are picked by a plain list of
  // days and the exact (market, day) pairs are checked on the grouped rows: joining the pairs to the
  // orders made the planner read every order again for each day.
  const keys = await tx.$queryRaw<{ brand_id: string; market_id: string; day: string }[]>(
    Prisma.sql`SELECT t.brand_id, t.market_id, t.day::text AS day FROM (${target}) t`,
  );
  if (keys.length === 0) return 0;
  // One rebuild of a brand at a time, so two runs never insert the same key; a day close in one
  // brand never waits for another brand's rebuild. Locks are taken in one order, never crosswise.
  for (const brandId of [...new Set(keys.map((k) => k.brand_id))].sort()) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`daily-sales-summary:${brandId}`}))`;
  }
  const days = [...new Set(keys.map((k) => k.day))].sort();
  const [first, last] = [days[0], days[days.length - 1]];
  const wanted = Prisma.sql`
    SELECT k.market_id, k.day FROM unnest(
      ${keys.map((k) => k.market_id)}::uuid[], ${keys.map((k) => k.day)}::date[]) AS k(market_id, day)`;
  await tx.$executeRaw(Prisma.sql`
    DELETE FROM daily_sales_summary s
     USING (${wanted}) t
     WHERE s.market_id = t.market_id AND s.business_day = t.day`);
  return tx.$executeRaw(Prisma.sql`
    INSERT INTO daily_sales_summary (id, brand_id, market_id, branch_id, business_day, currency_code,
      source, orders_count, items_count, subtotal_minor, discount_minor, delivery_fee_minor, tax_minor,
      total_minor, cancelled_count, cancelled_total_minor, new_customer_orders, refreshed_at)
    SELECT gen_random_uuid(), r.brand_id, r.market_id, r.branch_id, r.business_day, r.currency_code,
      r.source, r.orders_count, r.items_count, r.subtotal_minor, r.discount_minor, r.delivery_fee_minor,
      r.tax_minor, r.total_minor, r.cancelled_count, r.cancelled_total_minor, r.new_customer_orders, now()
      FROM (${orderDaySelect(Prisma.sql`
        o.confirmed_at >= ${first}::date - 1 AND o.confirmed_at < ${last}::date + 2
        AND ${confirmedDaySql} = ANY(${days}::date[])`)}) r
     WHERE (r.market_id, r.business_day) IN (${wanted})`);
}

/** Days before the market's today: the summary never holds a day still running. */
const pastDay = Prisma.sql`d.day < (now() AT TIME ZONE m.timezone)::date`;

/**
 * Rebuilds one brand's days `from` to `to` (market-local, both included) in every market of the
 * brand, skipping days not yet ended. Returns the number of summary rows written.
 */
export function rebuildBrandDays(tx: Tx, brandId: string, from: string, to: string) {
  return replace(
    tx,
    Prisma.sql`
      SELECT m.brand_id, m.id AS market_id, d.day
        FROM market m
        CROSS JOIN LATERAL (
          SELECT g::date AS day FROM generate_series(${from}::date, ${to}::date, interval '1 day') g) d
       WHERE m.brand_id = ${brandId}::uuid AND ${pastDay}`,
  );
}

/**
 * The regular run, over every brand (platform scope): the last `days` ended days of each market,
 * and any earlier day holding an order changed since `changedSince` (a late cancellation).
 */
export function rebuildRecent(tx: Tx, days = 3, changedSince = new Date(Date.now() - 3_600_000)) {
  return replace(
    tx,
    Prisma.sql`
      SELECT DISTINCT d.brand_id, d.market_id, d.day FROM (
        SELECT m.brand_id, m.id AS market_id, ((now() AT TIME ZONE m.timezone)::date - k) AS day
          FROM market m CROSS JOIN generate_series(1, ${days}::int) k
        UNION
        SELECT o.brand_id, o.market_id, ${confirmedDaySql} AS day
          FROM customer_order o JOIN market m ON m.id = o.market_id
         WHERE o.confirmed_at IS NOT NULL
           AND o.updated_at >= ${changedSince}) d
        JOIN market m ON m.id = d.market_id
       WHERE ${pastDay}`,
  );
}
