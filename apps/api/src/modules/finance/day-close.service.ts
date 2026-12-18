import { Injectable } from '@nestjs/common';
import {
  type DayCloseInput,
  type DayCloseListQuery,
  type DayClosePreviewQuery,
  type DayReopenInput,
  type DayTotals,
  businessDay,
} from '@matilda/validation';
import { ApiException } from '../../common/errors/api-exception';
import { type AdminActor, notFound } from '../admin/admin-common';
import type { Tx } from '../admin/brand-access';
import { rebuildBrandDays } from '../reports/daily-summary';
import { FinanceAccess } from './finance-common';

const day = (d: string) => new Date(`${d}T00:00:00Z`);
const conflict = (message: string) => new ApiException(409, 'DAY_CLOSE_CONFLICT', message);
const READ = ['finance.cash', 'finance.view', 'finance.reconcile'];

/**
 * Branch day close (Phase 9 step 9.5, D9-06). After a market-local day has ended, a branch person
 * with `finance.cash` closes it: the totals per method come from the money record, the cash they
 * count is compared with the cash the record expects, and a difference (with a note) becomes one
 * `CASH_DIFFERENCE` entry on that day. Someone with `finance.reconcile` can reopen a closed day
 * with a reason; that adds an entry cancelling the difference, and closing again writes a new one,
 * so the record is never edited. Corrections after closing go through the ledger (step 9.3).
 */
@Injectable()
export class DayCloseService {
  constructor(private readonly access: FinanceAccess) {}

  /** Everything needed to close one branch day, without changing anything. */
  preview(actor: AdminActor, brandId: string, query: DayClosePreviewQuery) {
    return this.access.runReaching(actor, brandId, READ, async (tx) => {
      const place = await this.placeFor(tx, actor, brandId, query.branchId, READ);
      return this.state(tx, brandId, query.branchId, query.day, place);
    });
  }

  /** Closed and reopened days of the branches the actor reaches, newest first. */
  list(actor: AdminActor, brandId: string, query: DayCloseListQuery) {
    return this.access.runReaching(actor, brandId, READ, async (tx) => {
      const branches = await this.access.visibleBranches(tx, actor, brandId, READ);
      const where = {
        brandId,
        businessDay: { gte: day(query.from), lte: day(query.to) },
        ...(branches === null ? {} : { branchId: { in: branches } }),
        ...(query.branchId ? { branchId: query.branchId } : {}),
        ...(query.status ? { status: query.status } : {}),
      };
      const [rows, total] = await Promise.all([
        tx.branchDayClose.findMany({
          where,
          orderBy: [{ businessDay: 'desc' }, { branchId: 'asc' }],
          skip: (query.page - 1) * query.limit,
          take: query.limit,
        }),
        tx.branchDayClose.count({ where }),
      ]);
      return { data: rows.map((r) => this.view(r)), page: query.page, limit: query.limit, total };
    });
  }

  /** Closes a branch day, or closes it again after it was reopened. */
  close(actor: AdminActor, brandId: string, input: DayCloseInput) {
    return this.access.runReaching(actor, brandId, ['finance.cash'], async (tx) => {
      const place = await this.placeFor(tx, actor, brandId, input.branchId, ['finance.cash']);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`day:${brandId}:${input.branchId}:${input.day}`}))`;
      const now = await this.state(tx, brandId, input.branchId, input.day, place);
      if (!now.dayEnded) throw conflict('A day can be closed only after it has ended.');
      if (now.close?.status === 'CLOSED') throw conflict('This day is already closed.');
      if (now.waitingHandovers > 0) {
        throw conflict(
          `${now.waitingHandovers} cash count${now.waitingHandovers === 1 ? '' : 's'} of this branch still wait${now.waitingHandovers === 1 ? 's' : ''} for approval. Decide ${now.waitingHandovers === 1 ? 'it' : 'them'} first.`,
        );
      }
      const differenceMinor = input.countedCashMinor - now.expectedCashMinor;
      const note = input.note?.trim() || null;
      if (differenceMinor !== 0 && (!note || note.length < 3)) {
        throw new ApiException(422, 'VALIDATION_FAILED', 'Say why the counted cash is different', [
          { path: 'note', message: 'A note is needed when the cash does not match' },
        ]);
      }
      const data = {
        status: 'CLOSED' as const,
        totals: now.totals as object,
        expectedCashMinor: now.expectedCashMinor,
        countedCashMinor: input.countedCashMinor,
        differenceMinor,
        note,
        closedByStaffId: actor.staffId,
        closedAt: new Date(),
      };
      const row = now.close
        ? await tx.branchDayClose.update({
            where: { id: now.close.id },
            data: { ...data, version: { increment: 1 } },
          })
        : await tx.branchDayClose.create({
            data: {
              ...data,
              brandId,
              marketId: place.marketId,
              branchId: input.branchId,
              businessDay: day(input.day),
              currencyCode: place.currencyCode,
            },
          });
      if (differenceMinor !== 0) {
        await this.difference(
          tx,
          row,
          differenceMinor,
          note ?? '',
          actor.staffId,
          `v${row.version}`,
        );
      }
      // Refresh the day's sales summary too, so reports of a closed day are current (D9-08).
      await rebuildBrandDays(tx, brandId, input.day, input.day);
      await this.access.recordFor(tx, actor, {
        brandId,
        marketId: place.marketId,
        branchId: input.branchId,
        action: now.close ? 'finance.day_reclose' : 'finance.day_close',
        targetType: 'branch_day_close',
        targetId: row.id,
        after: {
          day: input.day,
          version: row.version,
          totals: now.totals,
          expectedCashMinor: now.expectedCashMinor,
          countedCashMinor: input.countedCashMinor,
          differenceMinor,
        },
      });
      return this.view(row);
    });
  }

  /** Reopens a closed day with a reason; its difference is cancelled in the money record. */
  reopen(actor: AdminActor, brandId: string, closeId: string, input: DayReopenInput) {
    return this.access.runReaching(actor, brandId, ['finance.reconcile'], async (tx) => {
      const found = await tx.branchDayClose.findFirst({ where: { id: closeId, brandId } });
      if (!found) throw notFound('Day close');
      const place = await this.access.assertBranch(
        tx,
        actor,
        brandId,
        found.branchId,
        'finance.reconcile',
      );
      const dayText = found.businessDay.toISOString().slice(0, 10);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`day:${brandId}:${found.branchId}:${dayText}`}))`;
      const row = await tx.branchDayClose.findFirstOrThrow({ where: { id: closeId, brandId } });
      if (row.status !== 'CLOSED') throw conflict('Only a closed day can be reopened.');
      const reopened = await tx.branchDayClose.update({
        where: { id: closeId },
        data: {
          status: 'REOPENED',
          reopenedByStaffId: actor.staffId,
          reopenedAt: new Date(),
          reopenReason: input.reason,
        },
      });
      if (row.differenceMinor !== 0) {
        await this.difference(
          tx,
          row,
          -row.differenceMinor,
          `Day reopened: ${input.reason}`,
          actor.staffId,
          `v${row.version}:reopen`,
        );
      }
      await this.access.recordFor(tx, actor, {
        brandId,
        marketId: place.marketId,
        branchId: row.branchId,
        action: 'finance.day_reopen',
        targetType: 'branch_day_close',
        targetId: row.id,
        before: {
          version: row.version,
          totals: row.totals,
          expectedCashMinor: row.expectedCashMinor,
          countedCashMinor: row.countedCashMinor,
          differenceMinor: row.differenceMinor,
        },
        after: { status: 'REOPENED', reason: input.reason },
      });
      return this.view(reopened);
    });
  }

  // ------------------------------------------------------------------ helpers

  private async placeFor(
    tx: Tx,
    actor: AdminActor,
    brandId: string,
    branchId: string,
    permissions: readonly string[],
  ) {
    for (const permission of permissions) {
      try {
        const place = await this.access.assertBranch(tx, actor, brandId, branchId, permission);
        const market = await tx.market.findFirstOrThrow({
          where: { id: place.marketId, brandId },
          select: { timezone: true },
        });
        return { ...place, timeZone: market.timezone };
      } catch (error) {
        if ((error as { code?: string }).code !== 'FORBIDDEN') throw error;
      }
    }
    throw new ApiException(403, 'FORBIDDEN', 'You do not have permission to perform this action');
  }

  /** The day as it stands: totals from the record, expected cash, and what blocks closing. */
  private async state(
    tx: Tx,
    brandId: string,
    branchId: string,
    dayText: string,
    place: { marketId: string; currencyCode: string; timeZone: string },
  ) {
    const rows = await tx.$queryRaw<
      { method: string; in_minor: bigint | null; out_minor: bigint | null; entries: bigint }[]
    >`SELECT method::text AS method,
             SUM(amount_minor) FILTER (WHERE amount_minor > 0) AS in_minor,
             SUM(amount_minor) FILTER (WHERE amount_minor < 0) AS out_minor,
             COUNT(*) AS entries
        FROM finance_entry
       WHERE brand_id = ${brandId}::uuid AND branch_id = ${branchId}::uuid
         AND business_day = ${dayText}::date AND currency_code = ${place.currencyCode}
         AND day_close_id IS NULL
       GROUP BY method
       ORDER BY method`;
    const totals: DayTotals = { methods: {}, entries: 0 };
    for (const r of rows) {
      const inMinor = Number(r.in_minor ?? 0);
      const outMinor = Number(r.out_minor ?? 0);
      totals.methods[r.method] = { inMinor, outMinor, netMinor: inMinor + outMinor };
      totals.entries += Number(r.entries);
    }
    // Cash the branch should hold for the day; never below zero (cash out beyond cash in is shown
    // in the totals and explained by the note).
    const expectedCashMinor = Math.max(0, totals.methods.CASH?.netMinor ?? 0);
    const [waiting] = await tx.$queryRaw<{ n: bigint }[]>`
      SELECT COUNT(*) AS n FROM cash_handover
       WHERE brand_id = ${brandId}::uuid AND branch_id = ${branchId}::uuid
         AND status = 'NEEDS_APPROVAL'
         AND (counted_at AT TIME ZONE ${place.timeZone})::date <= ${dayText}::date`;
    const withRiders = await tx.cashCollection.aggregate({
      where: { brandId, branchId, status: 'WITH_RIDER', currencyCode: place.currencyCode },
      _sum: { collectedMinor: true },
      _count: { _all: true },
    });
    const close = await tx.branchDayClose.findUnique({
      where: {
        brandId_branchId_businessDay_currencyCode: {
          brandId,
          branchId,
          businessDay: day(dayText),
          currencyCode: place.currencyCode,
        },
      },
    });
    return {
      branchId,
      day: dayText,
      marketId: place.marketId,
      currencyCode: place.currencyCode,
      dayEnded: dayText < businessDay(new Date(), place.timeZone),
      totals,
      expectedCashMinor,
      waitingHandovers: Number(waiting?.n ?? 0),
      cashWithRiders: {
        deliveries: withRiders._count._all,
        amountMinor: withRiders._sum.collectedMinor ?? 0,
      },
      close: close ? this.view(close) : null,
    };
  }

  /** A day close's difference (or its cancellation) as a money record entry on that day. */
  private difference(
    tx: Tx,
    row: {
      id: string;
      brandId: string;
      marketId: string;
      branchId: string;
      currencyCode: string;
      businessDay: Date;
    },
    amountMinor: number,
    reason: string,
    staffId: string,
    suffix: string,
  ) {
    return tx.financeEntry.create({
      data: {
        brandId: row.brandId,
        marketId: row.marketId,
        branchId: row.branchId,
        currencyCode: row.currencyCode,
        kind: 'CASH_DIFFERENCE',
        method: 'CASH',
        amountMinor,
        occurredAt: new Date(),
        businessDay: row.businessDay,
        dayCloseId: row.id,
        sourceKey: `day-close:${row.id}:${suffix}`,
        reason,
        recordedByStaffId: staffId,
      },
    });
  }

  private view(r: {
    id: string;
    branchId: string;
    marketId: string;
    businessDay: Date;
    currencyCode: string;
    status: string;
    totals: unknown;
    expectedCashMinor: number;
    countedCashMinor: number;
    differenceMinor: number;
    note: string | null;
    closedByStaffId: string;
    closedAt: Date;
    reopenedByStaffId: string | null;
    reopenedAt: Date | null;
    reopenReason: string | null;
    version: number;
  }) {
    return {
      id: r.id,
      branchId: r.branchId,
      marketId: r.marketId,
      day: r.businessDay.toISOString().slice(0, 10),
      currencyCode: r.currencyCode,
      status: r.status,
      totals: r.totals as DayTotals,
      expectedCashMinor: r.expectedCashMinor,
      countedCashMinor: r.countedCashMinor,
      differenceMinor: r.differenceMinor,
      note: r.note,
      closedByStaffId: r.closedByStaffId,
      closedAt: r.closedAt.toISOString(),
      reopenedByStaffId: r.reopenedByStaffId,
      reopenedAt: r.reopenedAt?.toISOString() ?? null,
      reopenReason: r.reopenReason,
      version: r.version,
    };
  }
}
