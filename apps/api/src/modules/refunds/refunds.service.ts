import { Injectable } from '@nestjs/common';
import {
  type OrderReasonInput,
  type PaymentStatus,
  type RefundProcessInput,
  type RefundRequestInput,
  paymentMachine,
} from '@matilda/validation';
import { ApiException } from '../../common/errors/api-exception';
import type { Prisma } from '../../generated/prisma/client';
import { type AdminActor, notFound } from '../admin/admin-common';
import type { Tx } from '../admin/brand-access';
import { canOnOrder, orderVisibility } from '../orders/order-scope';
import { OrdersAccess } from '../orders/orders.service';
import { PaymentConfigsService } from '../payments/payment-configs.service';
import { DocumentsService } from '../documents/documents.service';
import { LedgerService } from '../finance/ledger.service';
import { NotificationsService } from '../notifications/notifications.service';
import { formatMoney } from '../notifications/notification-content';
import { PaymentProviders } from '../payments/payment-provider';

const conflict = (message: string) => new ApiException(409, 'ORDER_STATE_CONFLICT', message);
const forbidden = () =>
  new ApiException(403, 'FORBIDDEN', 'You do not have permission to perform this action');

/** What a refund looks like to staff: amounts, people, decisions; never provider credentials. */
const REFUND_VIEW = {
  id: true,
  orderId: true,
  paymentId: true,
  currencyCode: true,
  amountMinor: true,
  status: true,
  reason: true,
  requestedByStaffId: true,
  requestedAt: true,
  approvedByStaffId: true,
  secondApprovedByStaffId: true,
  decidedAt: true,
  rejectionReason: true,
  providerReference: true,
  failureReason: true,
  completedAt: true,
  order: { select: { number: true, marketId: true } },
  payment: { select: { provider: true } },
} as const;
type RefundRow = Prisma.RefundGetPayload<{ select: typeof REFUND_VIEW }>;

export interface RefundListQuery {
  status?: RefundRow['status'];
  orderId?: string;
}

/**
 * Refunds (Phase 6 step 6.8, D6-08). `refunds.create` asks, `refunds.approve` decides, and nobody
 * decides on their own request. Above the market's threshold a second, different person must
 * approve as well. Money is only ever recorded as returned by `process`: an online provider is
 * called with the configuration version that took the original payment; cash on delivery and manual
 * payments are settled by finance, who record the reference. The database refuses refunds above the
 * amount paid, a second completion, and any state move the machine does not allow.
 */
@Injectable()
export class RefundsService {
  constructor(
    private readonly access: OrdersAccess,
    private readonly configs: PaymentConfigsService,
    private readonly providers: PaymentProviders,
    private readonly notifications: NotificationsService,
    private readonly documents: DocumentsService,
    private readonly ledger: LedgerService,
  ) {}

  // ------------------------------------------------------------------ reads

  list(actor: AdminActor, brandId: string, query: RefundListQuery) {
    return this.access.runReaching(
      actor,
      brandId,
      ['refunds.create', 'refunds.approve'],
      async (tx) => {
        const rows = await tx.refund.findMany({
          where: {
            brandId,
            ...(query.status ? { status: query.status } : {}),
            ...(query.orderId ? { orderId: query.orderId } : {}),
            order: this.visible(actor, brandId),
          },
          orderBy: { requestedAt: 'desc' },
          take: 200,
          select: REFUND_VIEW,
        });
        const threshold = await this.thresholds(tx, brandId);
        return { items: rows.map((r) => this.view(r, threshold(r.order.marketId))) };
      },
    );
  }

  get(actor: AdminActor, brandId: string, refundId: string) {
    return this.access.runReaching(
      actor,
      brandId,
      ['refunds.create', 'refunds.approve'],
      async (tx) => {
        const { refund } = await this.load(tx, actor, brandId, refundId, [
          'refunds.create',
          'refunds.approve',
        ]);
        const threshold = await this.thresholds(tx, brandId);
        return this.view(refund, threshold(refund.order.marketId));
      },
    );
  }

  // ------------------------------------------------------------------ request

  /** Asks for money back. The same idempotency key asks once. */
  request(actor: AdminActor, brandId: string, orderId: string, input: RefundRequestInput) {
    return this.access.runReaching(actor, brandId, ['refunds.create'], async (tx) => {
      const order = await tx.customerOrder.findFirst({
        where: { id: orderId, brandId },
        select: {
          id: true,
          brandId: true,
          marketId: true,
          branchId: true,
          number: true,
          payment: {
            select: {
              id: true,
              currencyCode: true,
              configVersion: true,
              paidMinor: true,
              refundedMinor: true,
            },
          },
        },
      });
      if (!order) throw notFound('Order');
      if (!canOnOrder(actor, 'refunds.create', order)) {
        throw canOnOrder(actor, 'orders.view', order) ? forbidden() : notFound('Order');
      }
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`order:${orderId}`}))`;

      const earlier = await tx.refund.findUnique({
        where: { brandId_idempotencyKey: { brandId, idempotencyKey: input.idempotencyKey } },
        select: REFUND_VIEW,
      });
      if (earlier) {
        if (earlier.orderId !== orderId || earlier.amountMinor !== input.amountMinor) {
          throw new ApiException(409, 'IDEMPOTENCY_CONFLICT', 'This key was already used');
        }
        const threshold = await this.thresholds(tx, brandId);
        return { replayed: true, ...this.view(earlier, threshold(order.marketId)) };
      }

      const payment = order.payment;
      if (!payment || payment.paidMinor - payment.refundedMinor <= 0) {
        throw conflict('Nothing has been paid on this order, so there is nothing to refund');
      }
      let created: { id: string };
      try {
        created = await tx.refund.create({
          data: {
            brandId,
            orderId,
            paymentId: payment.id,
            currencyCode: payment.currencyCode,
            amountMinor: input.amountMinor,
            reason: input.reason,
            idempotencyKey: input.idempotencyKey,
            requestedByStaffId: actor.staffId,
            paymentConfigVersion: payment.configVersion,
          },
          select: { id: true },
        });
      } catch (error) {
        throw this.refusal(error);
      }
      await this.activity(tx, brandId, orderId, actor, created.id, null, 'REQUESTED', {
        amountMinor: input.amountMinor,
        reason: input.reason,
      });
      await this.notifications.publish(tx, {
        brandId,
        orderId,
        event: 'REFUND_REQUESTED',
        key: `refund:${created.id}`,
        values: { amount: formatMoney(input.amountMinor, payment.currencyCode) },
      });
      await this.access.recordFor(tx, actor, {
        brandId,
        marketId: order.marketId,
        branchId: order.branchId,
        action: 'refund.request',
        targetType: 'refund',
        targetId: created.id,
        after: { orderId, amountMinor: input.amountMinor, reason: input.reason },
      });
      const row = await tx.refund.findFirstOrThrow({
        where: { id: created.id },
        select: REFUND_VIEW,
      });
      const threshold = await this.thresholds(tx, brandId);
      return { replayed: false, ...this.view(row, threshold(order.marketId)) };
    });
  }

  // ------------------------------------------------------------------ decisions

  /**
   * Approves a requested refund. Above the market's threshold the first approval is recorded and
   * the refund stays requested until a second, different person approves too.
   */
  approve(actor: AdminActor, brandId: string, refundId: string) {
    return this.access.runReaching(actor, brandId, ['refunds.approve'], async (tx) => {
      const { refund, order } = await this.load(tx, actor, brandId, refundId, ['refunds.approve']);
      if (refund.status !== 'REQUESTED') throw conflict('Only a requested refund can be approved');
      if (refund.requestedByStaffId === actor.staffId) {
        throw new ApiException(
          403,
          'REFUND_SELF_APPROVAL',
          'You cannot approve a refund you requested',
        );
      }
      if (refund.approvedByStaffId === actor.staffId) {
        throw conflict('You gave the first approval; a second person must approve');
      }
      const threshold = (await this.thresholds(tx, brandId))(order.marketId);
      const needsSecond = threshold !== null && refund.amountMinor > threshold;
      const firstOnly = needsSecond && refund.approvedByStaffId === null;
      const now = new Date();
      const data: Prisma.RefundUncheckedUpdateManyInput = firstOnly
        ? { approvedByStaffId: actor.staffId }
        : needsSecond
          ? { secondApprovedByStaffId: actor.staffId, status: 'APPROVED', decidedAt: now }
          : {
              approvedByStaffId: refund.approvedByStaffId ?? actor.staffId,
              status: 'APPROVED',
              decidedAt: now,
            };
      // The row only changes if nobody else decided in the meantime.
      let changed: { count: number };
      try {
        changed = await tx.refund.updateMany({
          where: {
            id: refundId,
            status: 'REQUESTED',
            approvedByStaffId: refund.approvedByStaffId,
            secondApprovedByStaffId: null,
          },
          data,
        });
      } catch (error) {
        throw this.refusal(error);
      }
      if (changed.count !== 1) throw conflict('This refund was decided by someone else');
      const next = firstOnly ? 'REQUESTED' : 'APPROVED';
      await this.activity(tx, brandId, order.id, actor, refundId, 'REQUESTED', next, {
        step: firstOnly ? 'FIRST_APPROVAL' : needsSecond ? 'SECOND_APPROVAL' : 'APPROVAL',
      });
      await this.access.recordFor(tx, actor, {
        brandId,
        marketId: order.marketId,
        branchId: order.branchId,
        action: firstOnly ? 'refund.approve_first' : 'refund.approve',
        targetType: 'refund',
        targetId: refundId,
        before: { status: refund.status },
        after: { status: next },
      });
      return this.reload(tx, refundId, order.marketId, brandId);
    });
  }

  reject(actor: AdminActor, brandId: string, refundId: string, input: OrderReasonInput) {
    return this.access.runReaching(actor, brandId, ['refunds.approve'], async (tx) => {
      const { refund, order } = await this.load(tx, actor, brandId, refundId, ['refunds.approve']);
      if (refund.status !== 'REQUESTED') throw conflict('Only a requested refund can be rejected');
      const changed = await tx.refund.updateMany({
        where: { id: refundId, status: 'REQUESTED' },
        data: { status: 'REJECTED', rejectionReason: input.reason, decidedAt: new Date() },
      });
      if (changed.count !== 1) throw conflict('This refund was decided by someone else');
      await this.activity(tx, brandId, order.id, actor, refundId, 'REQUESTED', 'REJECTED', {
        reason: input.reason,
      });
      await this.access.recordFor(tx, actor, {
        brandId,
        marketId: order.marketId,
        branchId: order.branchId,
        action: 'refund.reject',
        targetType: 'refund',
        targetId: refundId,
        before: { status: refund.status },
        after: { status: 'REJECTED', reason: input.reason },
      });
      return this.reload(tx, refundId, order.marketId, brandId);
    });
  }

  // ------------------------------------------------------------------ processing

  /**
   * Returns the money. Cash on delivery and manual refunds are settled by finance and recorded with
   * a reference. An online refund claims the row first (so a second request cannot send it twice),
   * calls the provider with the original payment's configuration version, and records the outcome;
   * a provider failure leaves it FAILED so it can be tried again.
   */
  async process(actor: AdminActor, brandId: string, refundId: string, input: RefundProcessInput) {
    const claim = await this.access.runReaching(actor, brandId, ['refunds.approve'], async (tx) => {
      const { refund, order } = await this.load(tx, actor, brandId, refundId, ['refunds.approve']);
      if (refund.status !== 'APPROVED' && refund.status !== 'FAILED') {
        throw conflict('Only an approved refund can be processed');
      }
      const payment = await tx.payment.findFirstOrThrow({
        where: { id: refund.paymentId, brandId },
        select: { provider: true, configId: true },
      });
      const offline = payment.provider === 'COD' || payment.provider === 'MANUAL';
      if (offline && !input.reference) {
        throw new ApiException(
          422,
          'VALIDATION_FAILED',
          'Say how the money was returned, with a reference',
          [{ path: 'reference', message: 'A reference is needed to record this refund' }],
        );
      }
      // Fails with 501 when the provider is not available, before anything is claimed.
      const port = this.providers.get(payment.provider);
      const claimed = await tx.refund.updateMany({
        where: { id: refundId, status: refund.status },
        data: { status: 'PROCESSING', failureReason: null },
      });
      if (claimed.count !== 1) throw conflict('This refund is already being processed');
      await this.activity(tx, brandId, order.id, actor, refundId, refund.status, 'PROCESSING', {});
      if (offline) {
        await this.complete(tx, actor, brandId, refund, order, input.reference ?? null);
        return { done: true as const, marketId: order.marketId };
      }
      const configRow = await tx.paymentConfig.findFirstOrThrow({
        where: { id: payment.configId, brandId },
      });
      const attempt = await tx.paymentAttempt.findFirst({
        where: { paymentId: refund.paymentId, brandId, status: 'SUCCEEDED' },
        orderBy: { createdAt: 'desc' },
        select: { reference: true, providerReference: true },
      });
      if (!attempt) throw conflict('The original payment has no confirmed attempt to refund');
      return {
        done: false as const,
        port,
        configRow,
        attempt,
        refund,
        order,
        marketId: order.marketId,
      };
    });
    if (claim.done) {
      return this.again(actor, brandId, refundId);
    }

    // The provider is called outside any transaction, with the configuration of the original payment.
    let outcome: { ok: true; reference: string | null } | { ok: false; message: string };
    try {
      const result = await claim.port.refund(
        claim.attempt,
        claim.refund.amountMinor,
        this.configs.open(claim.configRow),
      );
      outcome = { ok: true, reference: result.providerReference };
    } catch (error) {
      outcome = {
        ok: false,
        message: (error instanceof Error ? error.message : 'The provider refused').slice(0, 300),
      };
    }
    await this.access.runReaching(actor, brandId, ['refunds.approve'], async (tx) => {
      if (outcome.ok) {
        await this.complete(tx, actor, brandId, claim.refund, claim.order, outcome.reference);
        return;
      }
      await tx.refund.update({
        where: { id: refundId },
        data: { status: 'FAILED', failureReason: outcome.message },
      });
      await this.activity(tx, brandId, claim.order.id, actor, refundId, 'PROCESSING', 'FAILED', {
        failureReason: outcome.message,
      });
      await this.access.recordFor(tx, actor, {
        brandId,
        marketId: claim.order.marketId,
        branchId: claim.order.branchId,
        action: 'refund.fail',
        targetType: 'refund',
        targetId: refundId,
        after: { failureReason: outcome.message },
      });
    });
    return this.again(actor, brandId, refundId);
  }

  // ------------------------------------------------------------------ helpers

  /** Records the money as returned, and moves the payment and order to refunded or partly refunded. */
  private async complete(
    tx: Tx,
    actor: AdminActor,
    brandId: string,
    refund: { id: string; paymentId: string; amountMinor: number; currencyCode: string },
    order: { id: string; marketId: string; branchId: string | null },
    reference: string | null,
  ): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`order:${order.id}`}))`;
    await tx.refund.update({
      where: { id: refund.id },
      data: { status: 'COMPLETED', completedAt: new Date(), providerReference: reference },
    });
    // The database added this refund to the payment's refunded total in the same statement.
    const payment = await tx.payment.findFirstOrThrow({
      where: { id: refund.paymentId, brandId },
      select: { status: true, paidMinor: true, refundedMinor: true },
    });
    const target: PaymentStatus =
      payment.refundedMinor >= payment.paidMinor ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
    if (payment.status !== target && paymentMachine.can(payment.status, target)) {
      await tx.payment.update({ where: { id: refund.paymentId }, data: { status: target } });
    }
    await tx.$executeRaw`SELECT set_config('app.actor_staff_id', ${actor.staffId}, true)`;
    await tx.$executeRaw`SELECT set_config('app.status_reason', ${'Refund completed'}, true)`;
    const current = await tx.customerOrder.findFirstOrThrow({
      where: { id: order.id, brandId },
      select: { paymentStatus: true },
    });
    if (current.paymentStatus !== target && paymentMachine.can(current.paymentStatus, target)) {
      await tx.customerOrder.update({ where: { id: order.id }, data: { paymentStatus: target } });
    }
    await this.activity(tx, brandId, order.id, actor, refund.id, 'PROCESSING', 'COMPLETED', {
      reference,
    });
    await this.ledger.recordRefund(tx, brandId, refund.id, actor.staffId);
    await this.documents.issueCreditNote(tx, brandId, order.id, refund.id, actor.staffId);
    await this.notifications.publish(tx, {
      brandId,
      orderId: order.id,
      event: 'REFUND_COMPLETED',
      key: `refund:${refund.id}`,
      values: { amount: formatMoney(refund.amountMinor, refund.currencyCode) },
    });
    await this.access.recordFor(tx, actor, {
      brandId,
      marketId: order.marketId,
      branchId: order.branchId,
      action: 'refund.complete',
      targetType: 'refund',
      targetId: refund.id,
      after: { status: 'COMPLETED', reference, paymentStatus: target },
    });
  }

  private again(actor: AdminActor, brandId: string, refundId: string) {
    return this.access.runReaching(actor, brandId, ['refunds.approve'], async (tx) => {
      const row = await tx.refund.findFirstOrThrow({
        where: { id: refundId, brandId },
        select: REFUND_VIEW,
      });
      return this.reload(tx, refundId, row.order.marketId, brandId);
    });
  }

  private async reload(tx: Tx, refundId: string, marketId: string, brandId: string) {
    const row = await tx.refund.findFirstOrThrow({
      where: { id: refundId, brandId },
      select: REFUND_VIEW,
    });
    const threshold = await this.thresholds(tx, brandId);
    return this.view(row, threshold(marketId));
  }

  private async load(
    tx: Tx,
    actor: AdminActor,
    brandId: string,
    refundId: string,
    permissions: readonly string[],
  ) {
    const refund = await tx.refund.findFirst({
      where: { id: refundId, brandId },
      select: {
        ...REFUND_VIEW,
        order: {
          select: { id: true, brandId: true, marketId: true, branchId: true, number: true },
        },
      },
    });
    if (!refund) throw notFound('Refund');
    const order = refund.order;
    if (permissions.some((p) => canOnOrder(actor, p, order))) return { refund, order };
    const seeable = ['refunds.create', 'refunds.approve', 'orders.view'].some((p) =>
      canOnOrder(actor, p, order),
    );
    throw seeable ? forbidden() : notFound('Refund');
  }

  /** Orders whose refunds the actor may read: where they may request or approve. */
  private visible(actor: AdminActor, brandId: string): Prisma.CustomerOrderWhereInput {
    const parts = ['refunds.create', 'refunds.approve'].map((p) =>
      orderVisibility(actor, brandId, p),
    );
    if (parts.some((p) => Object.keys(p).length === 0)) return {};
    const any = parts.flatMap((p) => p.OR ?? []);
    return any.length > 0 ? { OR: any } : { id: { in: [] } };
  }

  /** The second-approval threshold per market: the market's own policy row, else the brand's. */
  private async thresholds(tx: Tx, brandId: string): Promise<(marketId: string) => number | null> {
    const rows = await tx.orderPolicy.findMany({
      where: { brandId, status: 'ACTIVE' },
      select: { marketId: true, refundSecondApprovalMinor: true },
    });
    return (marketId) => {
      const own = rows.find((r) => r.marketId === marketId);
      return (own ?? rows.find((r) => r.marketId === null))?.refundSecondApprovalMinor ?? null;
    };
  }

  private view(r: RefundRow, threshold: number | null) {
    const needsSecondApproval =
      r.status === 'REQUESTED' && threshold !== null && r.amountMinor > threshold;
    return {
      id: r.id,
      orderId: r.orderId,
      orderNumber: r.order.number,
      paymentId: r.paymentId,
      provider: r.payment.provider,
      currency: r.currencyCode,
      amountMinor: r.amountMinor,
      status: r.status,
      reason: r.reason,
      requestedByStaffId: r.requestedByStaffId,
      requestedAt: r.requestedAt.toISOString(),
      approvedByStaffId: r.approvedByStaffId,
      secondApprovedByStaffId: r.secondApprovedByStaffId,
      needsSecondApproval,
      awaitingSecondApproval: needsSecondApproval && r.approvedByStaffId !== null,
      decidedAt: r.decidedAt?.toISOString() ?? null,
      rejectionReason: r.rejectionReason,
      providerReference: r.providerReference,
      failureReason: r.failureReason,
      completedAt: r.completedAt?.toISOString() ?? null,
    };
  }

  private activity(
    tx: Tx,
    brandId: string,
    orderId: string,
    actor: AdminActor,
    refundId: string,
    from: string | null,
    to: string,
    detail: Prisma.InputJsonObject,
  ) {
    return tx.orderActivity.create({
      data: {
        brandId,
        orderId,
        kind: 'REFUND_STATUS',
        refType: 'refund',
        refId: refundId,
        fromStatus: from,
        toStatus: to,
        actorStaffId: actor.staffId,
        detail,
      },
    });
  }

  /** The database refuses a refund above what was paid; report it plainly. */
  private refusal(error: unknown): Error {
    const message = error instanceof Error ? error.message : '';
    if (message.includes('cannot exceed the amount paid')) {
      return new ApiException(
        409,
        'REFUND_EXCEEDS_PAID',
        'Refunds cannot be more than the amount paid, counting refunds already asked for',
      );
    }
    if (message.includes('needs a second approver')) {
      return conflict('This refund needs a second approver');
    }
    return error instanceof Error ? error : new Error(String(error));
  }
}
