import { Injectable } from '@nestjs/common';
import type { ReportFilter } from '@matilda/validation';
import { Prisma } from '../../generated/prisma/client';
import type { AdminActor } from '../admin/admin-common';
import type { Tx } from '../admin/brand-access';
import { bucketOf, instantWindow } from './report-period';
import { accumulate, average, num } from './report-shape';
import { type ReportScope, ReportsAccess } from './reports-common';

const NO_REASON = 'No reason given';

/** One group of finished trips, as the deliveries query returns it. */
export interface TripGroup {
  branchId: string;
  areaId: string | null;
  areaCode: string | null;
  riderStaffId: string;
  status: 'DELIVERED' | 'FAILED';
  onTime: boolean | null;
  failureReason: string | null;
  trips: number;
  secondsOut: number;
  timed: number;
}

const tripFigures = () => ({
  trips: 0,
  delivered: 0,
  onTime: 0,
  late: 0,
  failed: 0,
  averageMinutesOut: 0,
  secondsOut: 0,
  timed: 0,
});
type TripFigures = ReturnType<typeof tripFigures>;

/** Adds a group of trips: delivered inside the slot is on time, after it late; failed apart. */
export function addTrips(f: TripFigures, g: TripGroup): void {
  f.trips += g.trips;
  if (g.status === 'DELIVERED') {
    f.delivered += g.trips;
    if (g.onTime) f.onTime += g.trips;
    else f.late += g.trips;
  } else f.failed += g.trips;
  f.secondsOut += g.secondsOut;
  f.timed += g.timed;
}

/** Average time out in whole minutes; the working sums are not returned. */
export function finishTrips<T extends TripFigures>(f: T): Omit<T, 'secondsOut' | 'timed'> {
  const { secondsOut, timed, ...rest } = f;
  return { ...rest, averageMinutesOut: average(secondsOut / 60, timed) };
}

/** Free-text reasons grouped without regard to case or spacing, most frequent first. */
export function topReasons(items: { reason: string | null; count: number }[], limit = 10) {
  const reasons = new Map<string, { reason: string; count: number }>();
  for (const item of items) {
    const reason = (item.reason ?? '').trim().replace(/\s+/g, ' ') || NO_REASON;
    accumulate(
      reasons,
      reason.toLowerCase(),
      () => ({ reason, count: 0 }),
      (r) => {
        r.count += item.count;
      },
    );
  }
  return [...reasons.values()]
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason))
    .slice(0, limit);
}

/**
 * Operations reports of Phase 9 step 9.7 (docs/PHASE-9-PLAN.md section 5, operations 7 to 10),
 * behind `reports.view` and the person's market and branch reach: deliveries and riders by the
 * order's delivery day, orders by the market-local day they were placed, production by the day the
 * task was created. No money figures except the cash riders hold now.
 */
@Injectable()
export class OperationsReportsService {
  constructor(private readonly access: ReportsAccess) {}

  /** Trips delivered on time (inside the slot), late and failed, by branch, area and rider. */
  deliveries(actor: AdminActor, brandId: string, filter: ReportFilter) {
    return this.access.open(actor, brandId, 'deliveries', filter, async (tx, scope) => {
      const groups = await this.trips(tx, scope, filter);
      const byBranch = new Map<string, TripFigures & { branchId: string }>();
      const byArea = new Map<
        string,
        TripFigures & { areaId: string | null; areaCode: string | null }
      >();
      const byRider = new Map<string, TripFigures & { riderStaffId: string }>();
      const totals = tripFigures();
      for (const g of groups) {
        const add = (f: TripFigures) => addTrips(f, g);
        accumulate(byBranch, g.branchId, () => ({ branchId: g.branchId, ...tripFigures() }), add);
        accumulate(
          byArea,
          g.areaId ?? '',
          () => ({ areaId: g.areaId, areaCode: g.areaCode, ...tripFigures() }),
          add,
        );
        accumulate(
          byRider,
          g.riderStaffId,
          () => ({ riderStaffId: g.riderStaffId, ...tripFigures() }),
          add,
        );
        add(totals);
      }
      const byTrips = (a: { trips: number }, b: { trips: number }) => b.trips - a.trips;
      return {
        report: 'deliveries' as const,
        period: { from: filter.from, to: filter.to },
        totals: finishTrips(totals),
        byBranch: [...byBranch.values()].sort(byTrips).map(finishTrips),
        byArea: [...byArea.values()].sort(byTrips).map(finishTrips),
        byRider: [...byRider.values()].sort(byTrips).map(finishTrips),
        failureReasons: topReasons(
          groups
            .filter((g) => g.status === 'FAILED')
            .map((g) => ({ reason: g.failureReason, count: g.trips })),
        ),
      };
    });
  }

  /** Each rider's trips, failed trips, average time out and the cash they hold now. */
  riders(actor: AdminActor, brandId: string, filter: ReportFilter) {
    return this.access.open(actor, brandId, 'riders', filter, async (tx, scope) => {
      const groups = await this.trips(tx, scope, filter);
      const cash = await tx.$queryRaw<
        { rider: string; currency: string; deliveries: bigint; amount: bigint | null }[]
      >(Prisma.sql`
        SELECT c.rider_staff_id AS rider, c.currency_code AS currency,
               COUNT(*) AS deliveries, SUM(c.collected_minor) AS amount
          FROM cash_collection c
          JOIN customer_order o ON o.id = c.order_id AND o.brand_id = c.brand_id
         WHERE ${this.access.where(scope, 'o')} AND c.status = 'WITH_RIDER'
         GROUP BY c.rider_staff_id, c.currency_code`);
      const riders = new Map<
        string,
        TripFigures & {
          riderStaffId: string;
          cashHeld: { currencyCode: string; deliveries: number; amountMinor: number }[];
        }
      >();
      const start = (riderStaffId: string) => () => ({
        riderStaffId,
        cashHeld: [] as { currencyCode: string; deliveries: number; amountMinor: number }[],
        ...tripFigures(),
      });
      for (const g of groups) {
        accumulate(riders, g.riderStaffId, start(g.riderStaffId), (f) => addTrips(f, g));
      }
      for (const c of cash) {
        accumulate(riders, c.rider, start(c.rider), (f) => {
          f.cashHeld.push({
            currencyCode: c.currency,
            deliveries: num(c.deliveries),
            amountMinor: num(c.amount),
          });
        });
      }
      return {
        report: 'riders' as const,
        period: { from: filter.from, to: filter.to },
        riders: [...riders.values()]
          .sort((a, b) => b.trips - a.trips || a.riderStaffId.localeCompare(b.riderStaffId))
          .map(finishTrips),
      };
    });
  }

  /**
   * Orders placed in the period: by status and branch, cancellations with reasons, busy times
   * (weekday and hour, market-local) and delivery slots used against their capacity.
   */
  orders(actor: AdminActor, brandId: string, filter: ReportFilter) {
    return this.access.open(actor, brandId, 'orders', filter, async (tx, scope) => {
      const w = instantWindow(filter);
      const placed = Prisma.sql`
          FROM customer_order o
          JOIN market m ON m.id = o.market_id
         WHERE ${this.access.where(scope, 'o')} AND o.status <> 'DRAFT'
           AND o.placed_at >= ${w.start} AND o.placed_at < ${w.end}
           AND (o.placed_at AT TIME ZONE m.timezone)::date BETWEEN ${filter.from}::date AND ${filter.to}::date`;
      const statuses = await tx.$queryRaw<
        { day: string; branch_id: string | null; status: string; orders: bigint }[]
      >(Prisma.sql`
        SELECT (o.placed_at AT TIME ZONE m.timezone)::date::text AS day, o.branch_id,
               o.status::text AS status, COUNT(*) AS orders
        ${placed}
         GROUP BY 1, 2, 3`);
      const cancelled = await tx.$queryRaw<{ reason: string | null; orders: bigint }[]>(Prisma.sql`
        SELECT o.cancel_reason AS reason, COUNT(*) AS orders
        ${placed} AND o.status = 'CANCELLED'
         GROUP BY 1`);
      const busy = await tx.$queryRaw<
        { weekday: number; hour: number; orders: bigint }[]
      >(Prisma.sql`
        SELECT EXTRACT(DOW FROM o.placed_at AT TIME ZONE m.timezone)::int AS weekday,
               EXTRACT(HOUR FROM o.placed_at AT TIME ZONE m.timezone)::int AS hour,
               COUNT(*) AS orders
        ${placed}
         GROUP BY 1, 2
         ORDER BY 1, 2`);
      const slots = await tx.$queryRaw<
        {
          id: string;
          branch_id: string;
          weekday: number;
          start_time: string;
          end_time: string;
          capacity: number;
          days: bigint;
          booked: bigint | null;
        }[]
      >(Prisma.sql`
        SELECT s.id, s.branch_id, s.weekday, to_char(s.start_time, 'HH24:MI') AS start_time,
               to_char(s.end_time, 'HH24:MI') AS end_time, s.capacity,
               (SELECT COUNT(*) FROM generate_series(${filter.from}::date, ${filter.to}::date, interval '1 day') g(d)
                 WHERE EXTRACT(DOW FROM g.d) = s.weekday) AS days,
               (SELECT SUM(sd.booked) FROM slot_day sd
                 WHERE sd.slot_id = s.id AND sd.brand_id = s.brand_id
                   AND sd.delivery_date BETWEEN ${filter.from}::date AND ${filter.to}::date) AS booked
          FROM delivery_slot s
         WHERE ${this.access.where(scope, 's')} AND s.status = 'ACTIVE'
         ORDER BY s.branch_id, s.weekday, s.start_time`);

      const byStatus = new Map<string, { status: string; orders: number }>();
      const byBranch = new Map<
        string,
        {
          branchId: string | null;
          orders: number;
          cancelled: number;
          statuses: Record<string, number>;
        }
      >();
      const byPeriod = new Map<string, { bucket: string; orders: number; cancelled: number }>();
      let total = 0;
      for (const s of statuses) {
        const n = num(s.orders);
        total += n;
        const isCancelled = s.status === 'CANCELLED' ? n : 0;
        accumulate(
          byStatus,
          s.status,
          () => ({ status: s.status, orders: 0 }),
          (r) => {
            r.orders += n;
          },
        );
        accumulate(
          byBranch,
          s.branch_id ?? '',
          () => {
            const counts: Record<string, number> = {};
            return { branchId: s.branch_id, orders: 0, cancelled: 0, statuses: counts };
          },
          (r) => {
            r.orders += n;
            r.cancelled += isCancelled;
            r.statuses[s.status] = (r.statuses[s.status] ?? 0) + n;
          },
        );
        const bucket = bucketOf(s.day, filter.groupBy);
        accumulate(
          byPeriod,
          bucket,
          () => ({ bucket, orders: 0, cancelled: 0 }),
          (r) => {
            r.orders += n;
            r.cancelled += isCancelled;
          },
        );
      }
      return {
        report: 'orders' as const,
        period: { from: filter.from, to: filter.to, groupBy: filter.groupBy },
        totals: { orders: total, cancelled: byStatus.get('CANCELLED')?.orders ?? 0 },
        byStatus: [...byStatus.values()].sort((a, b) => b.orders - a.orders),
        byBranch: [...byBranch.values()].sort((a, b) => b.orders - a.orders),
        rows: [...byPeriod.values()].sort((a, b) => a.bucket.localeCompare(b.bucket)),
        cancelReasons: topReasons(
          cancelled.map((c) => ({ reason: c.reason, count: num(c.orders) })),
        ),
        busyTimes: busy.map((b) => ({ weekday: b.weekday, hour: b.hour, orders: num(b.orders) })),
        slots: slots.map((s) => ({
          slotId: s.id,
          branchId: s.branch_id,
          weekday: s.weekday,
          start: s.start_time,
          end: s.end_time,
          capacity: num(s.capacity) * num(s.days),
          booked: num(s.booked),
        })),
      };
    });
  }

  /**
   * Production tasks created in the period: how long they waited before work started, how long
   * preparation took, and how many were ready after they were due or are still open past due.
   */
  production(actor: AdminActor, brandId: string, filter: ReportFilter) {
    return this.access.open(actor, brandId, 'production', filter, async (tx, scope) => {
      const w = instantWindow(filter);
      const rows = await tx.$queryRaw<
        {
          day: string;
          branch_id: string;
          tasks: bigint;
          ready: bigint;
          cancelled: bigint;
          open: bigint;
          overdue: bigint;
          ready_late: bigint;
          wait_seconds: bigint | null;
          started: bigint;
          prep_seconds: bigint | null;
          prepared: bigint;
        }[]
      >(Prisma.sql`
        SELECT (t.created_at AT TIME ZONE m.timezone)::date::text AS day, t.branch_id,
               COUNT(*) AS tasks,
               COUNT(*) FILTER (WHERE t.status = 'READY') AS ready,
               COUNT(*) FILTER (WHERE t.status = 'CANCELLED') AS cancelled,
               COUNT(*) FILTER (WHERE t.status NOT IN ('READY', 'CANCELLED')) AS open,
               COUNT(*) FILTER (WHERE t.status NOT IN ('READY', 'CANCELLED') AND t.due_at < now()) AS overdue,
               COUNT(*) FILTER (WHERE t.status = 'READY' AND t.ready_at > t.due_at) AS ready_late,
               ROUND(SUM(EXTRACT(EPOCH FROM (t.started_at - t.created_at)))
                     FILTER (WHERE t.started_at IS NOT NULL))::bigint AS wait_seconds,
               COUNT(*) FILTER (WHERE t.started_at IS NOT NULL) AS started,
               ROUND(SUM(EXTRACT(EPOCH FROM (t.ready_at - t.started_at)))
                     FILTER (WHERE t.ready_at IS NOT NULL AND t.started_at IS NOT NULL))::bigint AS prep_seconds,
               COUNT(*) FILTER (WHERE t.ready_at IS NOT NULL AND t.started_at IS NOT NULL) AS prepared
          FROM production_task t
          JOIN customer_order o ON o.id = t.order_id AND o.brand_id = t.brand_id
          JOIN market m ON m.id = o.market_id
         WHERE ${this.access.where(scope, 'o')}
           AND t.created_at >= ${w.start} AND t.created_at < ${w.end}
           AND (t.created_at AT TIME ZONE m.timezone)::date BETWEEN ${filter.from}::date AND ${filter.to}::date
         GROUP BY 1, 2`);
      const figures = () => ({
        tasks: 0,
        ready: 0,
        cancelled: 0,
        open: 0,
        overdue: 0,
        readyLate: 0,
        waitSeconds: 0,
        started: 0,
        prepSeconds: 0,
        prepared: 0,
      });
      type ProductionFigures = ReturnType<typeof figures>;
      const add = (f: ProductionFigures, r: (typeof rows)[number]) => {
        f.tasks += num(r.tasks);
        f.ready += num(r.ready);
        f.cancelled += num(r.cancelled);
        f.open += num(r.open);
        f.overdue += num(r.overdue);
        f.readyLate += num(r.ready_late);
        f.waitSeconds += num(r.wait_seconds);
        f.started += num(r.started);
        f.prepSeconds += num(r.prep_seconds);
        f.prepared += num(r.prepared);
      };
      const finish = <T extends ProductionFigures>(f: T) => {
        const { waitSeconds, started, prepSeconds, prepared, ...rest } = f;
        return {
          ...rest,
          averageMinutesWaiting: average(waitSeconds / 60, started),
          averageMinutesPreparing: average(prepSeconds / 60, prepared),
        };
      };
      const byBranch = new Map<string, ProductionFigures & { branchId: string }>();
      const byPeriod = new Map<string, ProductionFigures & { bucket: string }>();
      const totals = figures();
      for (const r of rows) {
        accumulate(
          byBranch,
          r.branch_id,
          () => ({ branchId: r.branch_id, ...figures() }),
          (f) => add(f, r),
        );
        const bucket = bucketOf(r.day, filter.groupBy);
        accumulate(
          byPeriod,
          bucket,
          () => ({ bucket, ...figures() }),
          (f) => add(f, r),
        );
        add(totals, r);
      }
      return {
        report: 'production' as const,
        period: { from: filter.from, to: filter.to, groupBy: filter.groupBy },
        totals: finish(totals),
        byBranch: [...byBranch.values()].sort((a, b) => b.tasks - a.tasks).map(finish),
        rows: [...byPeriod.values()].sort((a, b) => a.bucket.localeCompare(b.bucket)).map(finish),
      };
    });
  }

  // ------------------------------------------------------------------ queries

  /** Finished trips of orders due in the period, grouped by branch, area, rider and outcome. */
  private async trips(tx: Tx, scope: ReportScope, filter: ReportFilter): Promise<TripGroup[]> {
    const rows = await tx.$queryRaw<
      {
        branch_id: string;
        area_id: string | null;
        area_code: string | null;
        rider: string;
        status: 'DELIVERED' | 'FAILED';
        on_time: boolean | null;
        failure_reason: string | null;
        trips: bigint;
        seconds_out: bigint | null;
        timed: bigint;
      }[]
    >(Prisma.sql`
      SELECT a.branch_id, o.delivery_area_id AS area_id, da.code AS area_code,
             a.rider_staff_id AS rider, a.status::text AS status,
             CASE WHEN a.status = 'DELIVERED' THEN
               (a.finished_at AT TIME ZONE m.timezone) <= (o.delivery_date + COALESCE(o.slot_end, time '23:59:59'))
             END AS on_time,
             CASE WHEN a.status = 'FAILED' THEN a.failure_reason END AS failure_reason,
             COUNT(*) AS trips,
             ROUND(SUM(EXTRACT(EPOCH FROM (a.finished_at - a.out_for_delivery_at)))
                   FILTER (WHERE a.status = 'DELIVERED' AND a.out_for_delivery_at IS NOT NULL))::bigint AS seconds_out,
             COUNT(*) FILTER (WHERE a.status = 'DELIVERED' AND a.out_for_delivery_at IS NOT NULL) AS timed
        FROM delivery_assignment a
        JOIN customer_order o ON o.id = a.order_id AND o.brand_id = a.brand_id
        JOIN market m ON m.id = o.market_id
        LEFT JOIN delivery_area da ON da.id = o.delivery_area_id
       WHERE ${this.access.where(scope, 'o')}
         AND a.status IN ('DELIVERED', 'FAILED') AND a.finished_at IS NOT NULL
         AND o.delivery_date BETWEEN ${filter.from}::date AND ${filter.to}::date
       GROUP BY 1, 2, 3, 4, 5, 6, 7`);
    return rows.map((r) => ({
      branchId: r.branch_id,
      areaId: r.area_id,
      areaCode: r.area_code,
      riderStaffId: r.rider,
      status: r.status,
      onTime: r.on_time,
      failureReason: r.failure_reason,
      trips: num(r.trips),
      secondsOut: num(r.seconds_out),
      timed: num(r.timed),
    }));
  }
}
