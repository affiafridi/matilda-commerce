import { Injectable } from '@nestjs/common';
import type { FinanceCorrection, LedgerQuery } from '@matilda/validation';
import type { Prisma } from '../../generated/prisma/client';
import { ApiException } from '../../common/errors/api-exception';
import { type AdminActor, notFound } from '../admin/admin-common';
import type { Tx } from '../admin/brand-access';
import { can } from '../iam/authorization/scope';
import { orderVisibility } from '../orders/order-scope';
import { FinanceAccess } from './finance-common';
import { moneyMethodFor, sourceKeys } from './ledger';

const day = (d: string) => new Date(`${d}T00:00:00Z`);

/**
 * The money record (Phase 9 step 9.3, D9-01): one append-only row per payment received, refund
 * completed, cash difference or correction. Payments and refunds write their row in the same
 * transaction that moves the money (`recordReceipt`, `recordRefund`), so the record can never
 * disagree with them; a repeated call finds the row by its source key and adds nothing.
 */
@Injectable()
export class LedgerService {
  constructor(private readonly access: FinanceAccess) {}

  // ------------------------------------------------------------------ writes inside other flows

  /** Money received on a successful payment attempt. Call inside the transaction that succeeded it. */
  async recordReceipt(
    tx: Tx,
    brandId: string,
    attemptId: string,
    staffId: string | null = null,
    links: { cashHandoverId?: string | null } = {},
  ): Promise<void> {
    const attempt = await tx.paymentAttempt.findFirstOrThrow({
      where: { id: attemptId, brandId, status: 'SUCCEEDED' },
      include: { payment: { include: { order: true } } },
    });
    if (attempt.amountMinor <= 0) return;
    const { payment } = attempt;
    const recorded = (attempt.requestSummary as { method?: unknown } | null)?.method;
    await tx.financeEntry.createMany({
      data: [
        {
          brandId,
          marketId: payment.order.marketId,
          branchId: payment.order.branchId,
          currencyCode: attempt.currencyCode,
          kind: 'RECEIPT',
          method: moneyMethodFor(payment.provider, recorded),
          amountMinor: attempt.amountMinor,
          occurredAt: attempt.verifiedAt ?? new Date(),
          orderId: payment.orderId,
          paymentId: payment.id,
          paymentAttemptId: attempt.id,
          cashHandoverId: links.cashHandoverId ?? null,
          sourceKey: sourceKeys.attempt(attempt.id),
          recordedByStaffId: staffId,
        },
      ],
      skipDuplicates: true,
    });
  }

  /** Money returned on a completed refund. Call inside the transaction that completed it. */
  async recordRefund(
    tx: Tx,
    brandId: string,
    refundId: string,
    staffId: string | null = null,
  ): Promise<void> {
    const refund = await tx.refund.findFirstOrThrow({
      where: { id: refundId, brandId, status: 'COMPLETED' },
      include: { payment: true, order: true },
    });
    if (refund.amountMinor <= 0) return;
    await tx.financeEntry.createMany({
      data: [
        {
          brandId,
          marketId: refund.order.marketId,
          branchId: refund.order.branchId,
          currencyCode: refund.currencyCode,
          kind: 'REFUND',
          method: moneyMethodFor(refund.payment.provider, refund.order.paymentMethod),
          amountMinor: -refund.amountMinor,
          occurredAt: refund.completedAt ?? new Date(),
          orderId: refund.orderId,
          paymentId: refund.paymentId,
          refundId: refund.id,
          sourceKey: sourceKeys.refund(refund.id),
          recordedByStaffId: staffId,
        },
      ],
      skipDuplicates: true,
    });
  }

  // ------------------------------------------------------------------ staff API

  /** Rows of the record for the actor's markets and branches, newest first, with totals by method. */
  list(actor: AdminActor, brandId: string, query: LedgerQuery) {
    return this.access.runReaching(actor, brandId, ['finance.view'], async (tx) => {
      const where: Prisma.FinanceEntryWhereInput = {
        AND: [orderVisibility(actor, brandId, 'finance.view') as Prisma.FinanceEntryWhereInput],
        brandId,
        businessDay: { gte: day(query.from), lte: day(query.to) },
        ...(query.branchId ? { branchId: query.branchId } : {}),
        ...(query.method ? { method: query.method } : {}),
        ...(query.kind ? { kind: query.kind } : {}),
        ...(query.orderId ? { orderId: query.orderId } : {}),
      };
      const [rows, total, totals] = await Promise.all([
        tx.financeEntry.findMany({
          where,
          orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
          skip: (query.page - 1) * query.limit,
          take: query.limit,
          include: { order: { select: { number: true } } },
        }),
        tx.financeEntry.count({ where }),
        tx.financeEntry.groupBy({
          by: ['currencyCode', 'method', 'kind'],
          where,
          _sum: { amountMinor: true },
          _count: { _all: true },
        }),
      ]);
      return {
        data: rows.map((r) => ({
          id: r.id,
          kind: r.kind,
          method: r.method,
          amountMinor: r.amountMinor,
          currencyCode: r.currencyCode,
          occurredAt: r.occurredAt.toISOString(),
          businessDay: r.businessDay.toISOString().slice(0, 10),
          marketId: r.marketId,
          branchId: r.branchId,
          orderId: r.orderId,
          orderNumber: r.order?.number ?? null,
          paymentId: r.paymentId,
          refundId: r.refundId,
          cashHandoverId: r.cashHandoverId,
          dayCloseId: r.dayCloseId,
          reason: r.reason,
          recordedByStaffId: r.recordedByStaffId,
        })),
        totals: totals.map((t) => ({
          currencyCode: t.currencyCode,
          method: t.method,
          kind: t.kind,
          amountMinor: t._sum.amountMinor ?? 0,
          count: t._count._all,
        })),
        page: query.page,
        limit: query.limit,
        total,
      };
    });
  }

  /**
   * Orders whose record differs from their payment (paid less refunded). Empty when everything
   * matches; anything listed needs a look by finance. Whole-brand view only.
   */
  mismatches(actor: AdminActor, brandId: string) {
    return this.access.run(actor, brandId, 'finance.view', async (tx) => {
      const rows = await tx.$queryRaw<
        { order_id: string; number: string; ledger_minor: bigint; payment_minor: bigint }[]
      >`SELECT m.order_id, o.number, m.ledger_minor, m.payment_minor
          FROM finance_ledger_mismatches() m
          JOIN customer_order o ON o.id = m.order_id AND o.brand_id = m.brand_id
         WHERE m.brand_id = ${brandId}::uuid
         ORDER BY o.number
         LIMIT 500`;
      return {
        data: rows.map((r) => ({
          orderId: r.order_id,
          orderNumber: r.number,
          recordedMinor: Number(r.ledger_minor),
          paymentMinor: Number(r.payment_minor),
        })),
      };
    });
  }

  /**
   * A correction: a signed amount on a past day with a reason, never an edit of an earlier row
   * (D9-06). Needs `finance.reconcile` over the branch; the same idempotency key records once.
   */
  async correct(actor: AdminActor, brandId: string, input: FinanceCorrection) {
    const sourceKey = sourceKeys.correction(input.idempotencyKey);
    return this.access.runReaching(actor, brandId, ['finance.reconcile'], async (tx) => {
      const place = await this.placeOf(tx, brandId, input);
      if (!can(actor.grants, 'finance.reconcile', { brandId, ...place.scope })) {
        throw new ApiException(
          403,
          'FORBIDDEN',
          'You do not have permission to perform this action',
        );
      }
      // Two clicks with the same key wait for each other; the second replays the first.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`finance:${brandId}:${sourceKey}`}))`;
      const earlier = await tx.financeEntry.findUnique({
        where: { brandId_sourceKey: { brandId, sourceKey } },
      });
      if (earlier) {
        const same =
          earlier.amountMinor === input.amountMinor &&
          earlier.branchId === input.branchId &&
          earlier.method === input.method &&
          (earlier.orderId ?? null) === (input.orderId ?? null);
        if (!same) throw new ApiException(409, 'IDEMPOTENCY_CONFLICT', 'This key was already used');
        return { replayed: true, id: earlier.id };
      }
      const row = await tx.financeEntry.create({
        data: {
          brandId,
          marketId: place.marketId,
          branchId: input.branchId,
          currencyCode: place.currencyCode,
          kind: 'CORRECTION',
          method: input.method,
          amountMinor: input.amountMinor,
          occurredAt: new Date(),
          businessDay: day(input.day),
          orderId: input.orderId ?? null,
          sourceKey,
          reason: input.reason,
          recordedByStaffId: actor.staffId,
        },
      });
      await this.access.recordFor(tx, actor, {
        brandId,
        marketId: place.marketId,
        branchId: input.branchId,
        action: 'finance.correction',
        targetType: 'finance_entry',
        targetId: row.id,
        after: {
          day: input.day,
          method: input.method,
          amountMinor: input.amountMinor,
          orderId: input.orderId ?? null,
          reason: input.reason,
        },
      });
      return { replayed: false, id: row.id };
    });
  }

  /** The market and currency of a correction: from its order, else the one market the branch serves. */
  private async placeOf(tx: Tx, brandId: string, input: FinanceCorrection) {
    if (input.orderId) {
      const order = await tx.customerOrder.findFirst({
        where: { id: input.orderId, brandId },
        select: { marketId: true, branchId: true, currencyCode: true },
      });
      if (!order) throw notFound('Order');
      if (order.branchId && order.branchId !== input.branchId) {
        throw new ApiException(422, 'VALIDATION_FAILED', 'The order belongs to another branch', [
          { path: 'branchId', message: 'Choose the branch of the order' },
        ]);
      }
      if (!order.branchId) {
        // No branch on the order yet: the correction still goes to a branch of its market.
        const serves = await tx.branchMarket.findFirst({
          where: { branchId: input.branchId, marketId: order.marketId },
          select: { branchId: true },
        });
        if (!serves) {
          throw new ApiException(
            422,
            'VALIDATION_FAILED',
            "This branch does not serve the order's market",
            [{ path: 'branchId', message: "Choose a branch of the order's market" }],
          );
        }
      }
      return {
        marketId: order.marketId,
        currencyCode: order.currencyCode,
        scope: { marketId: order.marketId, branchId: input.branchId },
      };
    }
    const served = await tx.branchMarket.findMany({
      where: { branchId: input.branchId, market: { brandId } },
      select: {
        market: {
          select: {
            id: true,
            currencies: { where: { isDefault: true }, select: { currencyCode: true } },
          },
        },
      },
    });
    if (served.length === 0) throw notFound('Branch');
    if (served.length > 1) {
      throw new ApiException(422, 'VALIDATION_FAILED', 'This branch serves more than one market', [
        { path: 'orderId', message: 'Choose the order the correction is for' },
      ]);
    }
    const market = served[0]!.market;
    const currencyCode = market.currencies[0]?.currencyCode;
    if (!currencyCode) throw notFound('Market currency');
    return {
      marketId: market.id,
      currencyCode,
      scope: { marketId: market.id, branchId: input.branchId },
    };
  }
}
