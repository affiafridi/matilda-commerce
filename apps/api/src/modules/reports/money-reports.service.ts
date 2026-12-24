import { Injectable } from '@nestjs/common';
import type { ReportFilter } from '@matilda/validation';
import { Prisma } from '../../generated/prisma/client';
import type { AdminActor } from '../admin/admin-common';
import type { Tx } from '../admin/brand-access';
import { salesDayRows } from './daily-summary';
import { type Period, bucketOf, comparisonPeriod, instantWindow } from './report-period';
import { LIST_LIMIT, accumulate, average, num } from './report-shape';
import { type ReportScope, ReportsAccess } from './reports-common';

// ------------------------------------------------------------------ sales summary

const salesFigures = () => ({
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
type SalesFigures = ReturnType<typeof salesFigures>;

/**
 * The money reports of Phase 9 step 9.6 (docs/PHASE-9-PLAN.md section 5, money 1 to 6), all behind
 * `finance.view` and the person's market and branch reach. Sales come from the frozen order totals
 * on the day the order was confirmed; money comes from the money record on its business day
 * (D9-01, D9-02); tax from invoices and credit notes (D9-11). Currencies are never added together:
 * every figure is per currency (D9-04).
 */
@Injectable()
export class MoneyReportsService {
  constructor(private readonly access: ReportsAccess) {}

  /** Orders, gross sales, discounts, delivery fees, tax, net sales and refunds per day, week or month. */
  salesSummary(actor: AdminActor, brandId: string, filter: ReportFilter) {
    return this.access.open(actor, brandId, 'sales-summary', filter, async (tx, scope) => {
      const days = await this.salesDays(tx, scope, filter);
      const buckets = new Map<string, SalesFigures & { bucket: string; currencyCode: string }>();
      for (const d of days) {
        const bucket = bucketOf(d.day, filter.groupBy);
        accumulate(
          buckets,
          `${bucket}|${d.currencyCode}`,
          () => ({ bucket, currencyCode: d.currencyCode, ...salesFigures() }),
          (row) => addSales(row, d),
        );
      }
      const compared = comparisonPeriod(filter);
      return {
        report: 'sales-summary' as const,
        period: { from: filter.from, to: filter.to, groupBy: filter.groupBy },
        rows: [...buckets.values()].map(finishSales).sort(byBucket),
        totals: salesTotals(days),
        comparison: compared
          ? { ...compared, totals: salesTotals(await this.salesDays(tx, scope, compared)) }
          : null,
      };
    });
  }

  /** Money in and out of the money record by method, branch and period. */
  moneyReceived(actor: AdminActor, brandId: string, filter: ReportFilter) {
    return this.access.open(actor, brandId, 'money-received', filter, async (tx, scope) => {
      const rows = await this.moneyRows(tx, scope, filter);
      const figures = () => ({
        receivedMinor: 0,
        refundedMinor: 0,
        adjustmentsMinor: 0,
        netMinor: 0,
        entries: 0,
      });
      const byMethod = new Map<
        string,
        ReturnType<typeof figures> & { currencyCode: string; method: string }
      >();
      const byBranch = new Map<
        string,
        ReturnType<typeof figures> & { currencyCode: string; branchId: string | null }
      >();
      const byPeriod = new Map<
        string,
        ReturnType<typeof figures> & { bucket: string; currencyCode: string }
      >();
      for (const r of rows) {
        const add = (f: ReturnType<typeof figures>) => addMoney(f, r);
        accumulate(
          byMethod,
          `${r.currencyCode}|${r.method}`,
          () => ({ currencyCode: r.currencyCode, method: r.method, ...figures() }),
          add,
        );
        accumulate(
          byBranch,
          `${r.currencyCode}|${r.branchId ?? ''}`,
          () => ({ currencyCode: r.currencyCode, branchId: r.branchId, ...figures() }),
          add,
        );
        const bucket = bucketOf(r.day, filter.groupBy);
        accumulate(
          byPeriod,
          `${bucket}|${r.currencyCode}`,
          () => ({ bucket, currencyCode: r.currencyCode, ...figures() }),
          add,
        );
      }
      const compared = comparisonPeriod(filter);
      return {
        report: 'money-received' as const,
        period: { from: filter.from, to: filter.to, groupBy: filter.groupBy },
        byMethod: [...byMethod.values()].sort(
          (a, b) =>
            a.currencyCode.localeCompare(b.currencyCode) || a.method.localeCompare(b.method),
        ),
        byBranch: [...byBranch.values()].sort(
          (a, b) => a.currencyCode.localeCompare(b.currencyCode) || b.netMinor - a.netMinor,
        ),
        rows: [...byPeriod.values()].sort(byBucket),
        totals: moneyTotals(rows),
        comparison: compared
          ? { ...compared, totals: moneyTotals(await this.moneyRows(tx, scope, compared)) }
          : null,
      };
    });
  }

  /**
   * Where money stands now: orders still owing (waiting for payment, cash to collect, part paid) and
   * cash riders hold that has not been counted at a branch. The period picks orders by the day they
   * were placed; cash with riders is everything still held. An order whose cash a rider holds, or
   * whose count waits for approval, is not listed again as cash to collect.
   */
  outstanding(actor: AdminActor, brandId: string, filter: ReportFilter) {
    return this.access.open(actor, brandId, 'outstanding', filter, async (tx, scope) => {
      const w = instantWindow(filter);
      const orders = await tx.$queryRaw<
        {
          id: string;
          number: string;
          status: string;
          payment_status: string;
          provider: string;
          currency: string;
          amount: number;
          paid: number;
          branch_id: string | null;
          delivery_date: string | null;
          placed_at: Date;
        }[]
      >(Prisma.sql`
        SELECT o.id, o.number, o.status::text AS status, p.status::text AS payment_status,
               p.provider::text AS provider, o.currency_code AS currency, p.amount_minor AS amount,
               p.paid_minor AS paid, o.branch_id, o.delivery_date::text AS delivery_date, o.placed_at
          FROM customer_order o
          JOIN payment p ON p.order_id = o.id AND p.brand_id = o.brand_id
          JOIN market m ON m.id = o.market_id
         WHERE ${this.access.where(scope, 'o')}
           AND o.status NOT IN ('DRAFT', 'CANCELLED')
           AND p.status IN ('UNPAID', 'PENDING', 'COD_PENDING', 'PARTIALLY_PAID')
           AND p.amount_minor > p.paid_minor
           AND NOT EXISTS (
             SELECT 1 FROM cash_collection c
               LEFT JOIN cash_handover h ON h.id = c.cash_handover_id AND h.brand_id = c.brand_id
              WHERE c.order_id = o.id AND c.brand_id = o.brand_id
                AND (c.status = 'WITH_RIDER' OR h.status = 'NEEDS_APPROVAL'))
           AND o.placed_at >= ${w.start} AND o.placed_at < ${w.end}
           AND (o.placed_at AT TIME ZONE m.timezone)::date BETWEEN ${filter.from}::date AND ${filter.to}::date
         ORDER BY o.placed_at ASC`);
      const groups = new Map<
        string,
        { currencyCode: string; kind: OwingKind; orders: number; owedMinor: number }
      >();
      for (const o of orders) {
        const kind = owingKind(o.payment_status);
        accumulate(
          groups,
          `${o.currency}|${kind}`,
          () => ({ currencyCode: o.currency, kind, orders: 0, owedMinor: 0 }),
          (g) => {
            g.orders += 1;
            g.owedMinor += o.amount - o.paid;
          },
        );
      }
      const riders = await tx.$queryRaw<
        {
          branch_id: string;
          rider: string;
          currency: string;
          deliveries: bigint;
          amount: bigint | null;
          oldest: Date;
        }[]
      >(Prisma.sql`
        SELECT c.branch_id, c.rider_staff_id AS rider, c.currency_code AS currency,
               COUNT(*) AS deliveries, SUM(c.collected_minor) AS amount, MIN(c.collected_at) AS oldest
          FROM cash_collection c
          JOIN customer_order o ON o.id = c.order_id AND o.brand_id = c.brand_id
         WHERE ${this.access.where(scope, 'o')} AND c.status = 'WITH_RIDER'
         GROUP BY c.branch_id, c.rider_staff_id, c.currency_code
         ORDER BY amount DESC NULLS LAST`);
      return {
        report: 'outstanding' as const,
        period: { from: filter.from, to: filter.to },
        summary: [...groups.values()].sort(
          (a, b) =>
            a.currencyCode.localeCompare(b.currencyCode) ||
            OWING_KINDS.indexOf(a.kind) - OWING_KINDS.indexOf(b.kind),
        ),
        orders: orders.slice(0, this.access.listLimit(LIST_LIMIT)).map((o) => ({
          orderId: o.id,
          number: o.number,
          status: o.status,
          paymentStatus: o.payment_status,
          provider: o.provider,
          kind: owingKind(o.payment_status),
          currencyCode: o.currency,
          owedMinor: o.amount - o.paid,
          branchId: o.branch_id,
          deliveryDate: o.delivery_date,
          placedAt: o.placed_at.toISOString(),
        })),
        ordersTotal: orders.length,
        cashWithRiders: riders.map((r) => ({
          branchId: r.branch_id,
          riderStaffId: r.rider,
          currencyCode: r.currency,
          deliveries: num(r.deliveries),
          amountMinor: num(r.amount),
          oldestAt: r.oldest.toISOString(),
        })),
      };
    });
  }

  /** Refunds asked for in the period: by status, the reasons given, and who decided each one. */
  refunds(actor: AdminActor, brandId: string, filter: ReportFilter) {
    return this.access.open(actor, brandId, 'refunds', filter, async (tx, scope) => {
      const w = instantWindow(filter);
      const rows = await tx.$queryRaw<
        {
          id: string;
          order_id: string;
          number: string;
          branch_id: string | null;
          currency: string;
          amount: number;
          status: string;
          reason: string;
          requested_by: string;
          requested_at: Date;
          approved_by: string | null;
          second_approved_by: string | null;
          decided_at: Date | null;
          rejection_reason: string | null;
          completed_at: Date | null;
          failure_reason: string | null;
        }[]
      >(Prisma.sql`
        SELECT r.id, r.order_id, o.number, o.branch_id, r.currency_code AS currency,
               r.amount_minor AS amount, r.status::text AS status, r.reason,
               r.requested_by_staff_id AS requested_by, r.requested_at,
               r.approved_by_staff_id AS approved_by, r.second_approved_by_staff_id AS second_approved_by,
               r.decided_at, r.rejection_reason, r.completed_at, r.failure_reason
          FROM refund r
          JOIN customer_order o ON o.id = r.order_id AND o.brand_id = r.brand_id
          JOIN market m ON m.id = o.market_id
         WHERE ${this.access.where(scope, 'o')}
           AND r.requested_at >= ${w.start} AND r.requested_at < ${w.end}
           AND (r.requested_at AT TIME ZONE m.timezone)::date BETWEEN ${filter.from}::date AND ${filter.to}::date
         ORDER BY r.requested_at DESC`);
      const byStatus = new Map<
        string,
        { currencyCode: string; status: string; refunds: number; amountMinor: number }
      >();
      const reasons = new Map<string, { reason: string; refunds: number }>();
      for (const r of rows) {
        accumulate(
          byStatus,
          `${r.currency}|${r.status}`,
          () => ({ currencyCode: r.currency, status: r.status, refunds: 0, amountMinor: 0 }),
          (s) => {
            s.refunds += 1;
            s.amountMinor += r.amount;
          },
        );
        const reason = r.reason.trim().replace(/\s+/g, ' ');
        accumulate(
          reasons,
          reason.toLowerCase(),
          () => ({ reason, refunds: 0 }),
          (x) => {
            x.refunds += 1;
          },
        );
      }
      return {
        report: 'refunds' as const,
        period: { from: filter.from, to: filter.to },
        byStatus: [...byStatus.values()].sort(
          (a, b) =>
            a.currencyCode.localeCompare(b.currencyCode) || a.status.localeCompare(b.status),
        ),
        topReasons: [...reasons.values()]
          .sort((a, b) => b.refunds - a.refunds || a.reason.localeCompare(b.reason))
          .slice(0, 10),
        refunds: rows.slice(0, this.access.listLimit(LIST_LIMIT)).map((r) => ({
          refundId: r.id,
          orderId: r.order_id,
          orderNumber: r.number,
          branchId: r.branch_id,
          currencyCode: r.currency,
          amountMinor: r.amount,
          status: r.status,
          reason: r.reason,
          requestedByStaffId: r.requested_by,
          requestedAt: r.requested_at.toISOString(),
          approvedByStaffId: r.approved_by,
          secondApprovedByStaffId: r.second_approved_by,
          decidedAt: r.decided_at?.toISOString() ?? null,
          rejectionReason: r.rejection_reason,
          completedAt: r.completed_at?.toISOString() ?? null,
          failureReason: r.failure_reason,
        })),
        refundsTotal: rows.length,
      };
    });
  }

  /**
   * Tax on invoices less tax on credit notes, by the day each document was issued (D9-11). A credit
   * note records only its amount, so its tax is the invoice's tax in proportion to that amount.
   * Figures stay at zero until a market has a tax rate. A report for the accountant, not a filing.
   */
  tax(actor: AdminActor, brandId: string, filter: ReportFilter) {
    return this.access.open(actor, brandId, 'tax', filter, async (tx, scope) => {
      const w = instantWindow(filter);
      const days = await tx.$queryRaw<
        {
          day: string;
          currency: string;
          kind: string;
          documents: bigint;
          total: bigint | null;
          tax: bigint | null;
        }[]
      >(Prisma.sql`
        WITH doc AS (
          SELECT (d.issued_at AT TIME ZONE m.timezone)::date::text AS day, d.currency_code AS currency,
                 d.kind::text AS kind,
                 COALESCE((d.totals->>'totalMinor')::bigint, 0) AS total,
                 CASE WHEN d.kind = 'INVOICE' THEN COALESCE((d.totals->>'taxMinor')::bigint, 0)
                      ELSE COALESCE((d.totals->>'taxMinor')::bigint,
                             ROUND((d.totals->>'totalMinor')::numeric * (inv.totals->>'taxMinor')::numeric
                                   / NULLIF((inv.totals->>'totalMinor')::numeric, 0))::bigint, 0)
                 END AS tax
            FROM order_document d
            JOIN customer_order o ON o.id = d.order_id AND o.brand_id = d.brand_id
            JOIN market m ON m.id = d.market_id
            LEFT JOIN LATERAL (
              SELECT i.totals FROM order_document i
               WHERE i.order_id = d.order_id AND i.brand_id = d.brand_id AND i.kind = 'INVOICE'
               ORDER BY i.issued_at LIMIT 1) inv ON d.kind = 'CREDIT_NOTE'
           WHERE ${this.access.where(scope, 'o')}
             AND d.kind IN ('INVOICE', 'CREDIT_NOTE')
             AND d.issued_at >= ${w.start} AND d.issued_at < ${w.end}
             AND (d.issued_at AT TIME ZONE m.timezone)::date BETWEEN ${filter.from}::date AND ${filter.to}::date)
        SELECT day, currency, kind, COUNT(*) AS documents, SUM(total) AS total, SUM(tax) AS tax
          FROM doc GROUP BY day, currency, kind`);
      const figures = () => ({
        invoices: 0,
        salesExclTaxMinor: 0,
        taxOnInvoicesMinor: 0,
        creditNotes: 0,
        creditedExclTaxMinor: 0,
        taxOnCreditNotesMinor: 0,
        netTaxMinor: 0,
      });
      type TaxFigures = ReturnType<typeof figures>;
      const add = (f: TaxFigures, d: (typeof days)[number]) => {
        const tax = num(d.tax);
        const excl = num(d.total) - tax;
        if (d.kind === 'INVOICE') {
          f.invoices += num(d.documents);
          f.salesExclTaxMinor += excl;
          f.taxOnInvoicesMinor += tax;
          f.netTaxMinor += tax;
        } else {
          f.creditNotes += num(d.documents);
          f.creditedExclTaxMinor += excl;
          f.taxOnCreditNotesMinor += tax;
          f.netTaxMinor -= tax;
        }
      };
      const rows = new Map<string, TaxFigures & { bucket: string; currencyCode: string }>();
      const totals = new Map<string, TaxFigures & { currencyCode: string }>();
      for (const d of days) {
        const bucket = bucketOf(d.day, filter.groupBy);
        accumulate(
          rows,
          `${bucket}|${d.currency}`,
          () => ({ bucket, currencyCode: d.currency, ...figures() }),
          (f) => add(f, d),
        );
        accumulate(
          totals,
          d.currency,
          () => ({ currencyCode: d.currency, ...figures() }),
          (f) => add(f, d),
        );
      }
      const markets = await tx.$queryRaw<
        { id: string; code: string; tax_rate_bps: number; tax_inclusive: boolean }[]
      >(Prisma.sql`
        SELECT m.id, m.code, m.tax_rate_bps, m.tax_inclusive FROM market m
         WHERE m.brand_id = ${brandId}::uuid ${scope.marketId ? Prisma.sql`AND m.id = ${scope.marketId}::uuid` : Prisma.empty}
         ORDER BY m.code`);
      return {
        report: 'tax' as const,
        period: { from: filter.from, to: filter.to, groupBy: filter.groupBy },
        rows: [...rows.values()].sort(byBucket),
        totals: [...totals.values()].sort((a, b) => a.currencyCode.localeCompare(b.currencyCode)),
        markets: markets.map((m) => ({
          marketId: m.id,
          code: m.code,
          taxRateBps: m.tax_rate_bps,
          taxInclusive: m.tax_inclusive,
        })),
      };
    });
  }

  /**
   * Each branch's cash days: closed days with expected against counted cash and who closed or
   * reopened them, days with cash that are not closed yet, and rider handover differences.
   */
  cashDays(actor: AdminActor, brandId: string, filter: ReportFilter) {
    return this.access.open(actor, brandId, 'cash-days', filter, async (tx, scope) => {
      const closes = await tx.$queryRaw<
        {
          id: string;
          branch_id: string;
          day: string;
          currency: string;
          status: string;
          expected: number;
          counted: number;
          difference: number;
          note: string | null;
          closed_by: string;
          closed_at: Date;
          reopened_by: string | null;
          reopened_at: Date | null;
          reopen_reason: string | null;
          version: number;
        }[]
      >(Prisma.sql`
        SELECT d.id, d.branch_id, d.business_day::text AS day, d.currency_code AS currency,
               d.status::text AS status, d.expected_cash_minor AS expected, d.counted_cash_minor AS counted,
               d.difference_minor AS difference, d.note, d.closed_by_staff_id AS closed_by, d.closed_at,
               d.reopened_by_staff_id AS reopened_by, d.reopened_at, d.reopen_reason, d.version
          FROM branch_day_close d
         WHERE ${this.access.where(scope, 'd')}
           AND d.business_day BETWEEN ${filter.from}::date AND ${filter.to}::date
         ORDER BY d.business_day DESC, d.branch_id`);
      const open = await tx.$queryRaw<
        { branch_id: string; day: string; currency: string; net: bigint | null; entries: bigint }[]
      >(Prisma.sql`
        SELECT e.branch_id, e.business_day::text AS day, e.currency_code AS currency,
               SUM(e.amount_minor) AS net, COUNT(*) AS entries
          FROM finance_entry e
         WHERE ${this.access.where(scope, 'e')}
           AND e.method = 'CASH' AND e.branch_id IS NOT NULL AND e.day_close_id IS NULL
           AND e.business_day BETWEEN ${filter.from}::date AND ${filter.to}::date
           AND NOT EXISTS (
             SELECT 1 FROM branch_day_close d
              WHERE d.brand_id = e.brand_id AND d.branch_id = e.branch_id
                AND d.business_day = e.business_day AND d.currency_code = e.currency_code
                AND d.status = 'CLOSED')
         GROUP BY e.branch_id, e.business_day, e.currency_code
         ORDER BY e.business_day DESC, e.branch_id`);
      const w = instantWindow(filter);
      const handovers = await tx.$queryRaw<
        {
          id: string;
          branch_id: string;
          rider: string;
          currency: string;
          expected: number;
          counted: number;
          difference: number;
          status: string;
          note: string | null;
          counted_by: string;
          counted_at: Date;
          decided_by: string | null;
          decided_at: Date | null;
          decision_note: string | null;
        }[]
      >(Prisma.sql`
        SELECT h.id, h.branch_id, h.rider_staff_id AS rider, h.currency_code AS currency,
               h.expected_minor AS expected, h.counted_minor AS counted, h.difference_minor AS difference,
               h.status::text AS status, h.note, h.counted_by_staff_id AS counted_by, h.counted_at,
               h.decided_by_staff_id AS decided_by, h.decided_at, h.decision_note
          FROM cash_handover h
          JOIN LATERAL (
            SELECT m.timezone FROM branch_market bm JOIN market m ON m.id = bm.market_id
             WHERE bm.branch_id = h.branch_id AND m.brand_id = h.brand_id
             ORDER BY m.code LIMIT 1) tz ON TRUE
         WHERE ${this.access.where(scope, 'h', false)}
           AND h.difference_minor <> 0
           AND h.counted_at >= ${w.start} AND h.counted_at < ${w.end}
           AND (h.counted_at AT TIME ZONE tz.timezone)::date BETWEEN ${filter.from}::date AND ${filter.to}::date
         ORDER BY h.counted_at DESC`);
      const branches = new Map<
        string,
        {
          branchId: string;
          currencyCode: string;
          daysClosed: number;
          daysReopened: number;
          daysNotClosed: number;
          closeDifferenceMinor: number;
          handoverDifferenceMinor: number;
          handoversWaiting: number;
        }
      >();
      const branchRow = (branchId: string, currencyCode: string) => () => ({
        branchId,
        currencyCode,
        daysClosed: 0,
        daysReopened: 0,
        daysNotClosed: 0,
        closeDifferenceMinor: 0,
        handoverDifferenceMinor: 0,
        handoversWaiting: 0,
      });
      for (const c of closes) {
        accumulate(
          branches,
          `${c.branch_id}|${c.currency}`,
          branchRow(c.branch_id, c.currency),
          (b) => {
            if (c.status === 'CLOSED') {
              b.daysClosed += 1;
              b.closeDifferenceMinor += c.difference;
            } else b.daysReopened += 1;
          },
        );
      }
      for (const o of open) {
        accumulate(
          branches,
          `${o.branch_id}|${o.currency}`,
          branchRow(o.branch_id, o.currency),
          (b) => {
            b.daysNotClosed += 1;
          },
        );
      }
      for (const h of handovers) {
        accumulate(
          branches,
          `${h.branch_id}|${h.currency}`,
          branchRow(h.branch_id, h.currency),
          (b) => {
            if (h.status === 'APPROVED') b.handoverDifferenceMinor += h.difference;
            if (h.status === 'NEEDS_APPROVAL') b.handoversWaiting += 1;
          },
        );
      }
      return {
        report: 'cash-days' as const,
        period: { from: filter.from, to: filter.to },
        branches: [...branches.values()].sort(
          (a, b) =>
            a.branchId.localeCompare(b.branchId) || a.currencyCode.localeCompare(b.currencyCode),
        ),
        closedDays: closes.slice(0, this.access.listLimit(LIST_LIMIT)).map((c) => ({
          id: c.id,
          branchId: c.branch_id,
          day: c.day,
          currencyCode: c.currency,
          status: c.status,
          expectedCashMinor: c.expected,
          countedCashMinor: c.counted,
          differenceMinor: c.difference,
          note: c.note,
          closedByStaffId: c.closed_by,
          closedAt: c.closed_at.toISOString(),
          reopenedByStaffId: c.reopened_by,
          reopenedAt: c.reopened_at?.toISOString() ?? null,
          reopenReason: c.reopen_reason,
          version: c.version,
        })),
        daysNotClosed: open.slice(0, this.access.listLimit(LIST_LIMIT)).map((o) => ({
          branchId: o.branch_id,
          day: o.day,
          currencyCode: o.currency,
          cashNetMinor: num(o.net),
          entries: num(o.entries),
        })),
        handoverDifferences: handovers.slice(0, this.access.listLimit(LIST_LIMIT)).map((h) => ({
          id: h.id,
          branchId: h.branch_id,
          riderStaffId: h.rider,
          currencyCode: h.currency,
          expectedMinor: h.expected,
          countedMinor: h.counted,
          differenceMinor: h.difference,
          status: h.status,
          note: h.note,
          countedByStaffId: h.counted_by,
          countedAt: h.counted_at.toISOString(),
          decidedByStaffId: h.decided_by,
          decidedAt: h.decided_at?.toISOString() ?? null,
          decisionNote: h.decision_note,
        })),
      };
    });
  }

  // ------------------------------------------------------------------ queries

  /**
   * Confirmed orders per market-local day and currency (ended days from the daily summary, today
   * live), with refunds from the money record. An order counts on the day it was confirmed; a
   * cancelled one is counted apart, not in sales.
   */
  private async salesDays(tx: Tx, scope: ReportScope, period: Period) {
    const orders = await salesDayRows(
      tx,
      { o: this.access.where(scope, 'o'), ds: this.access.where(scope, 'ds') },
      period,
      instantWindow(period),
    );
    const refunds = await tx.$queryRaw<
      { day: string; currency: string; amount: bigint | null }[]
    >(Prisma.sql`
      SELECT e.business_day::text AS day, e.currency_code AS currency, -SUM(e.amount_minor) AS amount
        FROM finance_entry e
       WHERE ${this.access.where(scope, 'e')} AND e.kind = 'REFUND'
         AND e.business_day BETWEEN ${period.from}::date AND ${period.to}::date
       GROUP BY 1, 2`);
    const days = new Map<string, SalesFigures & { day: string; currencyCode: string }>();
    for (const o of orders) {
      accumulate(
        days,
        `${o.day}|${o.currencyCode}`,
        () => ({ day: o.day, currencyCode: o.currencyCode, ...salesFigures() }),
        (d) => {
          d.orders += o.ordersCount;
          d.grossMinor += o.subtotalMinor;
          d.discountMinor += o.discountMinor;
          d.deliveryFeeMinor += o.deliveryFeeMinor;
          d.taxMinor += o.taxMinor;
          d.totalMinor += o.totalMinor;
          d.cancelledOrders += o.cancelledCount;
          d.cancelledTotalMinor += o.cancelledTotalMinor;
        },
      );
    }
    for (const r of refunds) {
      accumulate(
        days,
        `${r.day}|${r.currency}`,
        () => ({ day: r.day, currencyCode: r.currency, ...salesFigures() }),
        (d) => {
          d.refundsMinor += num(r.amount);
        },
      );
    }
    return [...days.values()];
  }

  /** Money record totals per business day, currency, method, branch and kind. */
  private async moneyRows(tx: Tx, scope: ReportScope, period: Period) {
    const rows = await tx.$queryRaw<
      {
        day: string;
        currency: string;
        method: string;
        branch_id: string | null;
        kind: string;
        amount: bigint | null;
        entries: bigint;
      }[]
    >(Prisma.sql`
      SELECT e.business_day::text AS day, e.currency_code AS currency, e.method::text AS method,
             e.branch_id, e.kind::text AS kind, SUM(e.amount_minor) AS amount, COUNT(*) AS entries
        FROM finance_entry e
       WHERE ${this.access.where(scope, 'e')}
         AND e.business_day BETWEEN ${period.from}::date AND ${period.to}::date
       GROUP BY 1, 2, 3, 4, 5`);
    return rows.map((r) => ({
      day: r.day,
      currencyCode: r.currency,
      method: r.method,
      branchId: r.branch_id,
      kind: r.kind,
      amountMinor: num(r.amount),
      entries: num(r.entries),
    }));
  }
}

// ------------------------------------------------------------------ shaping helpers (exported for tests)

export function addSales(into: SalesFigures, d: SalesFigures): void {
  into.orders += d.orders;
  into.grossMinor += d.grossMinor;
  into.discountMinor += d.discountMinor;
  into.deliveryFeeMinor += d.deliveryFeeMinor;
  into.taxMinor += d.taxMinor;
  into.totalMinor += d.totalMinor;
  into.refundsMinor += d.refundsMinor;
  into.cancelledOrders += d.cancelledOrders;
  into.cancelledTotalMinor += d.cancelledTotalMinor;
}

/** Net sales leave out tax (whether prices included it or not); the average is per order, rounded. */
export function finishSales<T extends SalesFigures>(row: T): T {
  row.netSalesMinor = row.totalMinor - row.taxMinor;
  row.averageOrderMinor = average(row.totalMinor, row.orders);
  return row;
}

export function salesTotals(days: (SalesFigures & { currencyCode: string })[]) {
  const totals = new Map<string, SalesFigures & { currencyCode: string }>();
  for (const d of days) {
    accumulate(
      totals,
      d.currencyCode,
      () => ({ currencyCode: d.currencyCode, ...salesFigures() }),
      (t) => addSales(t, d),
    );
  }
  return [...totals.values()]
    .map(finishSales)
    .sort((a, b) => a.currencyCode.localeCompare(b.currencyCode));
}

interface MoneyRow {
  currencyCode: string;
  kind: string;
  amountMinor: number;
  entries: number;
}

/** Receipts add, refunds take away; cash differences and corrections are shown as adjustments. */
export function addMoney(
  f: {
    receivedMinor: number;
    refundedMinor: number;
    adjustmentsMinor: number;
    netMinor: number;
    entries: number;
  },
  r: MoneyRow,
): void {
  if (r.kind === 'RECEIPT') f.receivedMinor += r.amountMinor;
  else if (r.kind === 'REFUND') f.refundedMinor -= r.amountMinor;
  else f.adjustmentsMinor += r.amountMinor;
  f.netMinor += r.amountMinor;
  f.entries += r.entries;
}

export function moneyTotals(rows: MoneyRow[]) {
  const totals = new Map<
    string,
    {
      currencyCode: string;
      receivedMinor: number;
      refundedMinor: number;
      adjustmentsMinor: number;
      netMinor: number;
      entries: number;
    }
  >();
  for (const r of rows) {
    accumulate(
      totals,
      r.currencyCode,
      () => ({
        currencyCode: r.currencyCode,
        receivedMinor: 0,
        refundedMinor: 0,
        adjustmentsMinor: 0,
        netMinor: 0,
        entries: 0,
      }),
      (t) => addMoney(t, r),
    );
  }
  return [...totals.values()].sort((a, b) => a.currencyCode.localeCompare(b.currencyCode));
}

/** Why an order still owes money: not paid yet, cash on delivery to collect, or part paid. */
export const OWING_KINDS = ['WAITING_FOR_PAYMENT', 'CASH_TO_COLLECT', 'PART_PAID'] as const;
export type OwingKind = (typeof OWING_KINDS)[number];
export const owingKind = (paymentStatus: string): OwingKind =>
  paymentStatus === 'COD_PENDING'
    ? 'CASH_TO_COLLECT'
    : paymentStatus === 'PARTIALLY_PAID'
      ? 'PART_PAID'
      : 'WAITING_FOR_PAYMENT';

const byBucket = (
  a: { bucket: string; currencyCode: string },
  b: { bucket: string; currencyCode: string },
) => a.bucket.localeCompare(b.bucket) || a.currencyCode.localeCompare(b.currencyCode);
