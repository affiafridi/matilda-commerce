import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { idempotencyKeySchema, manualMoneyMethodSchema, z } from '@matilda/validation';
import { ApiException } from '../../common/errors/api-exception';
import { PrismaService } from '../../database/prisma.service';
import { withScope } from '../../database/scope';
import type { PaymentStatus } from '../../generated/prisma/client';
import { type AdminActor, notFound } from '../admin/admin-common';
import type { Tx } from '../admin/brand-access';
import { type CartIdentity, CartService } from '../carts/carts.service';
import { ReservationsService } from '../inventory/reservations.service';
import { DocumentsService } from '../documents/documents.service';
import { LedgerService } from '../finance/ledger.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ProductionService } from '../production/production.service';
import type { ResolvedTenant } from '../tenancy/tenant-resolver.service';
import { PaymentConfigsService, PaymentsAccess } from './payment-configs.service';
import { PaymentProviders } from './payment-provider';

export const recordManualPaymentBody = z.object({
  amountMinor: z.number().int().min(1).max(1_000_000_000),
  method: manualMoneyMethodSchema,
  /** The bank, receipt or machine reference staff can show later. */
  reference: z.string().trim().min(1).max(100),
  note: z.string().trim().max(300).optional(),
  idempotencyKey: idempotencyKeySchema,
});
export type RecordManualPaymentBody = z.infer<typeof recordManualPaymentBody>;

/** Payment states an order can still receive money in. */
const OPEN_PAYMENT: PaymentStatus[] = ['UNPAID', 'PENDING', 'COD_PENDING', 'PARTIALLY_PAID'];

/**
 * The payment states to pass through to reach a target. The state machine does not allow
 * UNPAID straight to PARTIALLY_PAID, so a first partial payment goes through PENDING.
 */
const path = (from: PaymentStatus, to: PaymentStatus): PaymentStatus[] =>
  from === 'UNPAID' && to === 'PARTIALLY_PAID' ? ['PENDING', to] : [to];

const orderBlocked = (): ApiException =>
  new ApiException(409, 'ORDER_NOT_PAYABLE', 'This order cannot be paid now');

/**
 * Payments for an order (Phase 5 step 5.9, D5-10): cash on delivery chosen by the shopper, and
 * manual payments recorded by staff. An order has one payment row holding the running total;
 * each recorded receipt is an attempt, so the history is never edited. A new online provider
 * plugs in through `PaymentProviders` (step 5.10). The order's stock hold is confirmed here once
 * the order becomes a sale, and a repeated call never confirms it twice.
 */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: PaymentsAccess,
    private readonly carts: CartService,
    private readonly configs: PaymentConfigsService,
    private readonly providers: PaymentProviders,
    private readonly reservations: ReservationsService,
    private readonly production: ProductionService,
    private readonly notifications: NotificationsService,
    private readonly documents: DocumentsService,
    private readonly ledger: LedgerService,
  ) {}

  private scoped<T>(brandId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return withScope(this.prisma.client, { brandIds: [brandId] }, fn);
  }

  /** Turns the order's hold into a sale. Repeating it does nothing. */
  async confirmHold(brandId: string, orderId: string, now: Date): Promise<void> {
    const cart = await this.scoped(brandId, (tx) =>
      tx.cart.findFirst({
        where: { brandId, convertedOrderId: orderId },
        select: { id: true },
      }),
    );
    if (!cart) throw notFound('Order');
    await this.reservations.confirm(brandId, `cart:${cart.id}`, orderId, now);
  }

  // Cash on delivery -------------------------------------------------------------------------

  /** The shopper chooses cash on delivery: allowed per market and zone, with a ceiling (D5-10). */
  async payByCod(
    tenant: ResolvedTenant,
    identity: CartIdentity,
    orderId: string,
    now = new Date(),
  ) {
    const brandId = tenant.brand.id;
    const cartId = await this.carts.convertedCartId(brandId, identity, orderId);
    if (!cartId) throw notFound('Order');

    const found = await this.scoped(brandId, async (tx) => {
      const order = await tx.customerOrder.findFirst({
        where: { id: orderId, brandId },
        include: { payment: true },
      });
      if (!order) throw notFound('Order');
      if (order.payment) return { order, config: null, payment: order.payment };
      if (order.status !== 'PENDING_PAYMENT' || order.paymentStatus !== 'UNPAID') {
        throw orderBlocked();
      }
      const config = await this.configs.active(tx, brandId, order.marketId, 'COD');
      const allowed =
        !!config &&
        !!order.zoneId &&
        config.codZoneIds.includes(order.zoneId) &&
        (config.codMaxOrderMinor === null || order.totalMinor <= config.codMaxOrderMinor);
      if (!config || !allowed) {
        throw new ApiException(
          409,
          'COD_NOT_AVAILABLE',
          'Cash on delivery is not available for this order',
        );
      }
      return { order, config, payment: null };
    });

    // A repeat of the same choice returns the payment already made.
    if (found.payment) {
      if (found.payment.provider !== 'COD') throw orderBlocked();
      return this.codResult(found.order, found.payment);
    }
    const { order, config } = found;
    if (!config) throw orderBlocked();

    // The sale is made first; the call is safe to repeat if the next step fails.
    await this.confirmHold(brandId, orderId, now);
    // Nothing to start online, but the provider decides that, not this service.
    await this.providers.get('COD').initiate(
      {
        brandId,
        marketId: order.marketId,
        orderId,
        orderNumber: order.number,
        amountMinor: order.totalMinor,
        currency: order.currencyCode,
        reference: `COD-${order.number}`,
        returnUrl: '',
      },
      this.configs.open(config),
    );

    const result = await this.scoped(brandId, async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`order:${orderId}`}))`;
      const fresh = await tx.customerOrder.findFirstOrThrow({
        where: { id: orderId, brandId },
        include: { payment: true },
      });
      if (fresh.payment) return this.codResult(fresh, fresh.payment);
      if (fresh.status !== 'PENDING_PAYMENT' || fresh.paymentStatus !== 'UNPAID') {
        throw orderBlocked();
      }
      if (fresh.customerId) {
        await tx.$executeRaw`SELECT set_config('app.actor_customer_id', ${fresh.customerId}, true)`;
      }
      const payment = await tx.payment.create({
        data: {
          brandId,
          orderId,
          provider: 'COD',
          configId: config.id,
          configVersion: config.version,
          currencyCode: fresh.currencyCode,
          amountMinor: fresh.totalMinor,
          status: 'COD_PENDING',
        },
      });
      const confirmed = await tx.customerOrder.update({
        where: { id: orderId },
        data: {
          status: 'CONFIRMED',
          paymentStatus: 'COD_PENDING',
          confirmedAt: now,
          paymentProvider: 'COD',
          paymentConfigVersion: config.version,
          paymentMethod: 'COD',
        },
      });
      await this.documents.issueInvoice(tx, brandId, orderId);
      await this.notifications.publish(tx, {
        brandId,
        orderId,
        event: 'ORDER_CONFIRMED',
        key: 'confirmed',
      });
      return this.codResult(confirmed, payment);
    });
    await this.production.planAfterConfirmation(brandId, orderId);
    return result;
  }

  private codResult(
    order: { id: string; number: string; status: string; paymentStatus: string },
    payment: { provider: string; status: string; amountMinor: number; currencyCode: string },
  ) {
    return {
      order: {
        id: order.id,
        number: order.number,
        status: order.status,
        paymentStatus: order.paymentStatus,
      },
      payment: {
        provider: payment.provider,
        status: payment.status,
        amountMinor: payment.amountMinor,
        currency: payment.currencyCode,
      },
    };
  }

  // Manual payments --------------------------------------------------------------------------

  /**
   * Staff record money received outside the gateway (bank transfer, card machine, cash). Each
   * receipt is kept with its reference and who recorded it; the same idempotency key records it
   * once. When the order becomes fully paid it is confirmed.
   */
  async recordManual(
    actor: AdminActor,
    brandId: string,
    orderId: string,
    input: RecordManualPaymentBody,
    now = new Date(),
  ) {
    // Is this receipt already recorded? Then say so without touching anything.
    const earlier = await this.access.run(actor, brandId, 'orders.edit', (tx) =>
      tx.paymentAttempt.findUnique({
        where: { brandId_idempotencyKey: { brandId, idempotencyKey: input.idempotencyKey } },
        include: { payment: true },
      }),
    );
    if (earlier) {
      if (earlier.payment.orderId !== orderId) {
        throw new ApiException(409, 'IDEMPOTENCY_CONFLICT', 'This key was already used');
      }
      return { replayed: true, ...(await this.summary(brandId, orderId)) };
    }

    // Look before writing: the order must still be open for payment and the amount must fit.
    const plan = await this.access.run(actor, brandId, 'orders.edit', async (tx) => {
      const order = await tx.customerOrder.findFirst({
        where: { id: orderId, brandId },
        include: { payment: true },
      });
      if (!order) throw notFound('Order');
      this.assertPayable(order, input.amountMinor);
      await this.assertNoDoorCash(tx, brandId, orderId, input.method);
      const paid = order.payment?.paidMinor ?? 0;
      return {
        becomesSale:
          order.status === 'PENDING_PAYMENT' && paid + input.amountMinor === order.totalMinor,
      };
    });
    // The last receipt turns the hold into a sale first; repeating the call is safe.
    if (plan.becomesSale) await this.confirmHold(brandId, orderId, now);

    await this.access.run(actor, brandId, 'orders.edit', async (tx) => {
      // Again under the order's locks (the payment lock first, then the row a rider's delivery
      // locks): the rider may have finished the trip in between.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`order:${orderId}`}))`;
      await tx.$queryRaw`SELECT id FROM customer_order WHERE id = ${orderId}::uuid FOR UPDATE`;
      await this.assertNoDoorCash(tx, brandId, orderId, input.method);
      const { paymentStatus: paymentState } = await this.receiveInTx(
        tx,
        actor.staffId,
        brandId,
        orderId,
        input,
        now,
      );
      await this.access.record(
        tx,
        actor,
        brandId,
        'payment.record_manual',
        'order',
        orderId,
        undefined,
        {
          amountMinor: input.amountMinor,
          method: input.method,
          reference: input.reference,
          paymentStatus: paymentState,
        },
      );
    });
    await this.production.planAfterConfirmation(brandId, orderId);
    return { replayed: false, ...(await this.summary(brandId, orderId)) };
  }

  /**
   * Records money received for an order inside the caller's transaction: the attempt, the payment
   * and order status, the invoice and receipt, the money record and the notifications. Staff
   * receipts (`recordManual`) and counted cash handovers (step 9.4) both come through here.
   * `completedOrder` lets cash collected at the door be recorded on a delivered, completed order.
   */
  async receiveInTx(
    tx: Tx,
    staffId: string,
    brandId: string,
    orderId: string,
    input: RecordManualPaymentBody,
    now: Date,
    options: { cashHandoverId?: string; completedOrder?: boolean } = {},
  ): Promise<{ paymentStatus: PaymentStatus }> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`order:${orderId}`}))`;
    const order = await tx.customerOrder.findFirstOrThrow({
      where: { id: orderId, brandId },
      include: { payment: true },
    });
    this.assertPayable(order, input.amountMinor, options.completedOrder ?? false);

    const payment = order.payment ?? (await this.openManualPayment(tx, brandId, order));
    const paid = payment.paidMinor + input.amountMinor;
    const target: PaymentStatus = paid === payment.amountMinor ? 'PAID' : 'PARTIALLY_PAID';

    const attempt = await tx.paymentAttempt.create({
      data: {
        brandId,
        paymentId: payment.id,
        reference: `${options.cashHandoverId ? 'CASH' : 'MAN'}-${order.number}-${randomUUID().slice(0, 8).toUpperCase()}`,
        status: 'SUCCEEDED',
        amountMinor: input.amountMinor,
        currencyCode: order.currencyCode,
        providerReference: input.reference,
        requestSummary: {
          method: input.method,
          reference: input.reference,
          note: input.note ?? null,
          recordedBy: staffId,
          ...(options.cashHandoverId ? { cashHandoverId: options.cashHandoverId } : {}),
        },
        verifiedSummary: { source: 'staff', accepted: true },
        idempotencyKey: input.idempotencyKey,
        expiresAt: new Date(now.getTime() + 60 * 60_000),
        verifiedAt: now,
      },
    });

    let paymentState = payment.status;
    let orderState = order.paymentStatus;
    for (const next of path(payment.status, target)) {
      await tx.payment.update({
        where: { id: payment.id },
        data: { status: next, ...(next === target ? { paidMinor: paid } : {}) },
      });
      paymentState = next;
    }
    await tx.$executeRaw`SELECT set_config('app.actor_staff_id', ${staffId}, true)`;
    for (const next of path(orderState, target)) {
      await tx.customerOrder.update({
        where: { id: orderId },
        data: {
          paymentStatus: next,
          ...(next === target && target === 'PAID' && order.status === 'PENDING_PAYMENT'
            ? { status: 'CONFIRMED', confirmedAt: now }
            : {}),
          ...(order.paymentProvider
            ? {}
            : { paymentProvider: 'MANUAL', paymentMethod: input.method }),
          ...(order.paymentConfigVersion ? {} : { paymentConfigVersion: payment.configVersion }),
        },
      });
      orderState = next;
    }
    // A part payment on an order still waiting for payment gets a receipt but no invoice yet.
    if (target === 'PAID' || order.status !== 'PENDING_PAYMENT') {
      await this.documents.issueInvoice(tx, brandId, orderId, staffId);
    }
    await this.ledger.recordReceipt(tx, brandId, attempt.id, staffId, {
      cashHandoverId: options.cashHandoverId ?? null,
    });
    await this.documents.issueReceipt(tx, brandId, orderId, attempt.id, staffId);
    await this.notifications.publish(tx, {
      brandId,
      orderId,
      event: 'PAYMENT_RECEIVED',
      key: `receipt:${input.idempotencyKey}`,
    });
    if (target === 'PAID' && order.status === 'PENDING_PAYMENT') {
      await this.notifications.publish(tx, {
        brandId,
        orderId,
        event: 'ORDER_CONFIRMED',
        key: 'confirmed',
      });
    }
    return { paymentStatus: paymentState };
  }

  /**
   * Cash a rider took at the door is recorded when their handover is counted, never twice. While
   * that cash is still with the rider no other payment is taken either: the order would be paid
   * twice and the cash would reach the branch with nothing left to record it against.
   */
  private async assertNoDoorCash(tx: Tx, brandId: string, orderId: string, method: string) {
    const atDoor = await tx.cashCollection.findFirst({
      where: {
        orderId,
        brandId,
        collectedMinor: { gt: 0 },
        ...(method === 'CASH' ? {} : { status: 'WITH_RIDER' as const }),
      },
      select: { id: true },
    });
    if (!atDoor) return;
    throw new ApiException(
      409,
      'CASH_THROUGH_HANDOVER',
      method === 'CASH'
        ? "A rider collected cash for this order. It is recorded when the rider's handover is counted."
        : "A rider is holding cash for this order. Count the rider's handover first.",
    );
  }

  private assertPayable(
    order: {
      status: string;
      paymentStatus: PaymentStatus;
      totalMinor: number;
      payment: { paidMinor: number } | null;
    },
    amountMinor: number,
    completedOrder = false,
  ): void {
    const open = ['PENDING_PAYMENT', 'CONFIRMED', 'IN_PROGRESS', 'ON_HOLD'];
    if (
      !OPEN_PAYMENT.includes(order.paymentStatus) ||
      !(open.includes(order.status) || (completedOrder && order.status === 'COMPLETED'))
    ) {
      throw orderBlocked();
    }
    const remaining = order.totalMinor - (order.payment?.paidMinor ?? 0);
    if (amountMinor > remaining) {
      throw new ApiException(422, 'OVERPAYMENT', 'The amount is more than the order still owes', [
        { path: 'amountMinor', message: `At most ${remaining} (minor units) is still due` },
      ]);
    }
  }

  /** The order's payment row for manual receipts, created on the first one. */
  private async openManualPayment(
    tx: Tx,
    brandId: string,
    order: { id: string; marketId: string; currencyCode: string; totalMinor: number },
  ) {
    const config = await this.configs.active(tx, brandId, order.marketId, 'MANUAL');
    if (!config) {
      throw new ApiException(
        409,
        'PAYMENT_METHOD_DISABLED',
        'Manual payments are not set up for this market',
      );
    }
    return tx.payment.create({
      data: {
        brandId,
        orderId: order.id,
        provider: 'MANUAL',
        configId: config.id,
        configVersion: config.version,
        currencyCode: order.currencyCode,
        amountMinor: order.totalMinor,
        status: 'UNPAID',
      },
    });
  }

  private async summary(brandId: string, orderId: string) {
    return this.scoped(brandId, async (tx) => {
      const order = await tx.customerOrder.findFirstOrThrow({
        where: { id: orderId, brandId },
        include: { payment: { include: { attempts: { orderBy: { createdAt: 'asc' } } } } },
      });
      return {
        order: {
          id: order.id,
          number: order.number,
          status: order.status,
          paymentStatus: order.paymentStatus,
        },
        payment: order.payment && {
          provider: order.payment.provider,
          status: order.payment.status,
          amountMinor: order.payment.amountMinor,
          paidMinor: order.payment.paidMinor,
          currency: order.payment.currencyCode,
          attempts: order.payment.attempts.map((a) => ({
            reference: a.reference,
            status: a.status,
            amountMinor: a.amountMinor,
            providerReference: a.providerReference,
            createdAt: a.createdAt.toISOString(),
          })),
        },
      };
    });
  }

  /** Staff view of an order's payment history. */
  async history(actor: AdminActor, brandId: string, orderId: string) {
    await this.access.run(actor, brandId, 'payments.view', async (tx) => {
      const found = await tx.customerOrder.findFirst({
        where: { id: orderId, brandId },
        select: { id: true },
      });
      if (!found) throw notFound('Order');
    });
    return this.summary(brandId, orderId);
  }
}
