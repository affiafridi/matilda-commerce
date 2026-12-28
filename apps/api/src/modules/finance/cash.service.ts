import { Injectable } from '@nestjs/common';
import {
  type CashHandoverCreate,
  type CashHandoverDecision,
  type CashHandoverStatus,
  handoverStartStatus,
} from '@matilda/validation';
import type { Prisma } from '../../generated/prisma/client';
import { ApiException } from '../../common/errors/api-exception';
import { type AdminActor, notFound } from '../admin/admin-common';
import type { Tx } from '../admin/brand-access';
import { PaymentsService } from '../payments/payments.service';
import { FinanceAccess, inBranches } from './finance-common';

const conflict = (message: string) => new ApiException(409, 'CASH_STATE_CONFLICT', message);

/**
 * Cash on delivery from the door to the branch (Phase 9 step 9.4, D9-05, D9-12). The rider enters
 * what they collected when finishing the trip (order management writes the `cash_collection`).
 * A branch person with `finance.cash` counts a rider's cash: a matching count is final at once and
 * records each order's payment; a difference waits for someone else with `finance.reconcile`, who
 * approves it (the payments are recorded and the difference goes into the money record) or cancels
 * it so the cash can be counted again.
 */
@Injectable()
export class CashService {
  constructor(
    private readonly access: FinanceAccess,
    private readonly payments: PaymentsService,
  ) {}

  // ------------------------------------------------------------------ reads

  /** Cash still with riders, per branch and rider, with the branch's warning limit. */
  withRiders(actor: AdminActor, brandId: string, query: { branchId?: string }) {
    const perms = ['finance.cash', 'finance.view'];
    return this.access.runReaching(actor, brandId, perms, async (tx) => {
      const branches = await this.access.visibleBranches(tx, actor, brandId, perms);
      const rows = await tx.cashCollection.findMany({
        where: {
          brandId,
          status: 'WITH_RIDER',
          ...inBranches(branches, query.branchId),
        },
        orderBy: [{ collectedAt: 'asc' }, { id: 'asc' }],
        include: { order: { select: { number: true, recipientName: true } } },
        take: 2000,
      });
      const settings = await tx.branchFinanceSetting.findMany({
        where: { brandId, branchId: { in: [...new Set(rows.map((r) => r.branchId))] } },
      });
      const limitOf = new Map(settings.map((s) => [s.branchId, s.riderCashLimitMinor]));
      const riders = new Map<
        string,
        {
          branchId: string;
          riderStaffId: string;
          currencyCode: string;
          totalMinor: number;
          limitMinor: number | null;
          collections: unknown[];
        }
      >();
      for (const r of rows) {
        const key = `${r.branchId}:${r.riderStaffId}:${r.currencyCode}`;
        const group = riders.get(key) ?? {
          branchId: r.branchId,
          riderStaffId: r.riderStaffId,
          currencyCode: r.currencyCode,
          totalMinor: 0,
          limitMinor: limitOf.get(r.branchId) ?? null,
          collections: [],
        };
        group.totalMinor += r.collectedMinor;
        group.collections.push({
          id: r.id,
          orderId: r.orderId,
          orderNumber: r.order.number,
          recipientName: r.order.recipientName,
          dueMinor: r.dueMinor,
          collectedMinor: r.collectedMinor,
          reason: r.reason,
          collectedAt: r.collectedAt.toISOString(),
        });
        riders.set(key, group);
      }
      return {
        data: [...riders.values()].map((g) => ({
          ...g,
          overLimit: g.limitMinor != null && g.totalMinor > g.limitMinor,
        })),
      };
    });
  }

  /** Handovers, newest first; those waiting for approval can be listed on their own. */
  listHandovers(
    actor: AdminActor,
    brandId: string,
    query: { status?: CashHandoverStatus; branchId?: string; page: number; limit: number },
  ) {
    const perms = ['finance.cash', 'finance.view', 'finance.reconcile'];
    return this.access.runReaching(actor, brandId, perms, async (tx) => {
      const branches = await this.access.visibleBranches(tx, actor, brandId, perms);
      const where: Prisma.CashHandoverWhereInput = {
        brandId,
        ...inBranches(branches, query.branchId),
        ...(query.status ? { status: query.status } : {}),
      };
      const [rows, total] = await Promise.all([
        tx.cashHandover.findMany({
          where,
          orderBy: [{ countedAt: 'desc' }, { id: 'desc' }],
          skip: (query.page - 1) * query.limit,
          take: query.limit,
          include: { _count: { select: { collections: true } } },
        }),
        tx.cashHandover.count({ where }),
      ]);
      return {
        data: rows.map((h) => ({ ...this.view(h), deliveries: h._count.collections })),
        page: query.page,
        limit: query.limit,
        total,
      };
    });
  }

  /** One handover with the deliveries it covers. */
  getHandover(actor: AdminActor, brandId: string, handoverId: string) {
    const perms = ['finance.cash', 'finance.view', 'finance.reconcile'];
    return this.access.runReaching(actor, brandId, perms, async (tx) => {
      const branches = await this.access.visibleBranches(tx, actor, brandId, perms);
      const h = await tx.cashHandover.findFirst({
        where: { id: handoverId, brandId, ...inBranches(branches) },
        include: {
          collections: {
            orderBy: { collectedAt: 'asc' },
            include: { order: { select: { number: true } } },
          },
        },
      });
      if (!h) throw notFound('Handover');
      return {
        ...this.view(h),
        collections: h.collections.map((c) => ({
          id: c.id,
          orderId: c.orderId,
          orderNumber: c.order.number,
          dueMinor: c.dueMinor,
          collectedMinor: c.collectedMinor,
          reason: c.reason,
          collectedAt: c.collectedAt.toISOString(),
        })),
      };
    });
  }

  // ------------------------------------------------------------------ writes

  /**
   * Counts a rider's cash at the branch. The chosen deliveries must all still be with this rider;
   * the same idempotency key counts once. A matching count records the payments now.
   */
  count(actor: AdminActor, brandId: string, input: CashHandoverCreate) {
    return this.access.runReaching(actor, brandId, ['finance.cash'], async (tx) => {
      const place = await this.access.assertBranch(
        tx,
        actor,
        brandId,
        input.branchId,
        'finance.cash',
      );
      if (input.riderStaffId === actor.staffId) {
        throw new ApiException(
          403,
          'SAME_PERSON',
          "Someone other than the rider counts the rider's cash",
        );
      }
      // Under the lock, so a double click waits for the first count and then replays it.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`cash:${brandId}:${input.branchId}:${input.riderStaffId}`}))`;
      const earlier = await tx.cashHandover.findUnique({
        where: { brandId_idempotencyKey: { brandId, idempotencyKey: input.idempotencyKey } },
      });
      if (earlier) {
        if (
          earlier.branchId !== input.branchId ||
          earlier.riderStaffId !== input.riderStaffId ||
          earlier.countedMinor !== input.countedMinor
        ) {
          throw new ApiException(409, 'IDEMPOTENCY_CONFLICT', 'This key was already used');
        }
        return { replayed: true, ...this.view(earlier) };
      }
      const cash = await tx.cashCollection.findMany({
        where: {
          id: { in: input.collectionIds },
          brandId,
          branchId: input.branchId,
          riderStaffId: input.riderStaffId,
          status: 'WITH_RIDER',
        },
      });
      if (cash.length !== input.collectionIds.length) {
        throw conflict('Some of this cash was already counted or is with another rider. Reload.');
      }
      const currencies = new Set(cash.map((c) => c.currencyCode));
      if (currencies.size !== 1) throw conflict('Count each currency separately.');
      const currencyCode = cash[0]!.currencyCode;
      const expectedMinor = cash.reduce((sum, c) => sum + c.collectedMinor, 0);
      const status = handoverStartStatus(expectedMinor, input.countedMinor);
      const now = new Date();

      const handover = await tx.cashHandover.create({
        data: {
          brandId,
          branchId: input.branchId,
          riderStaffId: input.riderStaffId,
          currencyCode,
          expectedMinor,
          countedMinor: input.countedMinor,
          differenceMinor: input.countedMinor - expectedMinor,
          status,
          note: input.note ?? null,
          idempotencyKey: input.idempotencyKey,
          countedByStaffId: actor.staffId,
          countedAt: now,
        },
      });
      await tx.cashCollection.updateMany({
        where: { id: { in: input.collectionIds }, brandId },
        data: { status: 'HANDED_OVER', cashHandoverId: handover.id },
      });
      if (status === 'COUNTED')
        await this.recordPayments(tx, actor.staffId, brandId, handover.id, place.marketId, now);
      await this.access.recordFor(tx, actor, {
        brandId,
        marketId: place.marketId,
        branchId: input.branchId,
        action: 'cash.handover_count',
        targetType: 'cash_handover',
        targetId: handover.id,
        after: {
          riderStaffId: input.riderStaffId,
          deliveries: input.collectionIds.length,
          expectedMinor,
          countedMinor: input.countedMinor,
          status,
        },
      });
      return { replayed: false, ...this.view(handover) };
    });
  }

  /**
   * Approves a counted difference (the payments are recorded and the difference enters the money
   * record) or cancels the count so the cash goes back to the rider for a recount. Someone other
   * than the person who counted decides; the database holds that rule too.
   */
  decide(actor: AdminActor, brandId: string, handoverId: string, input: CashHandoverDecision) {
    return this.access.runReaching(actor, brandId, ['finance.reconcile'], async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`handover:${handoverId}`}))`;
      const handover = await tx.cashHandover.findFirst({ where: { id: handoverId, brandId } });
      if (!handover) throw notFound('Handover');
      const place = await this.access.assertBranch(
        tx,
        actor,
        brandId,
        handover.branchId,
        'finance.reconcile',
      );
      if (handover.status !== 'NEEDS_APPROVAL') {
        throw conflict('Only a count waiting for approval can be decided.');
      }
      if (handover.countedByStaffId === actor.staffId) {
        throw new ApiException(
          403,
          'SAME_PERSON',
          'Someone other than the person who counted must decide',
        );
      }
      if (handover.riderStaffId === actor.staffId) {
        throw new ApiException(403, 'SAME_PERSON', 'The rider cannot decide on their own cash');
      }
      const now = new Date();
      const status = input.decision === 'APPROVE' ? 'APPROVED' : 'CANCELLED';
      const decided = await tx.cashHandover.update({
        where: { id: handoverId },
        data: { status, decidedByStaffId: actor.staffId, decidedAt: now, decisionNote: input.note },
      });
      if (status === 'APPROVED') {
        await this.recordPayments(tx, actor.staffId, brandId, handoverId, place.marketId, now);
        await tx.financeEntry.create({
          data: {
            brandId,
            marketId: place.marketId,
            branchId: handover.branchId,
            currencyCode: handover.currencyCode,
            kind: 'CASH_DIFFERENCE',
            method: 'CASH',
            amountMinor: handover.differenceMinor,
            occurredAt: now,
            cashHandoverId: handoverId,
            sourceKey: `handover-difference:${handoverId}`,
            reason: input.note,
            recordedByStaffId: actor.staffId,
          },
        });
      } else {
        await tx.cashCollection.updateMany({
          where: { cashHandoverId: handoverId, brandId },
          data: { status: 'WITH_RIDER', cashHandoverId: null },
        });
      }
      await this.access.recordFor(tx, actor, {
        brandId,
        marketId: place.marketId,
        branchId: handover.branchId,
        action: status === 'APPROVED' ? 'cash.handover_approve' : 'cash.handover_cancel',
        targetType: 'cash_handover',
        targetId: handoverId,
        before: { status: handover.status },
        after: { status, differenceMinor: handover.differenceMinor, note: input.note },
      });
      return this.view(decided);
    });
  }

  /** The rider cash limit of a branch (a warning when a rider holds more, D9-12). */
  getSetting(actor: AdminActor, brandId: string, branchId: string) {
    const perms = ['finance.cash', 'finance.view', 'finance.reconcile'];
    return this.access.runReaching(actor, brandId, perms, async (tx) => {
      const found = await Promise.all(
        perms.map((p) =>
          this.access.assertBranch(tx, actor, brandId, branchId, p).catch(() => null),
        ),
      );
      if (!found.some(Boolean)) {
        throw new ApiException(
          403,
          'FORBIDDEN',
          'You do not have permission to perform this action',
        );
      }
      const row = await tx.branchFinanceSetting.findUnique({
        where: { brandId_branchId: { brandId, branchId } },
      });
      return { branchId, riderCashLimitMinor: row?.riderCashLimitMinor ?? null };
    });
  }

  saveSetting(
    actor: AdminActor,
    brandId: string,
    branchId: string,
    input: { riderCashLimitMinor: number | null },
  ) {
    return this.access.runReaching(actor, brandId, ['finance.reconcile'], async (tx) => {
      const place = await this.access.assertBranch(
        tx,
        actor,
        brandId,
        branchId,
        'finance.reconcile',
      );
      const before = await tx.branchFinanceSetting.findUnique({
        where: { brandId_branchId: { brandId, branchId } },
      });
      await tx.branchFinanceSetting.upsert({
        where: { brandId_branchId: { brandId, branchId } },
        create: {
          brandId,
          branchId,
          currencyCode: place.currencyCode,
          riderCashLimitMinor: input.riderCashLimitMinor,
        },
        update: { riderCashLimitMinor: input.riderCashLimitMinor },
      });
      await this.access.recordFor(tx, actor, {
        brandId,
        marketId: place.marketId,
        branchId,
        action: 'finance.rider_cash_limit',
        targetType: 'branch',
        targetId: branchId,
        before: { riderCashLimitMinor: before?.riderCashLimitMinor ?? null },
        after: { riderCashLimitMinor: input.riderCashLimitMinor },
      });
      return { branchId, riderCashLimitMinor: input.riderCashLimitMinor };
    });
  }

  // ------------------------------------------------------------------ helpers

  /**
   * Each delivery of a final handover becomes a cash receipt on its order through the payment
   * service: the order is paid, its receipt issued and the money record written, all in this
   * transaction. Nothing collected means nothing to record. An order paid another way meanwhile
   * receives only what it still owes; the rest of the cash is in the branch all the same, so it
   * enters the money record as a difference that names the order (the customer may be owed a
   * refund) instead of going missing.
   */
  private async recordPayments(
    tx: Tx,
    staffId: string,
    brandId: string,
    handoverId: string,
    marketId: string,
    now: Date,
  ): Promise<void> {
    const cash = await tx.cashCollection.findMany({
      where: { cashHandoverId: handoverId, brandId, collectedMinor: { gt: 0 } },
      include: { order: { include: { payment: true } } },
      orderBy: { collectedAt: 'asc' },
    });
    for (const c of cash) {
      const payment = c.order.payment;
      const owed = payment ? payment.amountMinor - payment.paidMinor : 0;
      const amountMinor = Math.max(0, Math.min(c.collectedMinor, owed));
      const extraMinor = c.collectedMinor - amountMinor;
      if (extraMinor > 0) {
        await tx.financeEntry.create({
          data: {
            brandId,
            marketId,
            branchId: c.branchId,
            currencyCode: c.currencyCode,
            kind: 'CASH_DIFFERENCE',
            method: 'CASH',
            amountMinor: extraMinor,
            occurredAt: now,
            orderId: c.orderId,
            cashHandoverId: handoverId,
            sourceKey: `cash-extra:${c.id}`,
            reason: `Cash collected for order ${c.order.number} beyond what it still owed. It was paid another way; the customer may be owed a refund.`,
            recordedByStaffId: staffId,
          },
        });
      }
      if (amountMinor <= 0) continue;
      await this.payments.receiveInTx(
        tx,
        staffId,
        brandId,
        c.orderId,
        {
          amountMinor,
          method: 'CASH',
          reference: `Cash handover ${handoverId.slice(-8).toUpperCase()}`,
          idempotencyKey: `cash-${c.id}`,
        },
        now,
        { cashHandoverId: handoverId, completedOrder: true },
      );
    }
  }

  private view(h: {
    id: string;
    branchId: string;
    riderStaffId: string;
    currencyCode: string;
    expectedMinor: number;
    countedMinor: number;
    differenceMinor: number;
    status: CashHandoverStatus;
    note: string | null;
    countedByStaffId: string;
    countedAt: Date;
    decidedByStaffId: string | null;
    decidedAt: Date | null;
    decisionNote: string | null;
  }) {
    return {
      id: h.id,
      branchId: h.branchId,
      riderStaffId: h.riderStaffId,
      currencyCode: h.currencyCode,
      expectedMinor: h.expectedMinor,
      countedMinor: h.countedMinor,
      differenceMinor: h.differenceMinor,
      status: h.status,
      note: h.note,
      countedByStaffId: h.countedByStaffId,
      countedAt: h.countedAt.toISOString(),
      decidedByStaffId: h.decidedByStaffId,
      decidedAt: h.decidedAt?.toISOString() ?? null,
      decisionNote: h.decisionNote,
    };
  }
}
